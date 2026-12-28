import { readFileSync } from "node:fs";
import path from "node:path";
import type { AttendanceModule } from "../attendance";
import { DEFAULT_TIME_ZONE, localInstant, type Clock } from "../clock";
import type { CourseModule, RosterEntry, Session } from "../course";
import type { FeedbackModule } from "../feedback";
import type { HomeworkModule } from "../homework";
import type { JobWorker } from "../jobs";
import type { SummariesModule } from "../summaries";
import { FIXTURES_DIR } from "./rehearsal";

/** The main demo Course: the one the demo runs in. */
export const DEMO_COURSE_NAME = "Software Engineering (demo)";

/**
 * The other demo Courses, so "Your Courses" isn't a list of one. Lighter: a Roster of 16 (Student IDs
 * from `firstId`, names from ROSTER starting at `rosterFrom`, so each Course shows different people),
 * three held Sessions, one today and one upcoming.
 */
const OTHER_DEMO_COURSES = [
  { name: "Data Structures (demo)", firstId: 2001, rosterFrom: 12, today: { start: "14:00", end: "15:30" } },
  { name: "Human–Computer Interaction (demo)", firstId: 3001, rosterFrom: 26, today: { start: "16:00", end: "17:00" } },
];

/** Every Course the seed makes, and so every Course `--replace` deletes. */
export const DEMO_COURSE_NAMES: readonly string[] = [DEMO_COURSE_NAME, ...OTHER_DEMO_COURSES.map((c) => c.name)];

/** Summaries translate into these, in this order. */
const LANGUAGES = ["en", "he", "ar", "ru"];

/** A demo Course, or one an earlier seed set aside by renaming it "… (replaced <instant>)". */
const SET_ASIDE = /^ \(replaced \d{4}-\d{2}-\d{2}T\d{2}:\d{2}\)$/;
const isDemoCourse = (name: string) =>
  DEMO_COURSE_NAMES.some((demo) => name === demo || (name.startsWith(demo) && SET_ASIDE.test(name.slice(demo.length))));

/** The seed moves the modules' Clock to each moment it re-enacts. */
export interface SettableClock extends Clock {
  set(instant: Date): void;
}

export interface SeedDeps {
  modules: {
    course: CourseModule;
    attendance: AttendanceModule;
    feedback: FeedbackModule;
    summaries: SummariesModule;
    homework: HomeworkModule;
  };
  /** The seed runs the summary and translation jobs itself, with the gateway the modules were given. */
  jobs: JobWorker;
  clock: SettableClock;
  lecturerId: number;
  /**
   * The Lecturer ID from the environment (`lecturerIdNumberFrom`), printed to sign in with. The app
   * stores it only when it starts, so on a database it hasn't opened yet the stored one is empty.
   */
  lecturerIdNumber?: string;
  timeZone?: string;
  fixturesDir?: string;
}

export interface SeedOptions {
  /** The demo Session: YYYY-MM-DD, and HH:MM wall-clock times in the app's time zone. */
  date: string;
  start: string;
  end: string;
  /** Deletes an existing demo Course, with everything it owns, instead of refusing. */
  replace?: boolean;
}

export interface SeedResult {
  /** The main demo Course. */
  courseId: number;
  demoSessionId: number;
  assignmentId: number;
  /** The seeded Students with a Submission, for a phone to claim on the day. */
  submitters: { studentId: string; name: string; pdf: boolean; late: boolean }[];
  /** What the command prints. */
  report: string;
}

/** Invented names in a mix of Hebrew, Arabic, Russian and English, so right-to-left names show. IDs 1001–1040. */
const ROSTER = [
  "David Levi", "עומר כהן", "Irina Petrova", "يوسف ناصر", "Jonathan Mizrahi", "Sam Turner", "מאיה כץ", "Layla Haddad",
  "Дмитрий Орлов", "Ethan Brooks", "נועם ברק", "ريم خوري", "Anna Sokolova", "Yael Friedman", "أحمد منصور",
  "Olivia Grant", "אורי שפירא", "Karim Saleh", "Мария Иванова", "Lucas Reed", "תמר אלון", "سلمى عودة",
  "Alexei Volkov", "Shira Peretz", "محمد عيسى", "Grace Palmer", "איתי רוזן", "Nour Darwish", "Ольга Смирнова",
  "Ben Carter", "הילה דוד", "فادي حداد", "Pavel Novikov", "Liora Ben-David", "رنا سعيد", "Chloe Evans",
  "גיל אברהם", "Tariq Aziz", "Елена Козлова", "Daniel Ward",
];

/** Which seeded Student hands in which fixture file. The canned Reviews are keyed by these texts. */
const SUBMISSIONS: { studentId: string; file: string; pdf?: true; late?: true }[] = [
  { studentId: "1001", file: "01-dana.txt" },
  { studentId: "1003", file: "02-irina.txt" },
  // A near-copy of 1003's, for similarity to flag.
  { studentId: "1004", file: "03-yusuf.txt" },
  { studentId: "1006", file: "04-sam.txt" },
  { studentId: "1005", file: "05-noa.pdf", pdf: true },
  { studentId: "1008", file: "06-layla.txt" },
  { studentId: "1009", file: "07-dmitry.txt" },
  { studentId: "1010", file: "08-ethan.txt", late: true },
];

const ASSIGNMENT = {
  title: "Assignment 2",
  instructions:
    "Write three use cases for the campus bike-share system in the brief. For each one, name the primary actor " +
    "and any supporting actors, name the use case after the primary actor's goal, write a main flow of 3–9 " +
    "numbered steps, and add the alternative flows the system must handle. Hand in text or a PDF.",
  criteria: ["Actors", "Goals", "Main flow", "Alternative flows"],
};

/** A seeded Comment: who (Student ID), minutes into the Session, a typed text or a quick reaction, and where it ended up. */
interface SeedComment {
  id: string;
  min: number;
  text?: string;
  reaction?: "too-fast" | "repeat" | "lost" | "cant-hear";
  anonymous?: true;
  status?: "addressed" | "ignored";
}

/**
 * The main Course's past Sessions beyond the scripted ones in `seedDemo`, so the Comments page,
 * filters and each past Session's view are full: questions, quick reactions (some grouped), a few in
 * Hebrew, Arabic and Russian, anonymous ones, and a mix of New, Addressed and Ignored.
 */
const MAIN_COMMENTS: SeedComment[][] = [
  [
    { id: "1004", min: 5, reaction: "cant-hear" },
    { id: "1017", min: 6, reaction: "cant-hear", anonymous: true, status: "addressed" },
    { id: "1001", min: 12, text: "Is attendance part of the grade?", status: "addressed" },
    { id: "1036", min: 22, text: "Which textbook chapters go with this week?" },
    { id: "1012", min: 31, text: "האם ההרצאות מוקלטות?", status: "addressed" },
    { id: "1009", min: 44, text: "What's the difference between a stakeholder and a user?", status: "addressed" },
    { id: "1025", min: 52, reaction: "lost", anonymous: true },
    { id: "1033", min: 58, text: "Can we form project groups across lab sections?" },
    { id: "1021", min: 70, text: "The projector is a bit blurry from the back row.", anonymous: true, status: "ignored" },
    { id: "1040", min: 82, text: "Thanks, the stakeholder map example really helped." },
  ],
  [
    { id: "1014", min: 8, text: "Is a performance target like \"under 2 seconds\" functional or non-functional?", status: "addressed" },
    { id: "1028", min: 15, reaction: "repeat", anonymous: true, status: "addressed" },
    { id: "1035", min: 16, reaction: "repeat", status: "addressed" },
    { id: "1012", min: 17, reaction: "repeat", anonymous: true, status: "addressed" },
    { id: "1023", min: 26, text: "Что значит «прослеживаемость требований»?", status: "addressed" },
    { id: "1003", min: 33, text: "Should every requirement be testable?" },
    { id: "1038", min: 47, text: "How detailed should the SRS be for the project?" },
    { id: "1016", min: 55, reaction: "lost" },
    { id: "1030", min: 56, reaction: "lost", anonymous: true },
    { id: "1005", min: 63, text: "Could we get an example SRS from a previous year?", status: "addressed" },
    { id: "1022", min: 74, text: "هل يمكن تسليم المشروع باللغة العربية؟", anonymous: true },
    { id: "1018", min: 88, text: "Will the quiz cover non-functional requirements too?" },
  ],
  [
    { id: "1008", min: 6, text: "Are use case diagrams the same as UML activity diagrams?", status: "addressed" },
    { id: "1026", min: 18, text: "When should I use «include» and when «extend»?", status: "addressed" },
    { id: "1039", min: 24, reaction: "lost", anonymous: true },
    { id: "1013", min: 25, reaction: "lost" },
    { id: "1034", min: 41, text: "Can an actor be another system, not a person?", status: "addressed" },
    { id: "1002", min: 49, text: "איך מחליטים מה הגבול של המערכת?" },
    { id: "1029", min: 57, reaction: "cant-hear", anonymous: true, status: "addressed" },
    { id: "1037", min: 66, text: "Is the diagram tool on the lab machines free for students?", status: "ignored" },
    { id: "1006", min: 72, text: "Could you show the bike-share diagram again at the end?" },
    { id: "1032", min: 85, text: "Which diagram types are in the exam?", anonymous: true },
  ],
  [
    { id: "1010", min: 9, text: "Do preconditions count as part of the main flow?", status: "addressed" },
    { id: "1015", min: 19, reaction: "too-fast", anonymous: true },
    { id: "1020", min: 20, reaction: "too-fast" },
    { id: "1028", min: 34, text: "How many alternative flows is too many?" },
    { id: "1019", min: 42, text: "Можно ли писать основной поток в виде таблицы?", status: "addressed" },
    { id: "1011", min: 51, text: "Should the main flow mention the UI, like \"clicks the button\"?", status: "addressed" },
    { id: "1035", min: 68, reaction: "repeat", anonymous: true },
    { id: "1004", min: 74, text: "متى سيتم نشر ملخص المحاضرة؟", status: "addressed" },
    { id: "1038", min: 86, text: "Great session, the worked example made it click." },
  ],
];

/** Comments on General and on the Assignment 2 Topic, between Sessions. Days after the first past Session. */
const GENERAL_COMMENTS: (SeedComment & { day: number })[] = [
  { id: "1016", day: 2, min: 0, text: "Where are the lab exercises posted?", status: "addressed" },
  { id: "1027", day: 9, min: 0, text: "Could office hours move to after the lecture?", anonymous: true },
  { id: "1003", day: 16, min: 0, text: "Is there a practice exam?" },
  { id: "1039", day: 17, min: 0, text: "The Wi-Fi in the lecture hall keeps dropping.", anonymous: true, status: "ignored" },
];
const ASSIGNMENT_COMMENTS: (SeedComment & { day: number })[] = [
  { id: "1018", day: 22, min: 0, text: "Can the actors be described in a table instead of prose?", status: "addressed" },
  { id: "1025", day: 23, min: 0, text: "Is there a word limit for Assignment 2?", anonymous: true },
  { id: "1009", day: 24, min: 0, text: "Можно ли сдать задание на день позже по болезни?" },
];

/** A closed, shared Poll in each of the first three past Sessions (the fourth is scripted in `seedDemo`). */
const PAST_POLLS: { min: number; question: string; options: string[]; correctOption?: number; explanation?: string }[] = [
  { min: 50, question: "How much software engineering have you done before?", options: ["None", "A course project", "An internship", "A job"] },
  { min: 60, question: "Which is a non-functional requirement?", options: ["Users can reset a password", "Pages load in under 2 s", "Admins can export a report"], correctOption: 1, explanation: "It says how well the system must work. The other two say what it does." },
  { min: 55, question: "Is the bike-share payment system an actor?", options: ["Yes, a supporting actor", "No, it's inside the system", "Not sure"] },
];

/** The other demo Courses' held Sessions: a few Comments and one shared Poll each. */
const OTHER_CONTENT: Record<string, { comments: { text?: string; reaction?: SeedComment["reaction"]; anonymous?: true; status?: SeedComment["status"] }[][]; polls: { question: string; options: string[] }[] }> = {
  "Data Structures (demo)": {
    comments: [
      [
        { text: "Is an ArrayList a linked list underneath?", status: "addressed" },
        { reaction: "too-fast", anonymous: true },
        { reaction: "too-fast" },
        { text: "Can we use Python for the assignments?", status: "addressed" },
        { text: "מה הסיבוכיות של הכנסה לאמצע מערך?" },
      ],
      [
        { text: "Why is a hash table lookup O(1) if there are collisions?", status: "addressed" },
        { reaction: "lost", anonymous: true },
        { text: "Could you redraw the chaining example?", status: "addressed" },
        { text: "Будет ли на экзамене открытая адресация?", anonymous: true },
      ],
      [
        { text: "What's the difference between a BST and a heap?", status: "addressed" },
        { reaction: "repeat" },
        { text: "Is the AVL rotation on the exam?" },
        { text: "The room is too warm.", anonymous: true, status: "ignored" },
        { text: "كيف نختار بين شجرة وجدول تجزئة؟" },
      ],
    ],
    polls: [
      { question: "Which is faster for random access?", options: ["Array", "Linked list", "The same"] },
      { question: "What's the worst case of a hash lookup?", options: ["O(1)", "O(log n)", "O(n)"] },
      { question: "Which structure would you use for a priority queue?", options: ["Sorted array", "Heap", "BST", "Linked list"] },
    ],
  },
  "Human–Computer Interaction (demo)": {
    comments: [
      [
        { text: "Do we have to recruit our own usability testers?", status: "addressed" },
        { text: "Can the prototype be on paper?", status: "addressed" },
        { reaction: "cant-hear", anonymous: true },
        { text: "האם אפשר להגיש בזוגות?" },
      ],
      [
        { text: "How many of Nielsen's heuristics do we need to cite?", status: "addressed" },
        { reaction: "too-fast", anonymous: true },
        { text: "Is Figma allowed for the prototype?" },
        { text: "هل هناك أمثلة على تقييم سابق؟", anonymous: true },
      ],
      [
        { text: "What's a good number of participants for a think-aloud test?", status: "addressed" },
        { reaction: "lost" },
        { text: "Can we see last year's best project?" },
        { text: "Спасибо за разбор примеров!" },
        { text: "Too many slides today.", anonymous: true, status: "ignored" },
      ],
    ],
    polls: [
      { question: "Have you run a usability test before?", options: ["Yes", "No"] },
      { question: "Which heuristic is broken most often?", options: ["Visibility of status", "Error prevention", "Consistency", "Recognition over recall"] },
      { question: "How many test participants find most problems?", options: ["1–2", "About 5", "20+"] },
    ],
  },
};

/**
 * Two earlier Assignments whose Reviews are already shared, so Help has something to match: the
 * warm-up was matched weeks ago, and Assignment 1 has Help requests and offers waiting, matched at
 * its deadline the day after the demo or with Match now. Their Reviews come from the fake LLM's
 * text-derived levels, so the seed reads them back to choose who asks and who offers.
 */
const EARLIER_ASSIGNMENTS = [
  {
    title: "Warm-up: stakeholders",
    instructions:
      "Name two stakeholders of the campus bike-share system in the brief. For each, say what they need from it " +
      "and one thing that would make them stop using it.",
    criteria: ["Stakeholders", "Needs", "Risks"],
    submissions: [
      ["1001", "Commuting students need a bike within five minutes of a lecture hall. Campus security needs to know who has each bike. Students would stop if bikes were often broken; security would object if bikes were left blocking fire exits."],
      ["1002", "The two stakeholders are the student rider and the maintenance team. Riders want unlocking to be quick from a phone. Maintenance wants reports of flat tyres with the dock number. If repairs took a week riders would give up."],
      ["1003", "First: staff who cycle between buildings, who need docks at the admin offices too. Second: the university finance office, who need the scheme to cover its costs. Staff leave if docks are always empty at 9am."],
      ["1004", "Visitors on open days want to rent without a student card. The IT department wants the app to use the existing campus login. Visitors stop if signup takes longer than walking."],
      ["1005", "Disabled students need adapted tricycles bookable in advance. The sustainability office wants usage numbers to report carbon savings. If adapted bikes are never available the first group is excluded entirely."],
      ["1006", "Riders and the company that runs the docks. Riders need it cheap. The company needs it profitable."],
      ["1008", "Night-shift lab staff need bikes after midnight when buses stop. Residence managers need docks that don't block the bins. Lab staff would stop using it if the app locked them out after 11pm."],
      ["1009", "Международные студенты: им нужен интерфейс на нескольких языках. Охрана кампуса: им нужен журнал аренды. Студенты уйдут, если оплата требует местной банковской карты."],
      ["1011", "Lecturers who teach in two buildings need a bike for the ten-minute gap. Grounds staff need docks placed away from lawns. If no bike is free at the hour change lecturers will drive instead."],
      ["1012", "סטודנטים שגרים מחוץ לקמפוס צריכים להחזיר אופניים בתחנת הרכבת. עיריית העיר צריכה שהאופניים לא יחסמו מדרכות. אם אין תחנה ליד הרכבת הם לא ישתמשו."],
      ["1014", "Parents visiting their kids want simple pay-per-ride. The student union wants a free first half hour for members. Parents leave if they have to download yet another app."],
      ["1015", "Cycling club members want to borrow road bikes for weekends. Insurance wants proof each rider accepted the terms. Club members stop if the bikes are too heavy for longer rides."],
    ],
  },
  {
    title: "Assignment 1",
    instructions:
      "Write five functional and three non-functional requirements for the campus bike-share system. Make each " +
      "one testable, and say how you would test it.",
    criteria: ["Functional requirements", "Non-functional requirements", "Testability"],
    submissions: [
      ["1001", "F1 A rider unlocks a bike by scanning its QR code. F2 A rider sees free bikes per dock on a map. F3 A rider reports a fault with a photo. F4 Staff mark a bike out of service. F5 A rider sees their past rides. N1 Unlocking takes under 3 seconds on 4G. N2 The map works at 200 % zoom. N3 99.5 % monthly uptime. Each is tested with a timed script or the uptime monitor."],
      ["1003", "Functional: register with campus login; reserve a bike for 10 minutes; end a ride at any dock; pay per ride; get a receipt by email. Non-functional: secure storage of payment data, fast app, available in Hebrew and Arabic. Testing: user tests with five students."],
      ["1004", "The system shall let riders reserve, unlock, return and pay, and let admins move bikes between docks. It should be fast, safe and easy. We test by asking users if they like it."],
      ["1005", "1. Riders can book an adapted tricycle up to 24 h ahead. 2. Docks show a light when a bike is reserved. 3. The app warns when a ride passes 2 h. 4. Admins export monthly usage as CSV. 5. Riders rate a bike after a ride. Non-functional: WCAG 2.2 AA; booking confirmed within 1 s; data kept 12 months only. Tests: automated accessibility scan, load test of 500 bookings a minute, a retention job check."],
      ["1006", "Rent bike. Return bike. Pay. It must be quick. Test it works."],
      ["1008", "F: find nearest bike; unlock; lock at a dock; report a missing bike; extend a reservation. NF: battery-friendly location use, response under 2 s, works offline for unlock via Bluetooth. Each requirement gets an acceptance test written as given/when/then."],
      ["1009", "Функциональные: регистрация, аренда, возврат, оплата, история поездок. Нефункциональные: интерфейс на трёх языках, время ответа менее 2 секунд, шифрование данных. Тестирование: ручные проверки по сценариям."],
      ["1010", "Riders must be able to unlock bikes and pay; staff must see bike locations. The app must be reliable and not crash. Reliability is tested by running it for a week."],
      ["1011", "F1 Unlock with student card at the dock. F2 Return to any dock and stop the timer. F3 Charge after the free 30 minutes. F4 Notify maintenance of a flat tyre. F5 Show dock capacity live. N1 Card read under 1 s. N2 No ride lost if the network drops during return. N3 Logs kept for audit. Tests: hardware bench test, a chaos test cutting the network mid-return, and an audit log query."],
      ["1013", "Users can see a map of bikes and rent them. Admins can add docks. It should be secure and scale. I would test security with a penetration test."],
      ["1016", "The rider reserves, unlocks and returns; the system charges and emails a receipt; staff rebalance docks. Non-functional: 2-second response, 1,000 concurrent users, GDPR-compliant deletion. Tests: timing in CI, a k6 load test, and a deletion request checked in the database."],
      ["1018", "Functional requirements are rent, return and report. Non-functional requirements are usability and performance."],
    ],
  },
] as const;

/** A documentation address block (TEST-NET-2) stands in for the classroom network; TEST-NET-3 for mobile data. */
const CLASSROOM = (n: number) => `198.51.100.${n}`;
const MOBILE = (n: number) => `203.0.113.${n}`;

const MIN = 60_000;
/** The lab Session today: this long, and this long after the demo Session (or before it, if it would run past midnight). */
const LAB_MINUTES = 90;
const LAB_GAP = 30;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Today's second Session, so the Course page shows two today cards: after the demo Session if it fits the day, else before. */
function labTimes(start: string, end: string): { start: string; end: string } {
  const after = minutesOf(end) + LAB_GAP;
  if (after + LAB_MINUTES < 24 * 60) return { start: timeOf(after), end: timeOf(after + LAB_MINUTES) };
  const before = minutesOf(start) - LAB_GAP - LAB_MINUTES;
  if (before >= 0) return { start: timeOf(before), end: timeOf(before + LAB_MINUTES) };
  throw new Error("Leave two hours before or after the demo Session for today's lab Session.");
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Deletes the Lecturer's demo Courses (by name; a real Course is never touched) and everything
 * they own: each module deletes its own data first, Course last, so an interrupted run is
 * finished by the next.
 */
export async function deleteDemoCourses(deps: { modules: SeedDeps["modules"]; lecturerId: number }): Promise<void> {
  const { course, attendance, feedback, summaries, homework } = deps.modules;
  const demos = course.listCourses(deps.lecturerId).filter((c) => isDemoCourse(c.name));
  for (const { id } of demos) {
    attendance.deleteCourseData(id);
    feedback.deleteCourseData(id);
    await summaries.deleteCourseData(id);
    await homework.deleteCourseData(id);
    course.deleteCourse(id);
  }
}

/**
 * `seed:demo`: builds the demo Courses through module operations only, re-enacting their past on
 * the Clock. The main one has four weekly Sessions with attendance, Comments and a Poll, last
 * Session's published summary, Assignment 2 with eight Submissions, the demo Session and a lab
 * today, and two upcoming Sessions; the others a Roster, three Sessions with attendance, one
 * today and one upcoming. Nothing moves past the Clock's starting
 * moment except the Late Submission when the due date is still ahead, and the Clock is put back
 * at the end.
 */
export async function seedDemo(deps: SeedDeps, options: SeedOptions): Promise<SeedResult> {
  const { course, attendance, feedback, summaries, homework } = deps.modules;
  const { jobs, clock, lecturerId } = deps;
  const timeZone = deps.timeZone ?? DEFAULT_TIME_ZONE;
  const fixture = (...parts: string[]) => readFileSync(path.join(deps.fixturesDir ?? FIXTURES_DIR, ...parts));

  if (!DATE.test(options.date) || !TIME.test(options.start) || !TIME.test(options.end) || options.start >= options.end) {
    throw new Error("Give --date YYYY-MM-DD, --start HH:MM and --end HH:MM, with the start before the end.");
  }
  const lab = labTimes(options.start, options.end);
  const limit = clock.now();
  const at = (instant: Date) => clock.set(instant < limit ? instant : limit);
  const local = (date: string, time: string, plusMinutes = 0) =>
    new Date(localInstant(date, time, timeZone).getTime() + plusMinutes * MIN);

  const existing = course.listCourses(lecturerId).find((c) => DEMO_COURSE_NAMES.includes(c.name));
  if (!options.replace && existing) {
    throw new Error(`A Course named "${existing.name}" already exists. Run again with --replace to seed fresh demo Courses.`);
  }
  await deleteDemoCourses({ modules: deps.modules, lecturerId });

  /**
   * Attendance for a held Session: most check in on the classroom network, a few from mobile data
   * (never approved, so Absent once the window closes), some don't come; one Manual present and
   * one Manual absent. `variant` changes who, Session to Session.
   */
  const holdSession = (session: Session, variant: number, roster: RosterEntry[]) => {
    at(local(session.date, session.start, -5));
    attendance.openWindow(session.id, { ipv4: CLASSROOM(2), ipv6: null });
    const absent: RosterEntry[] = [];
    roster.forEach((e, i) => {
      if ((i * 7 + variant * 3) % 10 === 0) return absent.push(e);
      at(local(session.date, session.start, (i % 12) - 4));
      const mobile = (i + variant) % 13 === 0;
      attendance.checkIn(session.id, e.id, mobile ? MOBILE(10 + i) : CLASSROOM(10 + i), `seed-${e.courseId}-${e.studentId}`);
    });
    at(local(session.date, session.start, 20));
    attendance.mark(session.id, absent[0]!.id, true);
    attendance.mark(session.id, roster[(variant * 11 + 6) % roster.length]!.id, false);
    at(local(session.date, session.end));
    attendance.closeWindow(session.id);
  };

  /** A Comment needs a claimed phone: claim, comment, and reset the Claim so every entry stays unclaimed. */
  const commentAs = (courseId: number, who: RosterEntry, topicId: number, input: { text?: string; reaction?: string; anonymous?: boolean }) => {
    const token = `seed-${courseId}-${who.studentId}`;
    course.claim(courseId, who.studentId, token);
    const made = feedback.comment(token, topicId, input);
    course.resetClaim(courseId, who.id);
    return made.id;
  };

  /** Comments at their moments, then each moved to its final status. */
  const postComments = (courseId: number, items: { who: RosterEntry; topicId: number; at: Date; c: Omit<SeedComment, "id" | "min"> }[]) => {
    for (const { who, topicId, at: when, c } of items) {
      at(when);
      const id = commentAs(courseId, who, topicId, { text: c.text, reaction: c.reaction, anonymous: c.anonymous });
      if (c.status) feedback.setStatus(courseId, [id], c.status);
    }
  };

  /** A Poll run in class: opened, voted on by most of those present, closed and its results shared. */
  const runPoll = (courseId: number, session: Session, topicId: number, minute: number, poll: { question: string; options: string[]; correctOption?: number; explanation?: string }, roster: RosterEntry[], seedN: number) => {
    at(local(session.date, session.start, minute));
    const made = feedback.createPoll(courseId, { topicId, question: poll.question, options: poll.options, correctOption: poll.correctOption, explanation: poll.explanation, opensAt: "now" });
    roster.forEach((e, i) => {
      if ((i + seedN) % 4 === 3 || !attendance.isPresent(session.id, e.id)) return;
      // Lean towards one answer so the bars aren't flat.
      const pick = (i * 7 + seedN) % 5 < 3 ? seedN % made.options.length : (i * 3 + seedN) % made.options.length;
      feedback.vote(made.id, e.id, made.options[pick]!.id);
    });
    at(local(session.date, session.start, minute + 3));
    feedback.closePoll(courseId, made.id);
    feedback.shareResults(courseId, made.id);
    return made;
  };

  try {
    const pastDates = [28, 21, 14, 7].map((d) => addDays(options.date, -d));
    const upcomingDates = [7, 14].map((d) => addDays(options.date, d));
    const created = local(pastDates[0]!, options.start, -7 * 24 * 60);

    for (const other of OTHER_DEMO_COURSES) {
      at(created);
      const id = course.createCourse(lecturerId, other.name).id;
      course.updateCourse(id, { translationLanguages: LANGUAGES });
      const names = [...ROSTER.slice(other.rosterFrom), ...ROSTER.slice(0, other.rosterFrom)].slice(0, 16);
      const otherRoster = names.map((name, i) => course.addRosterEntry(id, String(other.firstId + i), name));
      const { start, end } = other.today;
      const sessions = [...pastDates.slice(1), options.date, upcomingDates[0]!].map((date) =>
        course.createSession(id, { date, start, end }),
      );
      sessions.slice(0, 3).forEach((session, s) => holdSession(session, s, otherRoster));
      const content = OTHER_CONTENT[other.name]!;
      const otherTopics = feedback.listTopics(id);
      sessions.slice(0, 3).forEach((session, s) => {
        const topicId = otherTopics.find((x) => x.sessionId === session.id)!.id;
        postComments(
          id,
          content.comments[s]!.map((c, i) => ({
            who: otherRoster[(i * 5 + s * 3) % otherRoster.length]!,
            topicId,
            at: local(session.date, start, 8 + i * 14),
            c,
          })),
        );
        runPoll(id, session, topicId, 45, content.polls[s]!, otherRoster, s + 1);
      });
    }

    at(created);
    const courseId = course.createCourse(lecturerId, DEMO_COURSE_NAME).id;
    course.updateCourse(courseId, { translationLanguages: LANGUAGES });
    const roster = ROSTER.map((name, i) => course.addRosterEntry(courseId, String(1001 + i), name));
    const entry = (studentId: string) => roster.find((e) => e.studentId === studentId)!;
    const past = pastDates.map((date) => course.createSession(courseId, { date, start: options.start, end: options.end }));
    const demo = course.createSession(courseId, { date: options.date, start: options.start, end: options.end });
    course.createSession(courseId, { date: options.date, ...lab });
    for (const date of upcomingDates) course.createSession(courseId, { date, start: options.start, end: options.end });
    feedback.addTopic(courseId, "Assignment 2");
    const topics = feedback.listTopics(courseId);
    const topicOf = (session: Session) => topics.find((x) => x.sessionId === session.id)!.id;
    const assignmentTopic = topics.find((x) => x.name === "Assignment 2")!.id;

    past.forEach((session, s) => holdSession(session, s, roster));

    const during = (session: Session, minutes: number) => at(local(session.date, session.start, minutes));
    const [s1, s2, s3, s4] = past as [Session, Session, Session, Session];
    during(s1, 15);
    const slides = commentAs(courseId, entry("1013"), topicOf(s1), { text: "Could you post the slides after class?" });
    const cold = commentAs(courseId, entry("1020"), topicOf(s1), { text: "It's very cold in the room today.", anonymous: true });
    feedback.setStatus(courseId, [slides], "addressed");
    feedback.setStatus(courseId, [cold], "ignored");
    during(s2, 40);
    const nfr = commentAs(courseId, entry("1002"), topicOf(s2), {
      text: "What's the difference between functional and non-functional requirements?",
    });
    feedback.setStatus(courseId, [nfr], "addressed");
    commentAs(courseId, entry("1027"), topicOf(s2), { text: "There's a lot of text on the slides.", anonymous: true });
    // A quick-reaction group: four "Too fast" in a few minutes, dealt with at once.
    const tooFast = ["1011", "1015", "1022", "1033"].map((id, i) => {
      during(s3, 30 + i);
      return commentAs(courseId, entry(id), topicOf(s3), { reaction: "too-fast", anonymous: i % 2 === 1 });
    });
    feedback.setStatus(courseId, tooFast, "addressed");
    commentAs(courseId, entry("1019"), topicOf(s3), { text: "Can we see an example of a non-functional requirement?" });
    during(s4, 25);
    const repeat = commentAs(courseId, entry("1024"), topicOf(s4), { text: "Can you repeat the part about extensions?", anonymous: true });
    feedback.setStatus(courseId, [repeat], "addressed");
    during(s4, 80);
    const pinned = commentAs(courseId, entry("1007"), topicOf(s4), {
      text: "Will Assignment 2 need alternative flows for every use case?",
    });
    feedback.setStatus(courseId, [pinned], "pinned");
    commentAs(courseId, entry("1031"), assignmentTopic, { text: "Can we hand in Assignment 2 as a PDF?" });

    // The rest of each past Session's Comments and Polls, and the between-Sessions questions.
    past.forEach((session, s) => {
      postComments(
        courseId,
        MAIN_COMMENTS[s]!.map(({ id, min, ...c }) => ({ who: entry(id), topicId: topicOf(session), at: local(session.date, session.start, min), c })),
      );
      const poll = PAST_POLLS[s];
      if (poll) runPoll(courseId, session, topicOf(session), poll.min, poll, roster, s);
    });
    const generalTopic = topics.find((x) => x.kind === "general")!.id;
    const between = (list: typeof GENERAL_COMMENTS, topicId: number) =>
      postComments(
        courseId,
        list.map(({ id, day, ...c }) => ({ who: entry(id), topicId, at: local(addDays(pastDates[0]!, day), "20:00", Number(id) % 60), c })),
      );
    between(GENERAL_COMMENTS, generalTopic);
    between(ASSIGNMENT_COMMENTS, assignmentTopic);

    // The earlier Assignments, re-enacted from set to shared (and the warm-up matched).
    const assignmentsWithHelp = [
      { spec: EARLIER_ASSIGNMENTS[0], set: s1, due: addDays(s2.date, -1), sharedOn: addDays(s2.date, 1), deadline: local(addDays(s2.date, 4), "12:00"), matchOnSeed: true },
      { spec: EARLIER_ASSIGNMENTS[1], set: s2, due: addDays(s3.date, -1), sharedOn: addDays(s3.date, 1), deadline: local(addDays(options.date, 1), "12:00"), matchOnSeed: false },
    ];
    for (const a of assignmentsWithHelp) {
      at(local(a.set.date, a.set.end, 10));
      const dueAt = local(a.due, "23:59");
      const id = homework.setAssignment(courseId, {
        title: a.spec.title,
        instructions: a.spec.instructions,
        criteria: [...a.spec.criteria],
        dueAt: dueAt.toISOString(),
      }).id;
      for (const [i, [studentId, text]] of a.spec.submissions.entries()) {
        at(local(addDays(a.set.date, 1 + (i % 5)), "18:00", i * 23));
        await homework.submit(id, entry(studentId).id, { text });
      }
      at(local(a.sharedOn, "09:00"));
      homework.startReviewRun(id);
      await jobs.runDue();
      const reviewed = homework.lecturerView(id);
      reviewed.submissions.filter((_, i) => i % 3 !== 2).forEach((sub) => homework.checkReview(id, sub.id));
      at(local(a.sharedOn, "10:00"));
      homework.release(id, a.deadline.toISOString(), { shareUnchecked: true });
      // Over the next day, most of those not yet there ask for help and half of those who got it offer.
      reviewed.submissions.forEach((sub, i) => {
        sub.review.levels.forEach((l, c) => {
          at(local(a.sharedOn, "12:00", i * 37 + c * 11));
          if (l.level !== "secure" && (i + c) % 4 !== 3) homework.requestHelp(id, l.criterionId, sub.rosterEntryId);
          else if (l.level === "secure" && (i + c) % 2 === 0) homework.offerHelp(id, l.criterionId, sub.rosterEntryId);
        });
      });
      if (a.matchOnSeed) {
        at(new Date(a.deadline.getTime() - 60 * MIN));
        homework.matchNow(id);
        await jobs.runDue();
      }
    }

    // Last Session's Poll, run and closed in class, its results shared.
    during(s4, 60);
    const poll = feedback.createPoll(courseId, {
      topicId: topicOf(s4),
      question: "Which part of a use case is hardest?",
      options: ["Finding the actors", "Naming the goal", "The main flow", "Alternative flows"],
      opensAt: "now",
    });
    roster.forEach((e, i) => {
      if (i % 3 === 2 || !attendance.isPresent(s4.id, e.id)) return;
      feedback.vote(poll.id, e.id, poll.options[(i * 5) % 4]!.id);
    });
    during(s4, 63);
    feedback.closePoll(courseId, poll.id);
    feedback.shareResults(courseId, poll.id);

    // Last Session's summary, generated from the 90-minute Transcript, published and translated.
    at(local(s4.date, s4.end, 120));
    await summaries.uploadTranscript(s4.id, {
      text: fixture("transcripts", "lecture-90min.vtt").toString("utf8"),
      fileName: "lecture-90min.vtt",
    });
    summaries.generate(s4.id);
    await jobs.runDue();
    const draft = summaries.forLecturer(s4.id);
    if (draft.state !== "draft") throw new Error(`Last Session's summary didn't generate: ${draft.error ?? draft.state}`);
    summaries.publish(s4.id, draft.versions[0]!.id);
    await jobs.runDue();

    // Assignment 2, set after last Session and due the evening before the demo.
    at(local(s4.date, s4.end, 10));
    const dueAt = local(addDays(options.date, -1), "23:59");
    const assignmentId = homework.setAssignment(courseId, { ...ASSIGNMENT, dueAt: dueAt.toISOString() }).id;
    for (const [i, sub] of SUBMISSIONS.entries()) {
      if (sub.late) {
        const morning = local(options.date, "08:30");
        clock.set(morning < limit ? morning : limit > dueAt ? limit : new Date(dueAt.getTime() + MIN));
      } else {
        at(local(addDays(s4.date, 1 + (i % 5)), "19:00", i * 17));
      }
      const bytes = fixture("submissions", sub.file);
      const input = sub.pdf
        ? { pdf: new Uint8Array(bytes), fileName: "assignment-2.pdf" }
        : { text: bytes.toString("utf8") };
      await homework.submit(assignmentId, entry(sub.studentId).id, input);
    }

    // The demo Session: the clip Transcript uploaded but not generated, and two draft Polls.
    clock.set(limit);
    await summaries.uploadTranscript(demo.id, {
      text: fixture("transcripts", "clip-5min.vtt").toString("utf8"),
      fileName: "clip-5min.vtt",
    });
    feedback.createPoll(courseId, {
      topicId: topicOf(demo),
      question: "How is the pace so far?",
      options: ["Too slow", "About right", "Too fast"],
    });
    feedback.createPoll(courseId, { topicId: topicOf(demo), question: "Which topic should we review next week?", options: ["Sequence diagrams"] });

    const submitters = SUBMISSIONS.map((sub) => ({
      studentId: sub.studentId,
      name: entry(sub.studentId).name,
      pdf: !!sub.pdf,
      late: !!sub.late,
    }));
    const report = [
      `Seeded "${DEMO_COURSE_NAME}" (Course ${courseId}): 40 unclaimed Students (IDs 1001–1040), 4 past Sessions,`,
      `the demo Session on ${options.date} ${options.start}–${options.end} at /s/${demo.qrCode}, a lab ${lab.start}–${lab.end},`,
      `2 upcoming Sessions, and Assignment 2 due ${dueAt.toISOString()}.`,
      `Earlier: "${EARLIER_ASSIGNMENTS[0].title}" with its Help matched, and "${EARLIER_ASSIGNMENTS[1].title}" with Help requests waiting (Match now on its page).`,
      `Also seeded ${OTHER_DEMO_COURSES.map((c) => `"${c.name}" (today ${c.today.start}–${c.today.end})`).join(" and ")},`,
      ...signInLine(deps.lecturerIdNumber ?? course.readLecturer(lecturerId).idNumber),
      "Demo IDs with a Submission (claim one on a phone to show Release and Help):",
      ...submitters.map((s) => `  ${s.studentId}  ${s.name}${s.pdf ? "  (PDF)" : ""}${s.late ? "  (Late)" : ""}`),
      ...(limit < dueAt ? [`Note: Assignment 2 isn't due until ${dueAt.toISOString()}; the review run can start after that.`] : []),
    ].join("\n");
    return { courseId, demoSessionId: demo.id, assignmentId, submitters, report };
  } finally {
    clock.set(limit);
  }
}

/** The sign-in line of the report, left out when no Lecturer ID is known (never "null"). */
const signInLine = (idNumber: string | null | undefined) =>
  idNumber ? [`Sign in with Lecturer ID ${idNumber} (LECTURER_ID_NUMBER).`] : [];
