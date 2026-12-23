import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, type ActionCtx, env, internalAction } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { listen, mintListenToken, ProviderError } from "./lib/assembly";
import { tryClip } from "./lib/clip";
import { type Levels, openingLevels } from "./lib/wording";

const MAX_REPLY_BYTES = 1_500_000;

async function recordFailure(ctx: ActionCtx, callId: Id<"calls">, error: unknown) {
  const { step, status } = error instanceof ProviderError ? error : { step: "unknown", status: 0 };
  console.error(error);
  await ctx.runMutation(internal.gate.audioFailed, { callId, step, status });
}

export const prepareClip = internalAction({
  args: { callId: v.id("calls") },
  returns: v.null(),
  handler: async (ctx, { callId }) => {
    const call = await ctx.runQuery(internal.calls.forAudio, { callId });
    let levels: Levels | null = openingLevels(call.opening);
    try {
      while (levels) {
        const attempt = await tryClip(env.ASSEMBLYAI_API_KEY, call.readBack.fields, call.locale, levels);
        const clipId = attempt.result.passed ? await ctx.storage.store(attempt.clip) : undefined;
        const next: { passed: boolean; retryAt: Levels | null } = await ctx.runMutation(
          internal.gate.recordAttempt,
          {
            callId,
            levels: attempt.levels,
            text: attempt.text,
            heard: attempt.heard,
            clipId,
            speakMs: attempt.speakMs,
            listenMs: attempt.listenMs,
          },
        );
        levels = next.retryAt;
      }
    } catch (error) {
      await recordFailure(ctx, callId, error);
    }
    return null;
  },
});

export const listenToken = action({
  args: { callId: v.id("calls") },
  returns: v.string(),
  handler: async (ctx, { callId }) => {
    await ctx.runMutation(internal.gate.allowListening, { callId });
    try {
      return await mintListenToken(env.ASSEMBLYAI_API_KEY);
    } catch (error) {
      await recordFailure(ctx, callId, error);
      throw new ConvexError("The microphone connection failed. Try again.");
    }
  },
});

export const sendReply = action({
  args: { callId: v.id("calls"), replyNumber: v.number(), audio: v.bytes(), liveText: v.string() },
  returns: v.union(v.literal("write"), v.literal("ask_again"), v.literal("handoff")),
  handler: async (
    ctx,
    { callId, replyNumber, audio, liveText },
  ): Promise<"write" | "ask_again" | "handoff"> => {
    if (audio.byteLength > MAX_REPLY_BYTES) throw new ConvexError("That reply is too long.");
    await ctx.runMutation(internal.gate.allowListening, { callId });
    let heard: string;
    try {
      ({ heard } = await listen(env.ASSEMBLYAI_API_KEY, new Blob([audio], { type: "audio/wav" })));
    } catch (error) {
      await recordFailure(ctx, callId, error);
      throw new ConvexError("I couldn't hear that. Please say it again.");
    }
    return await ctx.runMutation(internal.gate.decideReply, { callId, replyNumber, heard, liveText });
  },
});
