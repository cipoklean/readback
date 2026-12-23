import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { checkReadback } from "./lib/check";
import { decide } from "./lib/decide";
import { assertValidFields } from "./lib/fields";
import { checkStrengthReply, combineReplies } from "./lib/reply";
import { LINES, MAX_RETRIES, nextLevels } from "./lib/wording";
import { limit } from "./limits";
import { levels, opening } from "./schema";

const MAX_REPLY_LENGTH = 500;
const NO_REPLY_MS = 5 * 60 * 1000;

const agentSays = (ctx: MutationCtx, callId: Id<"calls">, text: string) =>
  ctx.db.insert("turns", { callId, speaker: "agent", text });

async function handOver(ctx: MutationCtx, callId: Id<"calls">, handoffReason: string) {
  await agentSays(ctx, callId, LINES.handoff);
  await ctx.db.patch("calls", callId, { status: "handed_over", handoffReason, endedAt: Date.now() });
}

async function report(ctx: MutationCtx, call: Doc<"calls">, message: string, tags: Record<string, string>) {
  await ctx.scheduler.runAfter(0, internal.sentry.report, {
    message,
    level: message === "Read-back clip blocked" ? "warning" : "error",
    tags: { locale: call.locale, opening: call.opening, ...tags },
    callId: call._id,
  });
}

export const startCall = mutation({
  args: { demoKey: v.string(), prescriptionId: v.id("prescriptions"), opening },
  returns: v.id("calls"),
  handler: async (ctx, args) => {
    const demo = await ctx.db
      .query("demos")
      .withIndex("by_key", (q) => q.eq("key", args.demoKey))
      .unique();
    const prescription = await ctx.db.get("prescriptions", args.prescriptionId);
    if (!demo || prescription?.demoId !== demo._id) throw new ConvexError("Prescription not found.");
    if (prescription.refillsLeft < 1) throw new ConvexError("No refills left on this prescription.");
    assertValidFields(prescription.fields);
    await limit(ctx, "calls");
    await limit(ctx, "callsPerDemo", demo._id);
    const patient = (await ctx.db.get("patients", prescription.patientId))!;
    const callId = await ctx.db.insert("calls", {
      demoId: demo._id,
      patientId: patient._id,
      prescriptionId: prescription._id,
      readBack: { version: prescription.version, fields: prescription.fields },
      locale: patient.locale,
      opening: args.opening,
      status: "checking_audio",
      repliesUsed: 0,
    });
    await ctx.scheduler.runAfter(0, internal.audio.prepareClip, { callId });
    return callId;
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
    const failed = fields.filter((f) => !f.ok);
    await report(ctx, call, "Read-back clip blocked", {
      attempt: String(earlier.length + 1),
      fields: failed.map((f) => f.field).join(","),
      reasons: failed.map((f) => f.reason).join(","),
    });
    if (earlier.length < MAX_RETRIES) return { passed, retryAt: nextLevels(attempt.levels, fields) };
    await handOver(ctx, callId, "readback_not_verified");
    await report(ctx, call, "Read-back never verified", { fields: failed.map((f) => f.field).join(",") });
    return { passed, retryAt: null };
  },
});

export const audioFailed = internalMutation({
  args: { callId: v.id("calls"), step: v.string(), status: v.number() },
  returns: v.null(),
  handler: async (ctx, { callId, step, status }) => {
    const call = await ctx.db.get("calls", callId);
    if (!call) return null;
    await report(ctx, call, "Audio provider failed", { step, status: String(status) });
    if (call.status === "checking_audio") await handOver(ctx, callId, "audio_unavailable");
    return null;
  },
});

export const clipFinished = mutation({
  args: { callId: v.id("calls") },
  returns: v.null(),
  handler: async (ctx, { callId }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "clip_ready") throw new ConvexError("There is no checked clip to play.");
    const attempt = (await ctx.db.get("attempts", call.passedAttemptId!))!;
    await agentSays(ctx, callId, attempt.text);
    await agentSays(ctx, callId, LINES.question);
    await ctx.db.patch("calls", callId, { status: "awaiting_reply" });
    await ctx.scheduler.runAfter(NO_REPLY_MS, internal.gate.noReply, { callId });
    return null;
  },
});

export const noReply = internalMutation({
  args: { callId: v.id("calls") },
  returns: v.null(),
  handler: async (ctx, { callId }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status === "awaiting_reply") await handOver(ctx, callId, "no_reply");
    return null;
  },
});

export const allowListening = internalMutation({
  args: { callId: v.id("calls") },
  returns: v.null(),
  handler: async (ctx, { callId }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "awaiting_reply") throw new ConvexError("This call is not waiting for a reply.");
    await limit(ctx, "listensPerCall", callId);
    return null;
  },
});

export const decideReply = internalMutation({
  args: { callId: v.id("calls"), replyNumber: v.number(), heard: v.string(), liveText: v.string() },
  returns: v.union(v.literal("write"), v.literal("ask_again"), v.literal("handoff")),
  handler: async (ctx, { callId, replyNumber, heard, liveText }) => {
    const call = await ctx.db.get("calls", callId);
    if (call?.status !== "awaiting_reply" || call.repliesUsed !== replyNumber) {
      throw new ConvexError("This call is not waiting for that reply.");
    }
    const text = heard.trim().slice(0, MAX_REPLY_LENGTH);
    const live = liveText.trim().slice(0, MAX_REPLY_LENGTH);
    const stored = call.readBack.fields;
    const verdict = combineReplies(checkStrengthReply(stored, text), checkStrengthReply(stored, live));
    const replyTurnId = await ctx.db.insert("turns", {
      callId,
      speaker: "caller",
      text,
      liveText: live,
      verdict,
    });
    const attempt = call.passedAttemptId && (await ctx.db.get("attempts", call.passedAttemptId));
    const prescription = await ctx.db.get("prescriptions", call.prescriptionId);
    const decision = decide({
      readbackPassed: !!attempt && attempt.passed,
      readBack: call.readBack,
      current: prescription,
      repliesUsed: call.repliesUsed,
      reply: verdict,
    });
    await ctx.db.patch("calls", callId, { repliesUsed: call.repliesUsed + 1 });

    if (decision.action === "ask_again") {
      await agentSays(ctx, callId, LINES.ask_again);
    } else if (decision.action === "handoff") {
      await handOver(ctx, callId, decision.reason);
    } else {
      await ctx.db.insert("refills", {
        callId,
        prescriptionId: call.prescriptionId,
        attemptId: call.passedAttemptId!,
        replyTurnId,
        fields: stored,
      });
      await ctx.db.patch("prescriptions", call.prescriptionId, {
        refillsLeft: prescription!.refillsLeft - 1,
        version: prescription!.version + 1,
      });
      await agentSays(ctx, callId, LINES.placed);
      await ctx.db.patch("calls", callId, { status: "refilled", endedAt: Date.now() });
    }
    return decision.action;
  },
});
