import { KNOWN_DRUGS } from "./drugs";
import {
  canonicalDecimal,
  type FieldName,
  type FieldResult,
  formatClock,
  FREQUENCY_TEXT,
  MONTHS,
  parseDate,
  type RefillFields,
  type Unit,
} from "./fields";
import { normalize } from "./numbers";

export type Expected = RefillFields & { phone?: string };
export type CheckResult = { passed: boolean; fields: FieldResult[] };
export type HeardUnit = Unit | "ml" | "units";
type Verdict = { heard: string | null; ok: boolean; reason?: string };

const UNIT_WORDS: Record<HeardUnit, string> = {
  mg: "mg|milli[- ]?gram(?:me)?s?",
  mcg: "mcg|ug|micro[- ]?gram(?:me)?s?",
  g: "g|gram(?:me)?s?",
  ml: "ml|milli[- ]?lit(?:er|re)s?",
  units: "units?",
};
export const UNIT_PATTERN = Object.values(UNIT_WORDS).join("|");
export const FORM_PATTERN = "tablets?|tabs?|capsules?|caps?|caplets?|pills?";
const NUMBER = "(?<![\\d.,:/-])(\\d+(?:\\.\\d+)?)(?!\\.?\\d)";

export function unitOf(word: string): HeardUnit {
  const units = Object.keys(UNIT_WORDS) as HeardUnit[];
  return units.find((unit) => new RegExp(`^(?:${UNIT_WORDS[unit]})$`).test(word))!;
}

export const heardDecimal = (value: string) => (/^0\d/.test(value) ? value : canonicalDecimal(value));

const unique = <T>(values: T[]) => [...new Set(values)];

function judge(heard: string[], expected: string, missing = "not_heard"): Verdict {
  const values = unique(heard);
  if (values.length === 0) return { heard: null, ok: false, reason: missing };
  if (values.length > 1) return { heard: values.join(" / "), ok: false, reason: "conflicting_values" };
  return values[0] === expected
    ? { heard: values[0], ok: true }
    : { heard: values[0], ok: false, reason: "different_value" };
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

function checkDrug(expected: string, transcript: string): Verdict {
  const name = expected.toLowerCase();
  const letters = name.replace(/[^a-z]/g, "");
  const text = transcript.normalize("NFKC").toLowerCase();
  const spellings = [...text.matchAll(/(?<![a-z0-9'])[a-z](?:[-\s.,]+[a-z](?![a-z0-9']))+/g)]
    .map((m) => m[0].replace(/[^a-z]/g, ""))
    .filter((s) => s.length >= 3);
  const words = text.match(/[a-z]+/g) ?? [];
  const said = ` ${words.join(" ")} `.includes(` ${name.replace(/[^a-z]+/g, " ")} `);
  const parts = new Set(name.split(/[^a-z]+/));
  const others = unique(words.filter((w) => KNOWN_DRUGS.includes(w) && !parts.has(w)));
  const nearest = words
    .filter((w) => w.length >= 4)
    .map((w) => ({ w, distance: editDistance(w, letters) }))
    .sort((a, b) => a.distance - b.distance)[0];
  const close = nearest && nearest.distance <= Math.max(2, letters.length * 0.4) ? nearest : undefined;

  if (others.length > 0) return { heard: others.join(" / "), ok: false, reason: "other_drug" };
  const wrongSpelling = spellings.find((s) => s !== letters);
  if (wrongSpelling) {
    return {
      heard: wrongSpelling.toUpperCase().split("").join("-"),
      ok: false,
      reason: "spelled_differently",
    };
  }
  if (said) return { heard: name, ok: true };
  if (spellings.length > 0) {
    return !close || close.distance <= 2
      ? { heard: letters.toUpperCase().split("").join("-"), ok: true }
      : { heard: close.w, ok: false, reason: "different_value" };
  }
  return close
    ? { heard: close.w, ok: false, reason: "different_value" }
    : { heard: null, ok: false, reason: "not_heard" };
}

function checkStrengthAndUnit(expected: Expected, text: string): { strength: Verdict; unit: Verdict } {
  const values: string[] = [];
  const units: HeardUnit[] = [];
  let ambiguous: string | null = null;

  const rest = text.replace(
    new RegExp(`${NUMBER} ?(to|or|-) ?(\\d+(?:\\.\\d+)?) ?(${UNIT_PATTERN})\\b`, "g"),
    (_, low: string, joiner: string, high: string, unit: string) => {
      if (joiner === "-") ambiguous = `${low}-${high}`;
      else values.push(`${low} ${joiner} ${high}`);
      units.push(unitOf(unit));
      return " ";
    },
  );
  for (const m of rest.matchAll(new RegExp(`${NUMBER},? ?(${UNIT_PATTERN})\\b`, "g"))) {
    values.push(heardDecimal(m[1]));
    units.push(unitOf(m[2]));
  }
  for (const m of rest.matchAll(
    new RegExp(`\\bstrength(?: is)?:? ${NUMBER}(?!,? ?(?:${UNIT_PATTERN})\\b)`, "g"),
  )) {
    values.push(heardDecimal(m[1]));
  }
  for (const m of rest.matchAll(/\bdigit by digit\W+(?:that's |that is )?(\d[\d.,-]*(?: to \d+)*)/g)) {
    const digits = m[1].replace(/[.,-]+$/, "");
    values.push(/ to /.test(digits) ? digits : heardDecimal(digits.replace(/[,-]/g, "")));
  }

  const strength = judge(values, expected.strength);
  if (values.length === 0 && ambiguous) {
    strength.heard = ambiguous;
    strength.reason = "could_be_a_range";
  }
  return { strength, unit: judge(units, expected.unit) };
}

function checkCount(expected: number, text: string): Verdict {
  const values = [
    ...text.matchAll(new RegExp(`(\\btakes? (?:just |only )?)?${NUMBER} (?:${FORM_PATTERN})\\b`, "g")),
  ]
    .filter((m) => !m[1])
    .map((m) => heardDecimal(m[2]));
  for (const m of text.matchAll(new RegExp(`\\bquantity(?: is)?:? ${NUMBER}`, "g"))) {
    values.push(heardDecimal(m[1]));
  }
  return judge(values, String(expected));
}

const TIMES_A_DAY: Record<string, string> = {
  once: "once a day",
  "1": "once a day",
  twice: "twice a day",
  "2": "twice a day",
  "3": "three times a day",
  "4": "four times a day",
};

export function frequenciesIn(text: string): { heard: string[]; rest: string } {
  const heard: string[] = [];
  let rest = text;
  const take = (pattern: RegExp, name: (m: string[]) => string) => {
    rest = rest.replace(pattern, (...m) => {
      heard.push(name(m as string[]));
      return " ";
    });
  };
  take(/\b(?:every (?:other|2th) day|every 2 days|(?:on )?alternate days)\b/g, () => "every other day");
  take(/\bevery (\d+) (hours?|days?|weeks?)\b/g, (m) => `every ${m[1]} ${m[2]}`);
  take(/\b(once|twice|(\d+) times?),? (?:(?:a|per|each|every) week|weekly)\b/g, (m) =>
    m[1] === "once" || m[2] === "1" ? "once a week" : `${m[1]} a week`,
  );
  take(/\b(?:every week|each week|weekly)\b/g, () => "once a week");
  take(
    /\b(once|twice|(\d+) times?),? (?:(?:a|per|each|every) day|daily)\b/g,
    (m) => TIMES_A_DAY[m[2] ?? m[1]] ?? `${m[1]} a day`,
  );
  take(/\b(?:every day|each day|daily)\b/g, () => "once a day");
  return { heard, rest };
}

function checkDate(expected: string, text: string): Verdict {
  const want = parseDate(expected);
  const months = MONTHS.map((m) => m.toLowerCase());
  const month = `(${months.join("|")})`;
  const day = "(?<![\\d.:/-])(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)";
  const year = "(?:,? (?:in )?(\\d{4})\\b)?";
  const heard: { day: number; month: number; year?: number }[] = [];
  let ambiguous: string | null = null;

  let rest = text.replace(new RegExp(`${day}(?: day)?(?: of)? ${month}\\b${year}`, "g"), (_, d, m, y) => {
    heard.push({ day: Number(d), month: months.indexOf(m) + 1, year: y ? Number(y) : undefined });
    return " ";
  });
  rest = rest.replace(new RegExp(`\\b${month} (?:the )?${day}${year}`, "g"), (_, m, d, y) => {
    heard.push({ day: Number(d), month: months.indexOf(m) + 1, year: y ? Number(y) : undefined });
    return " ";
  });
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => {
    heard.push({ day: Number(d), month: Number(m), year: Number(y) });
    return " ";
  });
  for (const m of rest.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    const [a, b, y] = m.slice(1).map(Number);
    if (a > 12 || a === b) heard.push({ day: a, month: b, year: y });
    else if (b > 12) heard.push({ day: b, month: a, year: y });
    else ambiguous = m[0];
  }

  const show = (h: { day: number; month: number; year?: number }) =>
    `${h.day} ${MONTHS[h.month - 1] ?? `month ${h.month}`}${h.year ? ` ${h.year}` : ""}`;
  const mentions = heard.filter(
    (h) => h.year || !heard.some((other) => other.year && other.day === h.day && other.month === h.month),
  );
  const shown = unique(mentions.map(show));
  if (ambiguous) return { heard: ambiguous, ok: false, reason: "day_and_month_unclear" };
  if (shown.length !== 1) {
    return shown.length === 0
      ? { heard: null, ok: false, reason: "not_heard" }
      : { heard: shown.join(" / "), ok: false, reason: "conflicting_values" };
  }
  const [got] = mentions;
  if (got.day === want.day && got.month === want.month) {
    if (got.year === want.year) return { heard: shown[0], ok: true };
    return { heard: shown[0], ok: false, reason: got.year ? "different_value" : "year_not_heard" };
  }
  const swapped = got.day === want.month && got.month === want.day;
  return { heard: shown[0], ok: false, reason: swapped ? "day_and_month_swapped" : "different_value" };
}

function checkTime(expected: string, text: string): Verdict {
  const period = "am|pm|in the morning|in the afternoon|in the evening|at night|noon|midday|midnight";
  const t = text
    .replace(/\b(?:a )?quarter past (\d{1,2})\b/g, "$1:15")
    .replace(/\bhalf past (\d{1,2})\b/g, "$1:30")
    .replace(/\b(?:a )?quarter to (\d{1,2})\b/g, (_, h) => `${((Number(h) + 10) % 12) + 1}:45`)
    .replace(new RegExp(`(?<![\\d.:/-])(\\d{1,2})\\.?(\\d{2})(?= ?(?:${period})\\b)`, "g"), "$1:$2")
    .replace(/(?<!\d )(?<!\d)\b(?:noon|midday)\b/g, "12:00 pm")
    .replace(/(?<!\d )(?<!\d)\bmidnight\b/g, "12:00 am");
  const heard: string[] = [];
  let unclear: { heard: string; reason: string } | null = null;

  const pattern = new RegExp(
    `(?<![\\d.:/-])(\\d{1,2})(?::(\\d{2}))?(?! ?(?:\\d|times|tablets))(?: ?o'?clock)?(?:,? ?(${period}))?(?:,? ?(${period}))?(?![\\w:])`,
    "g",
  );
  for (const m of t.matchAll(pattern)) {
    if (m[2] === undefined && !m[3]) continue;
    const hour = Number(m[1]);
    const minute = Number(m[2] ?? 0);
    if (hour > 23 || minute > 59) continue;
    const halves = unique(
      [m[3], m[4]].filter(Boolean).map((p) => {
        if (/am|morning/.test(p)) return "am";
        if (/midnight/.test(p)) return "am";
        if (/night/.test(p)) return hour === 12 || hour < 5 ? "am" : "pm";
        return "pm";
      }),
    );
    const said = m[0].trim();
    if (halves.length > 1) unclear = { heard: said, reason: "conflicting_values" };
    else if (halves.length === 0 && hour >= 1 && hour <= 12)
      unclear = { heard: said, reason: "am_or_pm_not_heard" };
    else {
      const hour24 = halves.length === 0 || hour > 12 ? hour : (hour % 12) + (halves[0] === "pm" ? 12 : 0);
      heard.push(formatClock(`${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`));
    }
  }
  if (unclear) return { heard: unclear.heard, ok: false, reason: unclear.reason };
  const want = formatClock(expected);
  const verdict = judge(heard, want);
  if (verdict.reason === "different_value" && verdict.heard?.split(" ")[0] === want.split(" ")[0]) {
    verdict.reason = "am_and_pm_swapped";
  }
  return verdict;
}

const PHONE = /\+?\(?\d(?:[\s().,-]*\d){6,}/g;

function nationalDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^(?:00)?44\d{10}$/.test(digits)) return `0${digits.slice(-10)}`;
  if (/^1\d{10}$/.test(digits)) return digits.slice(1);
  return digits;
}

function checkPhone(expected: string, text: string): { verdict: Verdict; rest: string } {
  const heard: string[] = [];
  const rest = text.replace(PHONE, (match) => {
    heard.push(nationalDigits(match));
    return " ";
  });
  return { verdict: judge(heard, nationalDigits(expected)), rest };
}

export function checkReadback(expected: Expected, transcript: string): CheckResult {
  let text = normalize(transcript);
  let phone: Verdict | undefined;
  if (expected.phone) ({ verdict: phone, rest: text } = checkPhone(expected.phone, text));

  const { strength, unit } = checkStrengthAndUnit(expected, text);
  const verdicts: Record<FieldName, Verdict> = {
    drug: checkDrug(expected.drug, transcript),
    strength,
    unit,
    count: checkCount(expected.count, text),
    frequency: judge(frequenciesIn(text).heard, FREQUENCY_TEXT[expected.frequency]),
    pickupDate: checkDate(expected.pickupDate, text),
    pickupTime: checkTime(expected.pickupTime, text),
  };
  const { day, month, year } = parseDate(expected.pickupDate);
  const shown: Record<FieldName, string> = {
    drug: expected.drug.toLowerCase(),
    strength: expected.strength,
    unit: expected.unit,
    count: String(expected.count),
    frequency: FREQUENCY_TEXT[expected.frequency],
    pickupDate: `${day} ${MONTHS[month - 1]} ${year}`,
    pickupTime: formatClock(expected.pickupTime),
  };
  const fields: FieldResult[] = (Object.keys(verdicts) as FieldName[]).map((field) => ({
    field,
    expected: shown[field],
    ...verdicts[field],
  }));
  if (expected.phone && phone)
    fields.push({ field: "phone", expected: nationalDigits(expected.phone), ...phone });
  return { passed: fields.every((f) => f.ok), fields };
}
