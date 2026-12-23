export type Locale = "en-US" | "en-GB";
export type Unit = "mg" | "mcg" | "g";
export type Frequency =
  "once_daily" | "twice_daily" | "three_times_daily" | "four_times_daily" | "every_other_day" | "once_weekly";

export type RefillFields = {
  drug: string;
  strength: string;
  unit: Unit;
  count: number;
  frequency: Frequency;
  pickupDate: string;
  pickupTime: string;
};

export const FIELD_NAMES = [
  "drug",
  "strength",
  "unit",
  "count",
  "frequency",
  "pickupDate",
  "pickupTime",
] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

export type FieldResult = {
  field: FieldName | "phone";
  expected: string;
  heard: string | null;
  ok: boolean;
  reason?: string;
};

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const UNIT_NAMES: Record<Unit, [singular: string, plural: string]> = {
  mg: ["milligram", "milligrams"],
  mcg: ["microgram", "micrograms"],
  g: ["gram", "grams"],
};

export const FREQUENCY_TEXT: Record<Frequency, string> = {
  once_daily: "once a day",
  twice_daily: "twice a day",
  three_times_daily: "three times a day",
  four_times_daily: "four times a day",
  every_other_day: "every other day",
  once_weekly: "once a week",
};

export function canonicalDecimal(value: string): string {
  const match = value.trim().match(/^(\d*)(?:\.(\d*))?$/);
  if (!match || !(match[1] || match[2])) throw new Error(`Not a decimal: "${value}"`);
  const whole = (match[1] || "0").replace(/^0+(?=\d)/, "");
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function parseDate(iso: string) {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error(`Not an ISO date: "${iso}"`);
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new Error(`Not a real date: "${iso}"`);
  }
  return { year, month, day };
}

export function parseTime(time: string) {
  const match = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) throw new Error(`Not a 24-hour time: "${time}"`);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function ordinal(day: number): string {
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
}

export function formatDate(iso: string, locale: Locale): string {
  const { year, month, day } = parseDate(iso);
  return locale === "en-GB"
    ? `the ${ordinal(day)} of ${MONTHS[month - 1]} ${year}`
    : `${MONTHS[month - 1]} ${ordinal(day)}, ${year}`;
}

export function formatClock(time: string): string {
  const { hour, minute } = parseTime(time);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function assertValidFields(fields: RefillFields): void {
  if (!/^[A-Za-z][A-Za-z -]*[A-Za-z]$/.test(fields.drug)) {
    throw new Error(`Drug name must be letters only: "${fields.drug}"`);
  }
  if (canonicalDecimal(fields.strength) !== fields.strength || Number(fields.strength) <= 0) {
    throw new Error(`Strength must be a plain positive decimal: "${fields.strength}"`);
  }
  if (!Number.isInteger(fields.count) || fields.count < 1 || fields.count > 999) {
    throw new Error(`Count must be a whole number from 1 to 999: ${fields.count}`);
  }
  parseDate(fields.pickupDate);
  parseTime(fields.pickupTime);
}

export function sameFields(a: RefillFields, b: RefillFields): boolean {
  return FIELD_NAMES.every((name) => a[name] === b[name]);
}
