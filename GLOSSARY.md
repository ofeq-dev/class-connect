# Class Connect

Simple, phone-first tools for teaching a live course: attendance, comments, polls, lecture summaries and homework review.

## Language

### People

**Lecturer**:
The person who runs a Course and its Sessions. Each has their own account, and sees only their own Courses.
_Avoid_: Teacher, instructor

**Admin**:
The Lecturer who runs Class Connect: the first one, set in the server's config. They add, pause and delete other Lecturers, and can Step in. They never know another Lecturer's password.
_Avoid_: Superuser, root, owner, manager

**Step in**:
The Admin opening a Lecturer's Courses to help, with everything the Lecturer can do. It ends after an hour, or when they Step out. The Lecturer sees each time and what was changed.
_Avoid_: Impersonate, take over, override, log in as

**One-time link**:
The link the Admin sends a Lecturer to set their password, the first time or when they've forgotten it. It works once, for 7 days.
_Avoid_: Invite, invitation, reset link, magic link

**Lecturer ID**:
The number the Lecturer signs in with, along with a password, such as 123456789. It is only for signing in: just the Lecturer and the Admin see it.
_Avoid_: Staff number

**Student**:
A person enrolled in a Course who comes to its Sessions.
_Avoid_: Pupil, user, participant

### Teaching structure

**Course**:
A class that runs over many Sessions, with its own Students and one Lecturer.
_Avoid_: Class, module

**Homework only Course**:
A Course for a class without phones. It has just its Roster, Assignments and Reviews. The Lecturer adds each Student's work for them and prints the Reviews to give back. It is a setting: turning it on hides everything else and stops the Students' phones working with the Course, and turning it off brings it all back.
_Avoid_: Offline course, lite mode, paper mode

**Roster**:
The list of Students enrolled in a Course. The Lecturer imports it. In a Homework only Course a name is enough; elsewhere each Student needs a student ID.
_Avoid_: Class list, enrolment list, register

**Session**:
One meeting of a Course, on a date, with a start and end time. It is always named by its date and start time, such as "Tue 1 Dec 09:00".
_Avoid_: Class, lecture, meeting, lesson, "Session 4"

### Attendance

**Check-in**:
A Student scanning the Session's QR code to say they are here. On the Classroom network it counts straight away. On any other network it is a Pending check-in.
_Avoid_: Sign-in, registration, attendance mark

**Check-in window**:
The time when a Session takes Check-ins. The Lecturer opens and closes it, and can open it again; it closes by itself at midnight, or when the Lecturer ends the Session. Only one is open per Course: opening one closes any other Session's. While it is open, and only then, the QR code is on the projector. Manual marks work whether it is open or not.
_Avoid_: Attendance period, registration window

**Word link**:
A three-word web address, such as `cc.ofeq.dev/amber-otter-lamp`, that leads to a Session's Check-in or to a Poll. It is shown under the QR code for phones that can't scan.
_Avoid_: Short link, slug, code

**Classroom network**:
A network the Session accepts Check-ins from: the one the Lecturer is on when the Check-in window opens, plus any network the Lecturer approves.
_Avoid_: Campus Wi-Fi, local network

**Pending check-in**:
A Check-in from a network that isn't a Classroom network yet. It waits for the Lecturer to approve that network. If the Check-in window closes first, the Student counts as absent.
_Avoid_: Unverified check-in, refused check-in, waiting

**Network approval**:
The Lecturer turning a network into a Classroom network with one tap, for this Session only. Every Pending check-in from that network then counts.
_Avoid_: Whitelisting, IP approval

**Manual mark**:
The Lecturer marking a Student present or absent by hand, at any time. It replaces whatever was there before. A later Check-in never undoes it: after a present mark it changes nothing, and after an absent mark it becomes a Held check-in.
_Avoid_: Override, manual check-in

**Held check-in**:
A Check-in from a Student the Lecturer has marked absent by hand. The Student stays absent until the Lecturer decides: **Allow** makes them present from the time they first scanned, **Keep absent** leaves the mark. The Lecturer can decide even after the Check-in window closes.
_Avoid_: Held scan, late scan, blocked check-in

**Attendance sheet**:
The Course's record of who came to each Session: every Student on the Roster against every Session, each marked Present, Manual or Absent. Attendance belongs to the Student's place on the Roster, not to a phone.
_Avoid_: Register, attendance list, spreadsheet

### Comments and polls

**Topic**:
What a Comment or Poll is about: the Course in general, one Session, or something the Lecturer names, such as an assignment or an exam.
_Avoid_: Subject, category, channel

**Comment**:
A note a Student sends the Lecturer about one Topic. It carries the Student's name unless they choose to send it anonymously. Only the Lecturer and the Student who wrote it can see it.
_Avoid_: Feedback, question, post, message

**Poll**:
A question with one-choice answers that the Lecturer asks the Students about one Topic. Only one Poll is open at a time: opening another closes the first. Until its results are shared, a closed Poll from today's Session can be Reopened or Restarted; one from an earlier Session can only be copied.
_Avoid_: Survey, quiz

**Vote**:
A Student's one answer to a Poll. They can change it while the Poll is open. The Lecturer sees only the totals, never who voted for what.
_Avoid_: Response, answer, ballot

**Reopen**:
Opening a closed Poll again with its Votes kept, so Students can vote or change their Vote. Not possible once its results are shared.
_Avoid_: Resume, unclose

**Restart**:
Clearing all Votes on a closed Poll and opening it again from zero. Not possible once its results are shared.
_Avoid_: Reset, rerun

**Share results**:
Showing a closed Poll's totals to the Students and on the projector. Closing a Poll only stops voting; until its results are shared, only the Lecturer sees them. It can't be undone.
_Avoid_: Publish, reveal, release

### Students' phones

**Claim**:
A Student finding their name on the Roster the first time they scan, which ties it to their phone. After that, one scan checks them in.
_Avoid_: Registration, sign-up, login

**Claim reset**:
The Lecturer undoing a Claim, so the Student can claim again, for example on a new phone. Their attendance is kept.
_Avoid_: Unbind, unlink, account reset

### Session summaries

**Transcript**:
A written record of what was said in a Session, with times if it has them. The Lecturer uploads it.
_Avoid_: Captions, subtitles, recording

**Session summary**:
An overview of a Session written by AI from its Transcript. The Lecturer checks and edits it before Students can see it.
_Avoid_: Video summary, lecture summary, notes

### Homework

**Assignment**:
A piece of homework the Lecturer sets, with instructions and a due date.
_Avoid_: Homework (as a count noun), task, exercise

**Homework sheet**:
An Assignment's questions on paper, printed from the app in a Homework only Course: a copy for each Student with their name, the page number and a QR code. It is typeset from the questions, or is the Lecturer's own PDF. The QR code says whose copy it is only to the app; it holds no name and isn't a link.
_Avoid_: Worksheet, handout, form

**Scanned page**:
A picture of one page of a Student's homework, from the pile the Lecturer scans in. Its QR code says whose it is; the Lecturer places any that can't be matched, then confirms the pile. It isn't a Submission: the Student's work still has to be typed in from it.
_Avoid_: Upload, attachment

**Submission**:
What a Student hands in for an Assignment: pasted text or a PDF. They can replace it until the due date. One handed in after the due date is Late. In a Homework only Course the Lecturer adds it for them, and it is never Late.
_Avoid_: Answer, upload, attempt

**Criterion**:
One of the 3–5 things an Assignment is judged on, such as a question or a skill. On each one, a Submission is at one of three levels: Not yet, Partly or Got it.
_Avoid_: Rubric item, question (as the thing judged), mark, "Q1"

**Review**:
The judgement of one Submission: for every Criterion, a level, the evidence for it and feedback. It starts as an automatic draft. Students see it only after Share reviews.
_Avoid_: Marking, feedback (as the whole)

**Graded Assignment**:
An Assignment whose Reviews give a Grade. Each Criterion has points, adding up to 100, and can say what earns them. The Lecturer can add an **answer key**, with any rules for the review run to follow; Students never see it, or what earns the points. Its levels follow from the points: all of them is Got it, none is Not yet, anything between is Partly.
_Avoid_: Test, scored assignment

**Grade**:
A Review's number out of 100 on a Graded Assignment. The app adds it up from the points on each Criterion; the Lecturer can give a different one. AI suggests points, never the Grade.
_Avoid_: Score, mark (as the number)

**Surprising grade**:
A Grade 20 or more away from the Student's usual one, which is the middle of at least two earlier Checked Grades in the Course. It is listed first so the Lecturer looks at it. Only the Lecturer sees this.
_Avoid_: Outlier, anomaly, wrong grade

**Checked**:
A Review the Lecturer has looked at and saved or approved, rather than left as an automatic draft. Reviews can be shared while some are unchecked, but the Lecturer is told first.
_Avoid_: Approved, verified, final

**Share reviews**:
Showing every Student their Review, and the class summary, all at once. It also lets Students ask for or offer help. It can happen only once every on-time Submission has a Review; a Late Submission's Review is shared on its own afterwards. It can't be undone.
_Avoid_: Release, publish, return, send out

**Help request**:
A Student asking for a classmate's help with one Criterion where they got Not yet or Partly. They don't know who will help.
_Avoid_: Help ticket, plea

**Helper**:
A Student who reached Got it on a Criterion and offered to help a classmate with it. They don't know who will ask.
_Avoid_: Tutor, mentor, buddy

**Help match**:
The app pairing each Help request with a Helper on the same Criterion, all in one go, at the match deadline or earlier if the Lecturer chooses. Only then do the two learn each other's names. After that, no new requests or offers are taken.
_Avoid_: Buddy pairing, peer assignment, pairs
