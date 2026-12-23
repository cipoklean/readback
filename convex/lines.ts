import { v } from "convex/values";
import { internal } from "./_generated/api";
import { env, internalAction, internalMutation, query } from "./_generated/server";
import { listen, speak, VOICES } from "./lib/assembly";
import type { Locale } from "./lib/fields";
import { LINES } from "./lib/wording";
import { lineName, locale } from "./schema";

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .split(/ +/)
    .join(" ")
    .trim();

export const prepare = internalAction({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const ready: string[] = [];
    for (const lineLocale of Object.keys(VOICES) as Locale[]) {
      for (const [name, text] of Object.entries(LINES) as [keyof typeof LINES, string][]) {
        for (let attempt = 1; attempt <= 3; attempt++) {
          const { clip } = await speak(env.ASSEMBLYAI_API_KEY, text, VOICES[lineLocale]);
          const { heard } = await listen(env.ASSEMBLYAI_API_KEY, clip);
          if (words(heard) !== words(text)) continue;
          const clipId = await ctx.storage.store(clip);
          await ctx.runMutation(internal.lines.save, { name, locale: lineLocale, text, clipId });
          ready.push(`${lineLocale} ${name}`);
          break;
        }
      }
    }
    return ready;
  },
});

export const save = internalMutation({
  args: { name: lineName, locale, text: v.string(), clipId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, line) => {
    const existing = await ctx.db
      .query("lines")
      .withIndex("by_name", (q) => q.eq("name", line.name).eq("locale", line.locale))
      .unique();
    if (existing) {
      await ctx.storage.delete(existing.clipId);
      await ctx.db.replace("lines", existing._id, line);
    } else await ctx.db.insert("lines", line);
    return null;
  },
});

export const list = query({
  args: { locale },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, args) => {
    const lines = await ctx.db.query("lines").take(20);
    const urls = await Promise.all(
      lines
        .filter((line) => line.locale === args.locale && line.text === LINES[line.name])
        .map(async (line) => [line.name, await ctx.storage.getUrl(line.clipId)] as const),
    );
    return Object.fromEntries(
      urls.filter((entry): entry is [(typeof entry)[0], string] => entry[1] !== null),
    );
  },
});
