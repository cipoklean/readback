import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation } from "./_generated/server";
import { listen, speak, VOICES } from "./lib/assembly";
import { type ClipAttempt, tryClip } from "./lib/clip";
import { levelsAt, MAX_RETRIES, nextLevels } from "./lib/wording";
import { locale, refillFields } from "./schema";

const CONCURRENCY = 3;

async function pooled<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

export const roundTrip = internalAction({
  args: { lines: v.array(v.object({ text: v.string(), voice: v.string() })) },
  returns: v.array(v.string()),
  handler: async (_ctx, { lines }) =>
    await pooled(lines, async ({ text, voice }) => {
      const { clip } = await speak(env.ASSEMBLYAI_API_KEY, text, voice);
      return (await listen(env.ASSEMBLYAI_API_KEY, clip)).heard;
    }),
});

export const refills = internalAction({
  args: { items: v.array(v.object({ fields: refillFields, locale })) },
  handler: async (ctx, { items }) => {
    const save = async (attempt: ClipAttempt) => {
      const clipId: Id<"_storage"> = await ctx.storage.store(attempt.clip);
      return {
        text: attempt.text,
        heard: attempt.heard,
        passed: attempt.result.passed,
        failed: attempt.result.fields.filter((f) => !f.ok),
        ms: attempt.speakMs + attempt.listenMs,
        clipId,
        clipUrl: await ctx.storage.getUrl(clipId),
      };
    };
    return await pooled(items, async ({ fields, locale }) => {
      const raw = await save(await tryClip(env.ASSEMBLYAI_API_KEY, fields, locale, levelsAt(0)));
      const attempts = [];
      let levels = levelsAt(1);
      while (attempts.length <= MAX_RETRIES) {
        const attempt = await tryClip(env.ASSEMBLYAI_API_KEY, fields, locale, levels);
        attempts.push(await save(attempt));
        if (attempt.result.passed) break;
        levels = nextLevels(levels, attempt.result.fields);
      }
      return { voice: VOICES[locale], raw, attempts };
    });
  },
});

export const discard = internalMutation({
  args: { clipIds: v.array(v.id("_storage")) },
  returns: v.null(),
  handler: async (ctx, { clipIds }) => {
    for (const clipId of clipIds) await ctx.storage.delete(clipId);
    return null;
  },
});
