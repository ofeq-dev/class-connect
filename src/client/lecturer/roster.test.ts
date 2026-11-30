import { describe, expect, it } from "vitest";
import { filterRoster, rosterCount } from "./roster";

const ROSTER = [
  { id: 1, studentId: "1001", name: "Dana Levi", claimed: true },
  { id: 2, studentId: "1002", name: "עומר כהן", claimed: false },
  { id: 3, studentId: "2010", name: "Irina Petrova", claimed: false },
  { id: 4, studentId: "1004", name: "Élodie Durand", claimed: true },
];
const ids = (xs: { id: number }[]) => xs.map((x) => x.id);

describe("Filtering the Roster", () => {
  it("shows everyone with no text and All", () => {
    expect(ids(filterRoster(ROSTER, { text: "", claim: "all" }))).toEqual([1, 2, 3, 4]);
    expect(ids(filterRoster(ROSTER, { text: "   ", claim: "all" }))).toEqual([1, 2, 3, 4]);
  });

  it("matches part of a name, ignoring case", () => {
    expect(ids(filterRoster(ROSTER, { text: "PETR", claim: "all" }))).toEqual([3]);
    expect(ids(filterRoster(ROSTER, { text: "כהן", claim: "all" }))).toEqual([2]);
  });

  it("matches a name without its accents", () => {
    expect(ids(filterRoster(ROSTER, { text: "elodie", claim: "all" }))).toEqual([4]);
  });

  it("matches part of a student ID", () => {
    expect(ids(filterRoster(ROSTER, { text: "100", claim: "all" }))).toEqual([1, 2, 4]);
    expect(ids(filterRoster(ROSTER, { text: " 2010 ", claim: "all" }))).toEqual([3]);
  });

  it("keeps only claimed or only unclaimed Students", () => {
    expect(ids(filterRoster(ROSTER, { text: "", claim: "claimed" }))).toEqual([1, 4]);
    expect(ids(filterRoster(ROSTER, { text: "", claim: "unclaimed" }))).toEqual([2, 3]);
  });

  it("combines the text and the Claim filter", () => {
    expect(ids(filterRoster(ROSTER, { text: "100", claim: "unclaimed" }))).toEqual([2]);
  });
});

describe("The Roster count", () => {
  it("says how many Students and how many claimed", () => {
    expect(rosterCount(4, 4, 2)).toBe("4 Students · 2 claimed");
    expect(rosterCount(1, 1, 0)).toBe("1 Student · 0 claimed");
  });

  it("says how many are shown while filtering", () => {
    expect(rosterCount(1, 4, 2)).toBe("1 of 4 Students shown");
    expect(rosterCount(0, 4, 2)).toBe("0 of 4 Students shown");
  });
});
