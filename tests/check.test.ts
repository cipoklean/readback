import { describe, expect, test } from "vitest";
import { checkReadback } from "../convex/lib/check";
import {
  type FieldName,
  FREQUENCY_TEXT,
  type Frequency,
  type Locale,
  type RefillFields,
} from "../convex/lib/fields";
import { buildReadback, levelsAt } from "../convex/lib/wording";

const base: RefillFields = {
  drug: "hydroxyzine",
  strength: "25",
  unit: "mg",
  count: 30,
  frequency: "twice_daily",
  pickupDate: "2027-01-05",
  pickupTime: "19:15",
};
const failed = (fields: RefillFields, heard: string) =>
  checkReadback(fields, heard)
    .fields.filter((f) => !f.ok)
    .map((f) => f.field);
const say = (change: Partial<RefillFields>, locale: Locale = "en-GB", level: 0 | 1 | 2 = 1) =>
  buildReadback({ ...base, ...change }, locale, levelsAt(level));

describe("a clip that says exactly what is stored passes", () => {
  const frequencies = Object.keys(FREQUENCY_TEXT) as Frequency[];
  const strengths = [
    "1",
    "5",
    "10",
    "15",
    "50",
    "100",
    "112",
    "125",
    "250",
    "500",
    "1000",
    "0.5",
    "2.5",
    "0.125",
    "12.5",
    "37.5",
  ];
  const times = [
    "00:00",
    "00:30",
    "04:05",
    "09:00",
    "11:59",
    "12:00",
    "12:05",
    "13:00",
    "16:59",
    "17:00",
    "19:15",
    "23:45",
  ];

  for (const locale of ["en-GB", "en-US"] as const) {
    for (const level of [1, 2] as const) {
      test(`${locale}, wording level ${level}`, () => {
        for (const strength of strengths) {
          for (const unit of ["mg", "mcg", "g"] as const) {
            const fields = { ...base, strength, unit };
            expect([strength, unit, failed(fields, say(fields, locale, level))]).toEqual([
              strength,
              unit,
              [],
            ]);
          }
        }
        for (const frequency of frequencies)
          expect(failed({ ...base, frequency }, say({ frequency }, locale, level))).toEqual([]);
        for (const pickupTime of times) {
          expect([pickupTime, failed({ ...base, pickupTime }, say({ pickupTime }, locale, level))]).toEqual([
            pickupTime,
            [],
          ]);
        }
        for (let day = 1; day <= 365; day++) {
          const pickupDate = new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10);
          expect([pickupDate, failed({ ...base, pickupDate }, say({ pickupDate }, locale, level))]).toEqual([
            pickupDate,
            [],
          ]);
        }
        for (const count of [1, 2, 7, 10, 28, 30, 56, 84, 90, 100, 180]) {
          expect([count, failed({ ...base, count }, say({ count }, locale, level))]).toEqual([count, []]);
        }
      });
    }
  }
});

describe("changing one stored value fails that field and only that field", () => {
  const changes: [FieldName, Partial<RefillFields>][] = [
    ["drug", { drug: "hydralazine" }],
    ["drug", { drug: "mirtazapine" }],
    ["strength", { strength: "50" }],
    ["strength", { strength: "2.5" }],
    ["strength", { strength: "250" }],
    ["unit", { unit: "mcg" }],
    ["unit", { unit: "g" }],
    ["count", { count: 13 }],
    ["count", { count: 3 }],
    ["count", { count: 300 }],
    ["frequency", { frequency: "once_daily" }],
    ["frequency", { frequency: "three_times_daily" }],
    ["frequency", { frequency: "every_other_day" }],
    ["frequency", { frequency: "once_weekly" }],
    ["pickupDate", { pickupDate: "2027-05-01" }],
    ["pickupDate", { pickupDate: "2027-01-15" }],
    ["pickupDate", { pickupDate: "2028-01-05" }],
    ["pickupTime", { pickupTime: "07:15" }],
    ["pickupTime", { pickupTime: "19:50" }],
  ];
  test.each(changes)("%s %o", (field, change) => {
    for (const locale of ["en-GB", "en-US"] as const) {
      for (const level of [1, 2] as const) expect(failed(base, say(change, locale, level))).toEqual([field]);
    }
  });
});

describe("reasons a receipt can explain", () => {
  const reason = (heard: string, field: FieldName) =>
    checkReadback(base, heard).fields.find((f) => f.field === field)?.reason;
  const clip = (over: Partial<Record<"drug" | "dose" | "count" | "often" | "date" | "time", string>>) => {
    const p = {
      drug: "hydroxyzine",
      dose: "25 mg",
      count: "30 tablets",
      often: "twice a day",
      date: "January 5th, 2027",
      time: "7:15 PM",
      ...over,
    };
    return `Your refill is ${p.drug} ${p.dose}, ${p.count}, ${p.often}. Pickup is ${p.date} at ${p.time}.`;
  };

  test("the base clip passes", () => expect(checkReadback(base, clip({})).passed).toBe(true));
  test.each([
    ["pickupDate", { date: "May 1st, 2027" }, "day_and_month_swapped"],
    ["pickupDate", { date: "05/01/2027" }, "day_and_month_unclear"],
    ["pickupDate", { date: "January 5th" }, "year_not_heard"],
    ["pickupDate", { date: "January 5th, 2027, or January 6th, 2027," }, "conflicting_values"],
    ["pickupTime", { time: "7:15 AM" }, "am_and_pm_swapped"],
    ["pickupTime", { time: "7:15" }, "am_or_pm_not_heard"],
    ["pickupTime", { time: "7:15 AM in the evening" }, "conflicting_values"],
    ["drug", { drug: "hydralazine" }, "other_drug"],
    ["drug", { drug: "hydroxazene" }, "different_value"],
    ["drug", { drug: "your medicine" }, "not_heard"],
    ["unit", { dose: "25 ml" }, "different_value"],
    ["strength", { dose: "2-5 mg" }, "could_be_a_range"],
    ["strength", { dose: "2 to 5 mg" }, "different_value"],
    ["strength", { dose: "25 mg or 50 mg" }, "conflicting_values"],
    ["strength", { dose: "025 mg" }, "different_value"],
    ["strength", { dose: "25 milligrams. Digit by digit, that's 2.5" }, "conflicting_values"],
    ["count", { count: "tablets" }, "not_heard"],
  ] as const)("%s: %o -> %s", (field, over, why) => {
    expect(failed(base, clip(over))).toEqual([field]);
    expect(reason(clip(over), field)).toBe(why);
  });

  test.each([
    "your refill is hydroxyzine 25mg 30 tablets twice daily pickup is january 5 2027 at 7:15 pm",
    "Hydroxyzine, twenty-five milligrams, thirty tablets, two times a day. The fifth of January, twenty twenty-seven at seven fifteen p.m.",
    "The medicine is hydroxizine, spelled H Y D R O X Y Z I N E. The strength is 2 5 milligrams. Quantity 30 tablets, 2 times per day. 5 January 2027 at 7.15 PM.",
    "Hydroxyzine 25 milligrammes, 30 tabs, twice each day, 5th January 2027, quarter past seven in the evening",
    "Hydroxyzine. Two, five, milligrams. 30 tablets. Twice a day. The 5th of January, 2027 at 19:15.",
  ])("other ways to write the same clip pass: %s", (heard) => expect(failed(base, heard)).toEqual([]));

  test.each([
    ["12.5", "12.5 milligrams. Digit by digit, that's 1, 2.5."],
    ["12.5", "12.5 milligrams. Digit by digit, that's 1-2.5."],
    ["37.5", "37.5 mg. I'll say that again: 37.5 mg. Digit by digit: that's 3-7-point-5."],
    ["200", "200 milligrams; digit by digit, that's 2-0-0."],
    ["15", "15 mg. Digit by digit, that's 1, 5."],
  ])("real transcripts of the digits for %s mg pass: %s", (strength, dose) => {
    expect(failed({ ...base, strength }, clip({ dose }))).toEqual([]);
  });

  test("an empty or unrelated transcript fails every field", () => {
    expect(failed(base, "")).toHaveLength(7);
    expect(failed(base, "Thank you for calling.")).toHaveLength(7);
  });

  test("a dose instruction is not mistaken for the tablet count", () => {
    expect(failed(base, clip({ often: "take 1 tablet twice a day" }))).toEqual([]);
  });
});
