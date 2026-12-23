"use node";

import * as Sentry from "@sentry/node";
import { v } from "convex/values";
import { env, internalAction } from "./_generated/server";

export const report = internalAction({
  args: {
    message: v.string(),
    level: v.union(v.literal("warning"), v.literal("error")),
    tags: v.record(v.string(), v.string()),
    callId: v.id("calls"),
  },
  returns: v.union(v.string(), v.null()),
  handler: async (_ctx, { message, level, tags, callId }) => {
    if (!env.SENTRY_DSN) return null;
    Sentry.init({ dsn: env.SENTRY_DSN, defaultIntegrations: false });
    const eventId = Sentry.captureMessage(message, {
      level,
      tags: { ...tags, runtime: "convex" },
      extra: { callId },
      fingerprint: [message, tags.fields ?? tags.step ?? "", tags.reasons ?? tags.status ?? ""],
    });
    if (!(await Sentry.flush(3000))) throw new Error("Sentry did not accept the report in time.");
    return eventId;
  },
});
