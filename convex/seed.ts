import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { assertValidFields, type Locale, type RefillFields } from "./lib/fields";

const FICTIONAL: { name: string; locale: Locale; phone: string; rxNumber: string; fields: RefillFields }[] = [
  {
    name: "Imogen Hartley",
    locale: "en-GB",
    phone: "07700 900123",
    rxNumber: "RB-1001",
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

export const run = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let added = 0;
    for (const { name, locale, phone, rxNumber, fields } of FICTIONAL) {
      const existing = await ctx.db
        .query("prescriptions")
        .withIndex("by_rx_number", (q) => q.eq("rxNumber", rxNumber))
        .first();
      if (existing) continue;
      assertValidFields(fields);
      const patientId = await ctx.db.insert("patients", { name, locale, phone });
      await ctx.db.insert("prescriptions", { patientId, rxNumber, fields, refillsLeft: 5, version: 1 });
      added++;
    }
    return added;
  },
});
