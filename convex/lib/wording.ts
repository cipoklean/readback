import {
  canonicalDecimal,
  FIELD_NAMES,
  type FieldName,
  type FieldResult,
  formatClock,
  formatDate,
  FREQUENCY_TEXT,
  type Locale,
  MONTHS,
  ordinal,
  parseDate,
  parseTime,
  type RefillFields,
  UNIT_NAMES,
} from "./fields";

export type Level = 0 | 1 | 2;
export type Levels = Record<FieldName, Level>;
export type Opening = "agent_draft" | "readback_rules";
export type FieldStatus = "verified" | "fixed" | "flagged";

export const MAX_RETRIES = 2;

export const LINES = {
  question: "What strength is on your bottle?",
  ask_again:
    "Sorry, I need to be sure. What strength is on your bottle? Please read me the number on the label.",
  handoff: "I haven't placed this refill. I'm passing you to a member of the pharmacy team.",
  placed: "Thank you, that matches. Your refill is placed.",
};

const DIGIT_WORDS = "zero one two three four five six seven eight nine".split(" ");

export const levelsAt = (level: Level) =>
  Object.fromEntries(FIELD_NAMES.map((name) => [name, level])) as Levels;

export const openingLevels = (opening: Opening) => levelsAt(opening === "agent_draft" ? 0 : 1);

export function nextLevels(previous: Levels, results: FieldResult[]): Levels {
  const failed = new Set(results.filter((r) => !r.ok).map((r) => r.field));
  return Object.fromEntries(
    FIELD_NAMES.map((name) => [name, Math.min(2, Math.max(1, previous[name] + (failed.has(name) ? 1 : 0)))]),
  ) as Levels;
}

export function digitsAloud(decimal: string): string {
  return [...canonicalDecimal(decimal)]
    .map((ch) => (ch === "." ? "point" : DIGIT_WORDS[Number(ch)]))
    .join(" ");
}

function slashDate(iso: string, locale: Locale): string {
  const [year, month, day] = iso.split("-");
  return locale === "en-GB" ? `${day}/${month}/${year}` : `${month}/${day}/${year}`;
}

function clockAloud(time: string): string {
  const { hour, minute } = parseTime(time);
  const part = hour < 12 ? "in the morning" : hour < 17 ? "in the afternoon" : "in the evening";
  if (minute === 0 && hour % 12 === 0) return hour === 0 ? "12 midnight" : "12 noon";
  return `${minute === 0 ? hour % 12 : formatClock(time).split(" ")[0]} ${part}`;
}

export function buildReadback(fields: RefillFields, locale: Locale, levels: Levels): string {
  const { drug, strength, unit, count, frequency, pickupDate, pickupTime } = fields;
  const tablets = `${count} ${count === 1 ? "tablet" : "tablets"}`;
  if (Object.values(levels).every((level) => level === 0)) {
    return (
      `Your refill is ${drug} ${strength} ${unit}, ${tablets}, ${FREQUENCY_TEXT[frequency]}. ` +
      `Pickup is ${slashDate(pickupDate, locale)} at ${formatClock(pickupTime)}.`
    );
  }

  const spelled = drug
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase()
    .split("")
    .join("-");
  const dose = `${strength} ${UNIT_NAMES[unit][strength === "1" ? 0 : 1]}`;
  const digits = digitsAloud(strength);
  const digitByDigit = digits.includes(" ")
    ? ` Digit by digit, that's ${digits.includes("point") ? digits : digits.replace(/ /g, ", ")}.`
    : "";
  const { day, month, year } = parseDate(pickupDate);
  const date =
    levels.pickupDate < 2
      ? formatDate(pickupDate, locale)
      : `day ${day} of ${MONTHS[month - 1]}, that's ${
          locale === "en-GB"
            ? `the ${ordinal(day)} of ${MONTHS[month - 1]}`
            : `${MONTHS[month - 1]} ${ordinal(day)}`
        }, ${year}`;

  return [
    "Let me read back your refill.",
    levels.drug < 2
      ? `The medicine is ${drug}, spelled ${spelled}.`
      : `The medicine is ${drug}. I'll spell that. ${spelled}.`,
    levels.strength < 2 && levels.unit < 2
      ? `The strength is ${dose}.${digitByDigit}`
      : `The strength is ${dose}. I'll say that again. ${dose}.${digitByDigit}`,
    levels.count < 2 ? `The quantity is ${tablets}.` : `You will get ${tablets}. The quantity is ${count}.`,
    `Take it ${FREQUENCY_TEXT[frequency]}.`,
    `Pickup is on ${date}, at ${clockAloud(pickupTime)}.`,
  ].join(" ");
}

export function fieldStatuses(attempts: FieldResult[][]): Partial<Record<FieldResult["field"], FieldStatus>> {
  const last = attempts.at(-1) ?? [];
  return Object.fromEntries(
    last.map(({ field, ok }) => {
      const everFailed = attempts.some((attempt) => attempt.some((r) => r.field === field && !r.ok));
      return [field, !ok ? "flagged" : everFailed ? "fixed" : "verified"];
    }),
  );
}
