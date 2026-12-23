import { expect, test } from "vitest";
import { checkReadback } from "../convex/lib/check";
import {
  FIELD_NAMES,
  type Frequency,
  FREQUENCY_TEXT,
  type Locale,
  type RefillFields,
  type Unit,
} from "../convex/lib/fields";
import { checkStrengthReply } from "../convex/lib/reply";
import { buildReadback, digitsAloud, levelsAt } from "../convex/lib/wording";

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = seeded(20261223);
const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];

const strengths = [
  "1",
  "2",
  "5",
  "10",
  "12.5",
  "13",
  "15",
  "20",
  "25",
  "2.5",
  "0.25",
  "0.5",
  "50",
  "30",
  "100",
  "112",
  "150",
  "200",
  "500",
];
const pools: { [K in keyof RefillFields]: readonly RefillFields[K][] } = {
  drug: [
    "hydroxyzine",
    "hydralazine",
    "prednisone",
    "prednisolone",
    "Celebrex",
    "Celexa",
    "clonidine",
    "clonazepam",
    "metformin",
  ],
  strength: strengths,
  unit: ["mg", "mcg", "g"] as Unit[],
  count: [1, 10, 13, 14, 15, 25, 28, 30, 50, 60, 90, 100],
  frequency: Object.keys(FREQUENCY_TEXT) as Frequency[],
  pickupDate: [
    "2027-01-05",
    "2027-05-01",
    "2027-01-15",
    "2027-03-12",
    "2027-12-03",
    "2027-02-02",
    "2028-01-05",
    "2027-10-11",
    "2027-11-10",
  ],
  pickupTime: ["07:15", "19:15", "00:30", "12:30", "09:00", "21:00", "12:00", "00:00", "16:50", "04:15"],
};
const randomRefill = () =>
  Object.fromEntries(
    FIELD_NAMES.map((name) => [name, pick(pools[name] as readonly unknown[])]),
  ) as RefillFields;

test("5,000 random clips: a field passes only when the clip said the stored value", () => {
  for (let i = 0; i < 5_000; i++) {
    const stored = randomRefill();
    const spoken = { ...stored };
    for (const name of FIELD_NAMES) {
      if (random() < 0.25) Object.assign(spoken, { [name]: pick(pools[name] as readonly unknown[]) });
    }
    const clip = buildReadback(spoken, pick<Locale>(["en-GB", "en-US"]), levelsAt(pick([1, 2] as const)));
    const wrong = checkReadback(stored, clip)
      .fields.filter((f) => !f.ok)
      .map((f) => f.field);
    expect({ stored, clip, wrong }).toEqual({
      stored,
      clip,
      wrong: FIELD_NAMES.filter((n) => stored[n] !== spoken[n]),
    });
  }
});

test("every strength against every reply: a match only when the caller said the stored strength", () => {
  const phrasings: ((s: string) => string)[] = [
    (s) => s,
    (s) => `Yes, ${s}.`,
    (s) => `It says ${s} milligrams.`,
    (s) => `${digitsAloud(s)}.`,
    (s) => `Um, ${digitsAloud(s)} milligrams, twice a day.`,
    (s) => `${s} mg, and there are 28 tablets.`,
  ];
  for (const stored of strengths) {
    for (const said of strengths) {
      for (const phrase of phrasings) {
        const reply = phrase(said);
        const { outcome } = checkStrengthReply({ strength: stored, unit: "mg" }, reply);
        expect([stored, reply, outcome]).toEqual([stored, reply, stored === said ? "match" : "mismatch"]);
      }
    }
  }
});
