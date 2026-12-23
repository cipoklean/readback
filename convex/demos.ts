import { ConvexError, v } from "convex/values";
import { internalMutation, mutation } from "./_generated/server";
import type { Locale, RefillFields } from "./lib/fields";
import type { Opening } from "./lib/wording";
import { limit } from "./limits";

const KEEP_MS = 48 * 60 * 60 * 1000;

const FICTIONAL: {
  name: string;
  locale: Locale;
  phone: string;
  rxNumber: string;
  opening: Opening;
  fields: RefillFields;
}[] = [
  {
    name: "Imogen Hartley",
    locale: "en-GB",
    phone: "07700 900123",
    rxNumber: "RB-1001",
    opening: "agent_draft",
    fields: {
      drug: "hydroxyzine",
      strength: "25",
      unit: "mg",
      count: 30,
      frequency: "twice_daily",
      pickupDate: "2027-01-05",
      pickupTime: "19:15",
    },
  },
  {
    name: "Marcus Bell",
    locale: "en-US",
    phone: "(415) 555-0134",
    rxNumber: "RB-1002",
    opening: "readback_rules",
    fields: {
      drug: "mirtazapine",
      strength: "15",
      unit: "mg",
      count: 30,
      frequency: "once_daily",
      pickupDate: "2027-01-08",
      pickupTime: "16:45",
    },
  },
  {
    name: "Dana Whitfield",
    locale: "en-US",
    phone: "(415) 555-0178",
    rxNumber: "RB-1003",
    opening: "readback_rules",
    fields: {
      drug: "levothyroxine",
      strength: "112",
      unit: "mcg",
      count: 90,
      frequency: "once_daily",
      pickupDate: "2027-01-05",
      pickupTime: "08:30",
    },
  },
  {
    name: "Rhys Pritchard",
    locale: "en-GB",
    phone: "07700 900456",
    rxNumber: "RB-1004",
    opening: "readback_rules",
    fields: {
      drug: "warfarin",
      strength: "2.5",
      unit: "mg",
      count: 28,
      frequency: "once_daily",
      pickupDate: "2027-02-03",
      pickupTime: "12:05",
    },
  },
];

export const open = mutation({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, { key }) => {
    if (!/^[0-9a-f-]{36}$/.test(key)) throw new ConvexError("That demo link is not valid.");
    const existing = await ctx.db
      .query("demos")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (existing) return null;
    await limit(ctx, "newDemos");
    const demoId = await ctx.db.insert("demos", { key });
    for (const { name, locale, phone, rxNumber, opening, fields } of FICTIONAL) {
      const patientId = await ctx.db.insert("patients", { demoId, name, locale, phone });
      await ctx.db.insert("prescriptions", {
        demoId,
        patientId,
        rxNumber,
        opening,
        fields,
        refillsLeft: 5,
        version: 1,
      });
    }
    return null;
  },
});

export const removeOld = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("demos")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - KEEP_MS))
      .take(5);
    for (const demo of old) {
      const calls = await ctx.db
        .query("calls")
        .withIndex("by_demo", (q) => q.eq("demoId", demo._id))
        .take(200);
      for (const call of calls) {
        for (const table of ["attempts", "turns", "refills"] as const) {
          const rows = await ctx.db
            .query(table)
            .withIndex("by_call", (q) => q.eq("callId", call._id))
            .take(50);
          for (const row of rows) await ctx.db.delete(table, row._id);
        }
        if (call.clipId) await ctx.storage.delete(call.clipId);
        await ctx.db.delete("calls", call._id);
      }
      for (const table of ["prescriptions", "patients"] as const) {
        const rows = await ctx.db
          .query(table)
          .withIndex("by_demo", (q) => q.eq("demoId", demo._id))
          .take(50);
        for (const row of rows) await ctx.db.delete(table, row._id);
      }
      if (calls.length < 200) await ctx.db.delete("demos", demo._id);
    }
    return old.length;
  },
});
