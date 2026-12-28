import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../lecturer-auth";
import { DomainError, NotFoundError } from "../errors";
import { aCourse, makeTestApp, TEST_ID_NUMBER, TEST_PASSWORD, type TestApp } from "../testing";
import { LINK_DAYS, MAX_PER_ACCOUNT, MAX_PER_NETWORK, VISIT_MS } from ".";

let t: TestApp;
beforeEach(() => void (t = makeTestApp()));
afterEach(() => t.close());

const accounts = () => t.modules.accounts;
const NEW = "a long new password";
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof DomainError) return err.code;
    throw err;
  }
  throw new Error("expected a refusal");
};
const later = (ms: number) => t.fakes.clock.set(new Date(t.fakes.clock.now().getTime() + ms));
/** A second Lecturer who has set their password. */
function maya() {
  const { lecturerId, token } = accounts().addLecturer("Maya Katz", "2002");
  return { lecturerId, session: accounts().setPassword(token, NEW) };
}

describe("The first Lecturer", () => {
  it("is the admin, signs in as before, and a cookie from before accounts still works", () => {
    const session = accounts().signIn(` ${TEST_ID_NUMBER} `, TEST_PASSWORD, "net");
    expect(accounts().whoIs(session)).toEqual({ lecturerId: t.lecturer.id, admin: true, untold: false });
    expect(accounts().whoIs(String(t.lecturer.id))).toMatchObject({ admin: true });
    for (const bad of [null, "", "0", "99", "1.1", "1.0.0", "x"]) expect(accounts().whoIs(bad)).toBeNull();
  });

  it("keeps a password changed here over restarts, until the config has a new one", () => {
    const config = hashPassword("config password");
    accounts().ensureAdmin(t.lecturer.id, config);
    const session = accounts().changePassword(t.lecturer.id, "config password", "a much longer password", "net");
    accounts().ensureAdmin(t.lecturer.id, config);
    expect(accounts().whoIs(session)).not.toBeNull();
    expect(accounts().signIn(TEST_ID_NUMBER, "config password", "net")).toBeNull();
    accounts().ensureAdmin(t.lecturer.id, hashPassword("recovered password"));
    expect(accounts().whoIs(session)).toBeNull();
    expect(accounts().signIn(TEST_ID_NUMBER, "recovered password", "net")).not.toBeNull();
  });

  it("needs a longer password than the others", () => {
    expect(refusal(() => accounts().changePassword(t.lecturer.id, TEST_PASSWORD, "thirteen char", "net"))).toBe("password.too-short");
  });
});

describe("A one-time link", () => {
  it("sets the password once, and signs in", () => {
    const { lecturerId, token } = accounts().addLecturer("Maya Katz", "2002");
    expect(accounts().list()[1]).toMatchObject({ name: "Maya Katz", state: "invited", admin: false });
    expect(accounts().signIn("2002", "", "net")).toBeNull();
    expect(accounts().readLink(token)).toEqual({ name: "Maya Katz", idNumber: "2002" });
    expect(refusal(() => accounts().setPassword(token, "short"))).toBe("password.too-short");
    expect(accounts().whoIs(accounts().setPassword(token, NEW))).toEqual({ lecturerId, admin: false, untold: true });
    expect(refusal(() => accounts().setPassword(token, "another password"))).toBe("link.gone");
    expect(refusal(() => accounts().readLink(token))).toBe("link.gone");
    expect(accounts().signIn("2002", NEW, "net")).not.toBeNull();
    expect(accounts().list()[1]).toMatchObject({ state: "active", linkExpiresAt: null });
  });

  it("expires, and a new one replaces the last without stopping the old password", () => {
    const { lecturerId } = maya();
    const first = accounts().newLink(lecturerId);
    const second = accounts().newLink(lecturerId);
    expect(refusal(() => accounts().readLink(first))).toBe("link.gone");
    const signedIn = accounts().signIn("2002", NEW, "net");
    expect(signedIn).not.toBeNull();
    later(LINK_DAYS * 24 * 60 * 60_000);
    expect(refusal(() => accounts().setPassword(second, NEW))).toBe("link.gone");
    accounts().setPassword(accounts().newLink(lecturerId), "a replacement password");
    expect(accounts().whoIs(signedIn)).toBeNull();
    expect(accounts().signIn("2002", NEW, "net")).toBeNull();
  });

  it("isn't stored in a form that can be read back", () => {
    const { token } = accounts().addLecturer("Maya Katz", "2002");
    expect(JSON.stringify(accounts().list())).not.toContain(token);
    expect(Buffer.from(t.database.sqlite.serialize()).includes(token)).toBe(false);
  });
});

describe("Signing in", () => {
  it("stops after too many wrong passwords from one network, and nowhere else", () => {
    maya();
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) expect(accounts().signIn("2002", "wrong", "attacker")).toBeNull();
    expect(refusal(() => accounts().signIn("2002", NEW, "attacker"))).toBe("sign-in.too-many");
    expect(accounts().signIn("2002", NEW, "her school")).not.toBeNull();
    expect(accounts().signIn(TEST_ID_NUMBER, TEST_PASSWORD, "attacker")).not.toBeNull();
    later(15 * 60_000);
    expect(accounts().signIn("2002", NEW, "attacker")).not.toBeNull();
  });

  it("stops a network that tries many Lecturer IDs", () => {
    for (let i = 0; i < MAX_PER_NETWORK; i++) accounts().signIn(String(5000 + i), "wrong", "attacker");
    expect(refusal(() => accounts().signIn(TEST_ID_NUMBER, TEST_PASSWORD, "attacker"))).toBe("sign-in.too-many");
  });

  it("changing the password, or signing out everywhere, ends every other session", () => {
    const { lecturerId, session } = maya();
    expect(refusal(() => accounts().changePassword(lecturerId, "wrong", NEW, "net"))).toBe("password.wrong");
    const second = accounts().changePassword(lecturerId, NEW, "yet another password", "net");
    expect(accounts().whoIs(session)).toBeNull();
    const third = accounts().signOutEverywhere(lecturerId);
    expect(accounts().whoIs(second)).toBeNull();
    expect(accounts().whoIs(third)).toMatchObject({ lecturerId });
  });
});

describe("Managing Lecturers", () => {
  it("refuses a Lecturer ID that's taken, and adds nothing", () => {
    maya();
    expect(refusal(() => accounts().addLecturer("Someone", "2002"))).toBe("lecturer.id-number-taken");
    expect(refusal(() => accounts().addLecturer(" ", "3003"))).toBe("lecturer.name-required");
    expect(accounts().list()).toHaveLength(2);
  });

  it("pausing signs them out and keeps their Courses; resuming needs a new sign-in", () => {
    const { lecturerId, session } = maya();
    t.modules.course.createCourse(lecturerId, "Biology");
    accounts().pause(lecturerId);
    expect(accounts().whoIs(session)).toBeNull();
    expect(refusal(() => accounts().signIn("2002", NEW, "net"))).toBe("sign-in.paused");
    expect(accounts().signIn("2002", "wrong", "net")).toBeNull();
    accounts().resume(lecturerId);
    expect(accounts().whoIs(session)).toBeNull();
    expect(accounts().signIn("2002", NEW, "net")).not.toBeNull();
    expect(t.modules.course.listCourses(lecturerId)).toHaveLength(1);
  });

  it("never pauses, deletes, re-links or steps in to the admin, or a stranger", () => {
    const admin = t.lecturer.id;
    for (const fn of [
      (id: number) => accounts().pause(id),
      (id: number) => accounts().deleteAccount(id),
      (id: number) => accounts().newLink(id),
      (id: number) => accounts().stepIn(admin, id),
    ]) {
      expect(refusal(() => fn(admin))).toBe("account.is-admin");
      expect(() => fn(999)).toThrow(NotFoundError);
    }
  });

  it("won't delete an account that still has Courses", () => {
    const { lecturerId, session } = maya();
    const course = t.modules.course.createCourse(lecturerId, "Biology");
    expect(refusal(() => accounts().deleteAccount(lecturerId))).toBe("lecturer.has-courses");
    expect(accounts().whoIs(session)).not.toBeNull();
    t.modules.course.deleteCourse(course.id);
    accounts().deleteAccount(lecturerId);
    expect(accounts().whoIs(session)).toBeNull();
    expect(accounts().list()).toHaveLength(1);
  });
});

describe("Stepping in", () => {
  it("lasts an hour or until the admin steps out, and only for that admin", () => {
    const { lecturerId } = maya();
    const visit = accounts().stepIn(t.lecturer.id, lecturerId);
    expect(accounts().visit(visit.id, t.lecturer.id)).toEqual(visit);
    expect(accounts().visit(visit.id, lecturerId)).toBeNull();
    later(VISIT_MS - 1);
    expect(accounts().visit(visit.id, t.lecturer.id)).not.toBeNull();
    later(1);
    expect(accounts().visit(visit.id, t.lecturer.id)).toBeNull();
    const second = accounts().stepIn(t.lecturer.id, lecturerId);
    accounts().stepOut(second.id, t.lecturer.id);
    expect(accounts().visit(second.id, t.lecturer.id)).toBeNull();
  });

  it("the Lecturer sees each visit, even one with no changes, newest first", () => {
    const { lecturerId } = maya();
    const first = accounts().stepIn(t.lecturer.id, lecturerId);
    accounts().recordChange(first.id, { course: "Biology", what: "Opened a Poll" });
    accounts().recordChange(first.id, { course: "Biology", what: "Closed a Poll" });
    later(1000);
    accounts().stepIn(t.lecturer.id, lecturerId);
    expect(accounts().visits(lecturerId).map((v) => v.changes.map((c) => c.what))).toEqual([[], ["Closed a Poll", "Opened a Poll"]]);
    expect(accounts().visits(t.lecturer.id)).toEqual([]);
  });
});

it("AI requests count for the Lecturer whose Course they're for, and towards the shared total", async () => {
  const { lecturerId } = maya();
  const theirs = t.modules.course.createCourse(lecturerId, "Biology").id;
  const mine = aCourse(t).id;
  t.fakes.llm.reply("draftCriteria", { criteria: ["A", "B", "C"] });
  for (const id of [theirs, theirs, mine]) await t.modules.homework.draftCriteria(id, { title: "A", instructions: "Do it." });
  expect([undefined, lecturerId, t.lecturer.id].map((id) => t.fakes.llm.usageToday(id))).toEqual([3, 2, 1]);
});
