import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const locale = v.union(v.literal("en-US"), v.literal("en-GB"));

export const refillFields = v.object({
  drug: v.string(),
  strength: v.string(),
  unit: v.union(v.literal("mg"), v.literal("mcg"), v.literal("g")),
  count: v.number(),
  frequency: v.union(
    v.literal("once_daily"),
    v.literal("twice_daily"),
    v.literal("three_times_daily"),
    v.literal("four_times_daily"),
    v.literal("every_other_day"),
    v.literal("once_weekly"),
  ),
  pickupDate: v.string(),
  pickupTime: v.string(),
});

const fieldName = v.union(
  v.literal("drug"),
  v.literal("strength"),
  v.literal("unit"),
  v.literal("count"),
  v.literal("frequency"),
  v.literal("pickupDate"),
  v.literal("pickupTime"),
  v.literal("phone"),
);

const level = v.union(v.literal(0), v.literal(1), v.literal(2));

export const levels = v.object({
  drug: level,
  strength: level,
  unit: level,
  count: level,
  frequency: level,
  pickupDate: level,
  pickupTime: level,
});

export const opening = v.union(v.literal("agent_draft"), v.literal("readback_rules"));

export const lineName = v.union(
  v.literal("question"),
  v.literal("ask_again"),
  v.literal("handoff"),
  v.literal("placed"),
);

export default defineSchema({
  demos: defineTable({
    key: v.string(),
  }).index("by_key", ["key"]),

  patients: defineTable({
    demoId: v.id("demos"),
    name: v.string(),
    locale,
    phone: v.string(),
  }).index("by_demo", ["demoId"]),

  prescriptions: defineTable({
    demoId: v.id("demos"),
    patientId: v.id("patients"),
    rxNumber: v.string(),
    fields: refillFields,
    opening,
    refillsLeft: v.number(),
    version: v.number(),
  }).index("by_demo", ["demoId"]),

  calls: defineTable({
    demoId: v.id("demos"),
    patientId: v.id("patients"),
    prescriptionId: v.id("prescriptions"),
    readBack: v.object({ version: v.number(), fields: refillFields }),
    locale,
    opening,
    status: v.union(
      v.literal("checking_audio"),
      v.literal("clip_ready"),
      v.literal("awaiting_reply"),
      v.literal("refilled"),
      v.literal("handed_over"),
    ),
    passedAttemptId: v.optional(v.id("attempts")),
    clipId: v.optional(v.id("_storage")),
    repliesUsed: v.number(),
    handoffReason: v.optional(v.string()),
    endedAt: v.optional(v.number()),
  }).index("by_demo", ["demoId"]),

  attempts: defineTable({
    callId: v.id("calls"),
    number: v.number(),
    levels,
    text: v.string(),
    heard: v.string(),
    passed: v.boolean(),
    fields: v.array(
      v.object({
        field: fieldName,
        expected: v.string(),
        heard: v.union(v.string(), v.null()),
        ok: v.boolean(),
        reason: v.optional(v.string()),
      }),
    ),
    speakMs: v.number(),
    listenMs: v.number(),
  }).index("by_call", ["callId", "number"]),

  turns: defineTable({
    callId: v.id("calls"),
    speaker: v.union(v.literal("agent"), v.literal("caller")),
    text: v.string(),
    liveText: v.optional(v.string()),
    verdict: v.optional(
      v.object({
        outcome: v.union(v.literal("match"), v.literal("mismatch"), v.literal("unclear")),
        heard: v.union(v.string(), v.null()),
        reason: v.optional(v.string()),
      }),
    ),
  }).index("by_call", ["callId"]),

  refills: defineTable({
    callId: v.id("calls"),
    prescriptionId: v.id("prescriptions"),
    attemptId: v.id("attempts"),
    replyTurnId: v.id("turns"),
    fields: refillFields,
  })
    .index("by_call", ["callId"])
    .index("by_prescription", ["prescriptionId"]),

  lines: defineTable({
    name: lineName,
    locale,
    text: v.string(),
    clipId: v.id("_storage"),
  }).index("by_name", ["name", "locale"]),
});
