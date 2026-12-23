import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { ConvexError } from "convex/values";
import { components } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";

const limiter = new RateLimiter(components.rateLimiter, {
  newDemos: { kind: "token bucket", rate: 60, period: HOUR, capacity: 30 },
  callsPerDemo: { kind: "token bucket", rate: 6, period: MINUTE, capacity: 6 },
  calls: { kind: "token bucket", rate: 300, period: HOUR, capacity: 60 },
  listensPerCall: { kind: "fixed window", rate: 10, period: HOUR },
});

export async function limit(
  ctx: MutationCtx,
  name: "newDemos" | "callsPerDemo" | "calls" | "listensPerCall",
  key?: string,
) {
  const { ok, retryAfter } = await limiter.limit(ctx, name, { key });
  if (!ok) throw new ConvexError(`Too many requests. Try again in ${Math.ceil(retryAfter / 1000)} seconds.`);
}
