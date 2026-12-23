import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalQuery, query, type QueryCtx } from "./_generated/server";
import { fieldStatuses } from "./lib/wording";

const findDemo = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("demos")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();

export const forAudio = internalQuery({
  args: { callId: v.id("calls") },
  handler: async (ctx, { callId }) => {
    const call = await ctx.db.get("calls", callId);
    if (!call) throw new Error("Call not found.");
    const { readBack, locale, opening } = call;
    return { readBack, locale, opening };
  },
});

export const prescriptions = query({
  args: { demoKey: v.string() },
  handler: async (ctx, { demoKey }) => {
    const demo = await findDemo(ctx, demoKey);
    if (!demo) return null;
    const rows = await ctx.db
      .query("prescriptions")
      .withIndex("by_demo", (q) => q.eq("demoId", demo._id))
      .take(20);
    return await Promise.all(
      rows.map(async ({ _id, patientId, rxNumber, fields, opening, refillsLeft }) => {
        const patient = (await ctx.db.get("patients", patientId))!;
        return { _id, rxNumber, fields, opening, refillsLeft, name: patient.name, locale: patient.locale };
      }),
    );
  },
});

async function describe(ctx: QueryCtx, call: Doc<"calls">) {
  const patient = (await ctx.db.get("patients", call.patientId))!;
  const attempts = await ctx.db
    .query("attempts")
    .withIndex("by_call", (q) => q.eq("callId", call._id))
    .take(3);
  const turns = await ctx.db
    .query("turns")
    .withIndex("by_call", (q) => q.eq("callId", call._id))
    .take(20);
  const refill = await ctx.db
    .query("refills")
    .withIndex("by_call", (q) => q.eq("callId", call._id))
    .first();
  return {
    _id: call._id,
    startedAt: call._creationTime,
    endedAt: call.endedAt ?? null,
    patientName: patient.name,
    locale: call.locale,
    opening: call.opening,
    status: call.status,
    handoffReason: call.handoffReason ?? null,
    repliesUsed: call.repliesUsed,
    fields: call.readBack.fields,
    attempts: attempts.map(({ number, text, heard, passed, fields, speakMs, listenMs }) => ({
      number,
      text,
      heard,
      passed,
      fields,
      speakMs,
      listenMs,
    })),
    fieldStatuses: fieldStatuses(attempts.map((attempt) => attempt.fields)),
    turns: turns.map(({ _id, speaker, text, verdict }) => ({ _id, speaker, text, verdict: verdict ?? null })),
    clipUrl: call.clipId ? await ctx.storage.getUrl(call.clipId) : null,
    refillWritten: refill !== null,
  };
}

export const list = query({
  args: { demoKey: v.string() },
  handler: async (ctx, { demoKey }) => {
    const demo = await findDemo(ctx, demoKey);
    if (!demo) return [];
    const calls = await ctx.db
      .query("calls")
      .withIndex("by_demo", (q) => q.eq("demoId", demo._id))
      .order("desc")
      .take(25);
    return await Promise.all(calls.map((call) => describe(ctx, call)));
  },
});

export const get = query({
  args: { demoKey: v.string(), callId: v.id("calls") },
  handler: async (ctx, { demoKey, callId }) => {
    const demo = await findDemo(ctx, demoKey);
    const call = await ctx.db.get("calls", callId);
    return demo && call?.demoId === demo._id ? await describe(ctx, call) : null;
  },
});
