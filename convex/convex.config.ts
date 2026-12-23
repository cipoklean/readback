import rateLimiter from "@convex-dev/rate-limiter/convex.config";
import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    ASSEMBLYAI_API_KEY: v.string(),
    SENTRY_DSN: v.optional(v.string()),
  },
});
app.use(rateLimiter);

export default app;
