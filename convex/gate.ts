import { ConvexError, v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import { checkReadback } from "./lib/check";
import { decide } from "./lib/decide";
import { assertValidFields } from "./lib/fields";
import { checkStrengthReply } from "./lib/reply";
import { MAX_RETRIES, nextLevels, STRENGTH_QUESTION } from "./lib/wording";
import { levels, opening } from "./schema";

const MAX_REPLY_LENGTH = 500;

export const startCall = mutation({
  args: { prescriptionId: v.id("prescriptions"), opening },
  returns: v.id("calls"),
  handler: async (ctx, args) => {
    const prescription = await ctx.db.get("prescriptions", args.prescriptionId);
    if (!prescription) throw new ConvexError("Prescription not found.");
    if (prescription.refillsLeft < 1) throw new ConvexError("No refills left on this prescription.");
    assertValidFields(prescription.fields);
    const patient = (await ctx.db.get("patients", prescription.patientId))!;
    return await ctx.db.insert("calls", {
      patientId: patient._id,
      prescriptionId: prescription._id,
      readBack: { version: prescription.version, fields: prescription.fields },
      locale: patient.locale,
      opening: args.opening,
      status: "checking_audio",
      repliesUsed: 0,
    });
  },
});

export const recordAttempt = internalMutation({
  args: {
    callId: v.id("calls"),
    levels,
    text: v.string(),
    heard: v.string(),
    clipId: v.optional(v.id("_storage")),
    speakMs: v.number(),
    listenMs: v.number(),
  },
  returns: v.object({ passed: v.boolean(), retryAt: v.union(levels, v.null()) }),
  handler: async (ctx, { callId, clipId, ...attempt }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "checking_audio") throw new ConvexError("This call is not waiting for audio.");
    const earlier = await ctx.db
      .query("attempts")
      .withIndex("by_call", (q) => q.eq("callId", callId))
      .take(MAX_RETRIES + 1);
    const { passed, fields } = checkReadback(call.readBack.fields, attempt.heard);
    if (passed && !clipId) throw new ConvexError("A passing attempt needs its clip.");
    const attemptId = await ctx.db.insert("attempts", {
      callId,
      number: earlier.length + 1,
      ...attempt,
      passed,
      fields,
    });

    if (passed) {
      await ctx.db.patch("calls", callId, { status: "clip_ready", passedAttemptId: attemptId, clipId });
      return { passed, retryAt: null };
    }
    if (earlier.length < MAX_RETRIES) return { passed, retryAt: nextLevels(attempt.levels, fields) };
    await ctx.db.patch("calls", callId, {
      status: "handed_over",
      handoffReason: "readback_not_verified",
      endedAt: Date.now(),
    });
    return { passed, retryAt: null };
  },
});

export const clipFinished = mutation({
  args: { callId: v.id("calls") },
  returns: v.null(),
  handler: async (ctx, { callId }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "clip_ready") throw new ConvexError("There is no checked clip to play.");
    const attempt = (await ctx.db.get("attempts", call.passedAttemptId!))!;
    await ctx.db.insert("turns", { callId, speaker: "agent", text: attempt.text });
    await ctx.db.insert("turns", { callId, speaker: "agent", text: STRENGTH_QUESTION });
    await ctx.db.patch("calls", callId, { status: "awaiting_reply" });
    return null;
  },
});

export const submitReply = mutation({
  args: { callId: v.id("calls"), transcript: v.string() },
  returns: v.union(v.literal("write"), v.literal("ask_again"), v.literal("handoff")),
  handler: async (ctx, { callId, transcript }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "awaiting_reply") throw new ConvexError("This call is not waiting for a reply.");
    const text = transcript.trim();
    if (!text || text.length > MAX_REPLY_LENGTH) throw new ConvexError("The reply is empty or too long.");

    const verdict = checkStrengthReply(call.readBack.fields, text);
    const replyTurnId = await ctx.db.insert("turns", { callId, speaker: "caller", text, verdict });
    const attempt = call.passedAttemptId && (await ctx.db.get("attempts", call.passedAttemptId));
    const prescription = await ctx.db.get("prescriptions", call.prescriptionId);
    const decision = decide({
      readbackPassed: !!attempt && attempt.passed,
      readBack: call.readBack,
      current: prescription,
      repliesUsed: call.repliesUsed,
      reply: verdict,
    });
    const repliesUsed = call.repliesUsed + 1;

    if (decision.action === "ask_again") {
      await ctx.db.insert("turns", {
        callId,
        speaker: "agent",
        text: `Sorry, I need to be sure. ${STRENGTH_QUESTION} Please read me the number on the label.`,
      });
      await ctx.db.patch("calls", callId, { repliesUsed });
    } else if (decision.action === "handoff") {
      await ctx.db.insert("turns", {
        callId,
        speaker: "agent",
        text: "I haven't placed this refill. I'm passing you to a member of the pharmacy team.",
      });
      await ctx.db.patch("calls", callId, {
        repliesUsed,
        status: "handed_over",
        handoffReason: decision.reason,
        endedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("refills", {
        callId,
        prescriptionId: call.prescriptionId,
        attemptId: call.passedAttemptId!,
        replyTurnId,
        fields: call.readBack.fields,
      });
      await ctx.db.patch("prescriptions", call.prescriptionId, {
        refillsLeft: prescription!.refillsLeft - 1,
        version: prescription!.version + 1,
      });
      await ctx.db.insert("turns", {
        callId,
        speaker: "agent",
        text: "Thank you, that matches. Your refill is placed.",
      });
      await ctx.db.patch("calls", callId, { repliesUsed, status: "refilled", endedAt: Date.now() });
    }
    return decision.action;
  },
});
