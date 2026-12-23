import { describe, expect, test } from "vitest";
import { checkStrengthReply, combineReplies } from "../convex/lib/reply";

const fifteen = { strength: "15", unit: "mg" } as const;
const of = (stored: Parameters<typeof checkStrengthReply>[0], reply: string) =>
  checkStrengthReply(stored, reply).outcome;

describe("replies that match 15 mg", () => {
  test.each([
    "15",
    "Fifteen.",
    "15?",
    "One five.",
    "1 5",
    "1, 5",
    "Fifteen, one five.",
    "Yes, 15 milligrams.",
    "Yep. Fifteen.",
    "Um, it says 15 mg tablets.",
    "The right one says fifteen.",
    "Fifteen milligrams, once a day.",
    "15 milligrams, 28 tablets.",
    "Mirtazapine 15 milligrams, take one at night, 28 tablets, 3rd of January 2027.",
    "0.015 grams",
    "One second. It's fifteen.",
  ])("%s", (reply) => expect(of(fifteen, reply)).toBe("match"));
});

describe("replies that are a different strength", () => {
  test.each(["50", "Yes, fifty.", "Five zero milligrams.", "15 micrograms", "1.5", "One fifty.", "Thirty."])(
    "%s",
    (reply) => expect(of(fifteen, reply)).toBe("mismatch"),
  );
});

describe("replies that never count as a match", () => {
  test.each([
    "Yes.",
    "Yeah.",
    "Yep, that's right.",
    "Correct.",
    "Okay.",
    "No.",
    "Hello?",
    "What?",
    "Fifteen or fifty.",
    "Fifteen, no wait, fifty.",
    "Not fifteen.",
    "No, it isn't fifteen.",
    "I think it's fifteen.",
    "Fifteen, I believe.",
    "It used to be fifteen.",
    "Is it fifteen?",
    "Maybe 15?",
    "I don't know, fifteen?",
    "Fifteen, hold on.",
    "1 to 5",
    "Once a day.",
    "The first one.",
    "28 tablets.",
    "Fifteen milligrams, or fifteen micrograms.",
    "I'll be there in fifteen minutes.",
    "It cost $15.",
    "15 pounds.",
    "At 3:15 PM.",
    "I've had it 15 years.",
    "15 tablets.",
    "January 15th.",
    "15 percent.",
  ])("%s", (reply) => expect(of(fifteen, reply)).toBe("unclear"));
});

test("equal doses in another unit match, but the number alone in the wrong unit does not", () => {
  expect(of({ strength: "0.5", unit: "mg" }, "500 micrograms")).toBe("match");
  expect(of({ strength: "1000", unit: "mg" }, "One gram.")).toBe("match");
  expect(of({ strength: "112", unit: "mcg" }, "0.112 milligrams")).toBe("match");
  expect(checkStrengthReply({ strength: "112", unit: "mcg" }, "112 milligrams")).toMatchObject({
    outcome: "mismatch",
    reason: "different_unit",
  });
  expect(of({ strength: "10", unit: "mg" }, "10 millilitres")).toBe("mismatch");
  expect(of({ strength: "10", unit: "mg" }, "10 units")).toBe("mismatch");
});

test("numbers said in chunks", () => {
  const stored = { strength: "112", unit: "mcg" } as const;
  for (const reply of ["one twelve", "One one two.", "1:12", "a hundred and twelve", "one hundred twelve"]) {
    expect([reply, of(stored, reply)]).toEqual([reply, "match"]);
  }
  expect(of({ strength: "250", unit: "mg" }, "two fifty")).toBe("match");
  expect(of({ strength: "250", unit: "mg" }, "two 50 milligram tablets")).toBe("unclear");
  expect(of({ strength: "2.5", unit: "mg" }, "two point five")).toBe("match");
  expect(of({ strength: "2.5", unit: "mg" }, "twenty-five")).toBe("mismatch");
  expect(of({ strength: "25", unit: "mg" }, "zero two five")).toBe("mismatch");
  expect(of({ strength: "25", unit: "mg" }, "zero two five milligrams")).toBe("mismatch");
});

test("two transcripts of one reply: the live one can only block", () => {
  const verdict = (reply: string) => checkStrengthReply(fifteen, reply);
  expect(combineReplies(verdict("15"), verdict("15")).outcome).toBe("match");
  expect(combineReplies(verdict("15"), verdict("")).outcome).toBe("match");
  expect(combineReplies(verdict("15"), verdict("50"))).toMatchObject({
    outcome: "unclear",
    reason: "transcripts_disagree",
  });
  expect(combineReplies(verdict("50"), verdict("15")).outcome).toBe("mismatch");
  expect(combineReplies(verdict("Yes."), verdict("15")).outcome).toBe("unclear");
});
