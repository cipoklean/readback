import type { Id } from "../../convex/_generated/dataModel";

export type Locale = "en-US" | "en-GB";
export type Opening = "agent_draft" | "readback_rules";
export type Frequency = "once_daily" | "twice_daily" | "three_times_daily" | "four_times_daily" | "every_other_day" | "once_weekly";
export type CallStatus = "checking_audio" | "clip_ready" | "awaiting_reply" | "refilled" | "handed_over";
export type FieldStatus = "verified" | "fixed" | "flagged";

export type RefillFields = {
  drug: string;
  strength: string;
  unit: "mg" | "mcg" | "g";
  count: number;
  frequency: Frequency;
  pickupDate: string;
  pickupTime: string;
};

export type Prescription = {
  _id: Id<"prescriptions">;
  rxNumber: string;
  fields: RefillFields;
  opening: Opening;
  refillsLeft: number;
  name: string;
  locale: Locale;
};

export type AttemptField = {
  field: string;
  expected: string;
  heard: string | null;
  ok: boolean;
  reason?: string;
};

export type CallAttempt = {
  number: number;
  text: string;
  heard: string;
  passed: boolean;
  fields: AttemptField[];
  speakMs: number;
  listenMs: number;
};

export type CallerVerdict = {
  outcome: "match" | "mismatch" | "unclear";
  heard: string | null;
  reason?: string;
};

export type CallTurn = {
  _id: Id<"turns">;
  speaker: "agent" | "caller";
  text: string;
  verdict: CallerVerdict | null;
};

export type CallDetail = {
  _id: Id<"calls">;
  startedAt: number;
  endedAt: number | null;
  patientName: string;
  locale: Locale;
  opening: Opening;
  status: CallStatus;
  handoffReason: string | null;
  repliesUsed: number;
  fields: RefillFields;
  attempts: CallAttempt[];
  fieldStatuses: Record<string, FieldStatus>;
  turns: CallTurn[];
  clipUrl: string | null;
  refillWritten: boolean;
};

export type Lines = Partial<Record<"question" | "ask_again" | "handoff" | "placed", string>>;
