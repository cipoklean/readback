import { FORM_PATTERN, frequenciesIn, heardDecimal, type HeardUnit, UNIT_PATTERN, unitOf } from "./check";
import { canonicalDecimal, MONTHS, type RefillFields } from "./fields";
import { normalize } from "./numbers";

export type ReplyVerdict = {
  outcome: "match" | "mismatch" | "unclear";
  heard: string | null;
  reason?: string;
};

const MICROGRAMS: Partial<Record<HeardUnit, number>> = { mcg: 1, mg: 1_000, g: 1_000_000 };

const NOT_A_STRENGTH =
  "%|percent|am|pm|o'?clock|seconds?|secs?|minutes?|mins?|hours?|days?|weeks?|months?|years?|times?|refills?|repeats?|dollars?|cents?|pounds?|pence|euros?|people|left|more";

function amount(value: string, unit: HeardUnit): string {
  const factor = MICROGRAMS[unit];
  return factor === undefined || /^0\d/.test(value)
    ? `${value} ${unit}`
    : `${Math.round(Number(value) * factor * 1000)}`;
}

export function combineReplies(server: ReplyVerdict, live: ReplyVerdict): ReplyVerdict {
  if (server.outcome !== "match" || live.outcome !== "mismatch") return server;
  return { outcome: "unclear", heard: `${server.heard} / ${live.heard}`, reason: "transcripts_disagree" };
}

export function checkStrengthReply(
  stored: Pick<RefillFields, "strength" | "unit">,
  transcript: string,
): ReplyVerdict {
  const spoken = transcript
    .toLowerCase()
    .replace(/\b(?:one|a|1) (?:second|sec|moment|minute)\b/g, " wait ")
    .replace(/\b(the|this|that|which|other|right|correct|first|second|last|only) one\b/g, "$1");
  const month = MONTHS.join("|").toLowerCase();
  const text = frequenciesIn(normalize(spoken))
    .rest.replace(
      new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?(?: of)? (?:${month})\\b(?:,? \\d{4}\\b)?`, "g"),
      " ",
    )
    .replace(new RegExp(`\\b(?:${month}) (?:the )?\\d{1,2}(?:st|nd|rd|th)?\\b(?:,? \\d{4}\\b)?`, "g"), " ")
    .replace(/[$\u00a3\u20ac] ?\d+(?:\.\d+)?/g, " ")
    .replace(new RegExp(`\\b\\d+(?:[:.]\\d+)? ?(?:${NOT_A_STRENGTH})(?![a-z])`, "g"), " ")
    .replace(new RegExp(`\\btakes? (?:just |only )?\\d+\\b(?!\\.\\d| ?(?:${UNIT_PATTERN})\\b)`, "g"), " ")
    .replace(/\b(\d{1,2}):(\d{2})\b/g, "$1$2")
    .replace(/\b\d+(?:st|nd|rd|th)\b/g, " ")
    .replace(new RegExp(`(?<![\\d.])\\d+ (?:${FORM_PATTERN})\\b`, "g"), " ");

  const unclear = (reason: string, heard: string | null = null): ReplyVerdict => ({
    outcome: "unclear",
    heard,
    reason,
  });

  const range = text.match(/\d+(?:\.\d+)? ?(?:to|or|-) ?\d+(?:\.\d+)?/);
  if (range) return unclear("more_than_one_number", range[0]);

  const mentions = [...text.matchAll(new RegExp(`(\\d+(?:\\.\\d+)?)(?: ?(${UNIT_PATTERN})\\b)?`, "g"))];
  if (mentions.length === 0) return unclear("no_strength_given");

  const show = (m: RegExpMatchArray) => heardDecimal(m[1]) + (m[2] ? ` ${unitOf(m[2])}` : "");
  const heard = [...new Set(mentions.map(show))].join(" / ");
  const units = mentions.filter((m) => m[2]);
  const values = new Set(mentions.map((m) => heardDecimal(m[1])));
  const amounts = new Set(units.map((m) => amount(m[1], unitOf(m[2]))));
  if (values.size > 1 || amounts.size > 1) return unclear("more_than_one_number", heard);

  if (/\b(?:no|nope|not|isn't|isnt|doesn't|wasn't|never|wrong)\b/.test(text))
    return unclear("negative_reply", heard);
  if (
    /\b(?:don't know|not sure|no idea|unsure|maybe|might|guess|think|believe|suppose|probably|used to|is (?:it|that) \d+|can't (?:see|read|find|tell))\b/.test(
      text,
    )
  ) {
    return unclear("caller_unsure", heard);
  }
  const last = mentions.at(-1)!;
  if (/\b(?:wait|hold on|hang on|actually|sorry)\b/.test(text.slice(last.index + last[0].length))) {
    return unclear("caller_still_talking", heard);
  }

  const matches =
    units.length > 0
      ? amounts.has(amount(stored.strength, stored.unit))
      : values.has(canonicalDecimal(stored.strength));
  if (matches) return { outcome: "match", heard };
  const unitOnly = values.has(canonicalDecimal(stored.strength));
  return { outcome: "mismatch", heard, reason: unitOnly ? "different_unit" : "different_strength" };
}
