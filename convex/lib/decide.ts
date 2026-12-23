import { type RefillFields, sameFields } from "./fields";
import type { ReplyVerdict } from "./reply";

export const MAX_REPLIES = 2;

export type Decision =
  { action: "write" } | { action: "ask_again"; reason: string } | { action: "handoff"; reason: string };

export function decide(input: {
  readbackPassed: boolean;
  readBack: { version: number; fields: RefillFields };
  current: { version: number; fields: RefillFields; refillsLeft: number } | null;
  repliesUsed: number;
  reply: ReplyVerdict;
}): Decision {
  const { readbackPassed, readBack, current, repliesUsed, reply } = input;
  if (!readbackPassed) return { action: "handoff", reason: "readback_not_verified" };
  if (!current || current.version !== readBack.version || !sameFields(current.fields, readBack.fields)) {
    return { action: "handoff", reason: "prescription_changed" };
  }
  if (current.refillsLeft < 1) return { action: "handoff", reason: "no_refills_left" };
  if (reply.outcome === "match") return { action: "write" };
  const reason = reply.reason ?? reply.outcome;
  return repliesUsed + 1 < MAX_REPLIES ? { action: "ask_again", reason } : { action: "handoff", reason };
}
