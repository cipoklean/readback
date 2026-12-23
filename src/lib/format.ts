import { FREQUENCY_TEXT, MONTHS, formatClock, parseDate } from "../../convex/lib/fields";
import type { Locale, RefillFields } from "./types";

export function formatLongDate(iso: string, locale: Locale) {
  const { year, month, day } = parseDate(iso);
  return locale === "en-GB"
    ? `${day} ${MONTHS[month - 1]} ${year}`
    : `${MONTHS[month - 1]} ${day}, ${year}`;
}

export function formatRawField(field: keyof RefillFields, fields: RefillFields, locale: Locale) {
  if (field === "strength") return `${fields.strength} ${fields.unit}`;
  if (field === "frequency") return FREQUENCY_TEXT[fields.frequency] ?? fields.frequency.replaceAll("_", " ");
  if (field === "pickupDate") return formatLongDate(fields.pickupDate, locale);
  if (field === "pickupTime") return formatClock(fields.pickupTime);
  return String(fields[field]);
}

export function formatPickup(fields: RefillFields, locale: Locale) {
  return `${formatLongDate(fields.pickupDate, locale)} at ${formatClock(fields.pickupTime)}`;
}
