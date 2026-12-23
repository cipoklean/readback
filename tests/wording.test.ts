import { expect, test } from "vitest";
import { checkReadback } from "../convex/lib/check";
import { formatDate, type RefillFields } from "../convex/lib/fields";
import {
  buildReadback,
  digitsAloud,
  fieldStatuses,
  levelsAt,
  nextLevels,
  openingLevels,
} from "../convex/lib/wording";

const fields: RefillFields = {
  drug: "hydroxyzine",
  strength: "25",
  unit: "mg",
  count: 30,
  frequency: "twice_daily",
  pickupDate: "2027-01-05",
  pickupTime: "19:15",
};

test("dates are written out in the caller's order", () => {
  expect(formatDate("2027-01-05", "en-GB")).toBe("the 5th of January 2027");
  expect(formatDate("2027-01-05", "en-US")).toBe("January 5th, 2027");
  expect(
    ["01", "02", "03", "11", "12", "13", "21", "22", "23", "31"].map((d) =>
      formatDate(`2027-01-${d}`, "en-US"),
    ),
  ).toEqual(
    ["1st", "2nd", "3rd", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"].map(
      (d) => `January ${d}, 2027`,
    ),
  );
});

test("strengths are read digit by digit", () => {
  expect(digitsAloud("15")).toBe("one five");
  expect(digitsAloud("112")).toBe("one one two");
  expect(digitsAloud("2.5")).toBe("two point five");
  expect(digitsAloud(".5")).toBe("zero point five");
  expect(digitsAloud("5.0")).toBe("five");
});

test("the agent's draft uses the locale's slash date", () => {
  expect(buildReadback(fields, "en-GB", openingLevels("agent_draft"))).toBe(
    "Your refill is hydroxyzine 25 mg, 30 tablets, twice a day. Pickup is 05/01/2027 at 7:15 PM.",
  );
  expect(buildReadback(fields, "en-US", openingLevels("agent_draft"))).toContain("Pickup is 01/05/2027");
});

test("the rules spell the drug, read digits and write the date out", () => {
  expect(buildReadback(fields, "en-GB", openingLevels("readback_rules"))).toBe(
    "Let me read back your refill. The medicine is hydroxyzine, spelled H-Y-D-R-O-X-Y-Z-I-N-E. " +
      "The strength is 25 milligrams. Digit by digit, that's two, five. " +
      "The quantity is 30 tablets. Take it twice a day. " +
      "Pickup is on the 5th of January 2027, at 7:15 in the evening.",
  );
});

test("a failed draft moves every field to the rules, and a second failure escalates only that field", () => {
  const heardDraft =
    "Your refill is hydroxyzine 25 mg, 30 tablets, twice a day. Pickup is May 1st, 2027 at 7:15 PM.";
  const first = nextLevels(levelsAt(0), checkReadback(fields, heardDraft).fields);
  expect(first).toEqual(levelsAt(1));
  const second = nextLevels(first, checkReadback(fields, heardDraft).fields);
  expect(second).toEqual({ ...levelsAt(1), pickupDate: 2 });
  expect(nextLevels(second, checkReadback(fields, heardDraft).fields).pickupDate).toBe(2);
});

test("dashboard status: verified, fixed or flagged", () => {
  const bad = checkReadback(
    fields,
    "Your refill is hydroxyzine 25 mg, 30 tablets, twice a day. Pickup is May 1st, 2027 at 7:15 PM.",
  ).fields;
  const good = checkReadback(fields, buildReadback(fields, "en-GB", levelsAt(1))).fields;
  expect(fieldStatuses([bad, good])).toMatchObject({ drug: "verified", pickupDate: "fixed" });
  expect(fieldStatuses([bad])).toMatchObject({ drug: "verified", pickupDate: "flagged" });
});
