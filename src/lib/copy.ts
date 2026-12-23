import type { CallStatus, FieldStatus } from "./types";

export const statusLine: Record<CallStatus, string> = {
  checking_audio: "Checking the read-back audio. The caller hears nothing yet.",
  clip_ready: "This clip passed. Playing it to the caller.",
  awaiting_reply: "Listening for the caller's answer.",
  refilled: "Refill placed.",
  handed_over: "Handed to the pharmacy team. Nothing was written.",
};

export const fieldLabels: Record<string, string> = {
  drug: "Drug",
  strength: "Strength",
  unit: "Unit",
  count: "Count",
  frequency: "Frequency",
  pickupDate: "Pickup date",
  pickupTime: "Pickup time",
};

export const fieldOrder = ["drug", "strength", "unit", "count", "frequency", "pickupDate", "pickupTime"];

export const reasonText: Record<string, string> = {
  different_value: "Different value",
  conflicting_values: "Said two different values",
  not_heard: "Not heard",
  other_drug: "A different drug",
  spelled_differently: "Spelled differently",
  could_be_a_range: "Could be a range",
  day_and_month_swapped: "Day and month swapped",
  day_and_month_unclear: "Day and month unclear",
  year_not_heard: "Year not heard",
  am_and_pm_swapped: "AM and PM swapped",
  am_or_pm_not_heard: "AM or PM not heard",
  readback_not_verified: "The read-back never passed",
  audio_unavailable: "The voice service failed",
  different_strength: "The caller gave a different strength",
  different_unit: "The caller gave a different unit",
  no_strength_given: "The caller never gave a strength",
  more_than_one_number: "The caller gave more than one number",
  negative_reply: "The caller said no",
  caller_unsure: "The caller wasn't sure",
  caller_still_talking: "The caller hadn't finished",
  transcripts_disagree: "The two transcripts disagreed",
  prescription_changed: "The prescription changed after the read-back",
  no_refills_left: "No refills left",
  no_reply: "The caller didn't answer",
};

export const resultText: Record<FieldStatus, string> = {
  verified: "Verified",
  fixed: "Fixed",
  flagged: "Flagged",
};


export function errorText(error: unknown) {
  if (error && typeof error === "object" && "data" in error && typeof error.data === "string") return error.data;
  if (error instanceof Error) return error.message;
  return "Something went wrong.";
}
