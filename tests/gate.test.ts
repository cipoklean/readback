import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { RefillFields } from "../convex/lib/fields";
import { buildReadback, levelsAt, type Opening } from "../convex/lib/wording";
import schema from "../convex/schema";

const modules = import.meta.glob(["../convex/**/*.*s", "!../convex/**/*.d.ts"]);

const fields: RefillFields = {
  drug: "mirtazapine",
  strength: "15",
  unit: "mg",
  count: 28,
  frequency: "once_daily",
  pickupDate: "2027-01-05",
  pickupTime: "09:40",
};
const clean = buildReadback(fields, "en-GB", levelsAt(1));
const swapped = clean.replace("the 5th of January", "the 1st of May");

let t: ReturnType<typeof convexTest<typeof schema.tables>>;
let prescriptionId: Id<"prescriptions">;

beforeEach(async () => {
  t = convexTest(schema, modules);
  prescriptionId = await t.run(async (ctx) => {
    const patientId = await ctx.db.insert("patients", {
      name: "Test Patient",
      locale: "en-GB",
      phone: "07700 900123",
    });
    return await ctx.db.insert("prescriptions", {
      patientId,
      rxNumber: "RX-1",
      fields,
      refillsLeft: 2,
      version: 1,
    });
  });
});

const start = (opening: Opening = "readback_rules") =>
  t.mutation(api.gate.startCall, { prescriptionId, opening });

async function attempt(callId: Id<"calls">, heard: string, withClip = true) {
  const clipId = withClip ? await t.run((ctx) => ctx.storage.store(new Blob(["audio"]))) : undefined;
  return await t.mutation(internal.gate.recordAttempt, {
    callId,
    levels: levelsAt(1),
    text: clean,
    heard,
    clipId,
    speakMs: 1,
    listenMs: 1,
  });
}

async function readyForReply() {
  const callId = await start();
  await attempt(callId, clean);
  await t.mutation(api.gate.clipFinished, { callId });
  return callId;
}

const reply = (callId: Id<"calls">, transcript: string) =>
  t.mutation(api.gate.submitReply, { callId, transcript });

const state = (callId: Id<"calls">) =>
  t.run(async (ctx) => ({
    call: (await ctx.db.get("calls", callId))!,
    prescription: (await ctx.db.get("prescriptions", prescriptionId))!,
    refills: await ctx.db.query("refills").collect(),
  }));

describe("the read-back", () => {
  test("a wrong date is blocked, then the fixed clip is the one that plays", async () => {
    const callId = await start("agent_draft");
    const first = await attempt(callId, swapped, false);
    expect(first.passed).toBe(false);
    expect(first.retryAt).toEqual({ ...levelsAt(1), pickupDate: 2 });
    await expect(t.mutation(api.gate.clipFinished, { callId })).rejects.toThrow("no checked clip");
    expect((await attempt(callId, clean)).passed).toBe(true);
    const { call } = await state(callId);
    expect(call).toMatchObject({ status: "clip_ready" });
    expect(call.clipId).toBeDefined();
  });

  test("three failures hand over without a clip", async () => {
    const callId = await start();
    expect((await attempt(callId, swapped, false)).retryAt).not.toBeNull();
    expect((await attempt(callId, swapped, false)).retryAt).not.toBeNull();
    expect(await attempt(callId, swapped, false)).toEqual({ passed: false, retryAt: null });
    const { call, refills } = await state(callId);
    expect(call).toMatchObject({ status: "handed_over", handoffReason: "readback_not_verified" });
    expect(call.clipId).toBeUndefined();
    expect(refills).toHaveLength(0);
    await expect(attempt(callId, clean)).rejects.toThrow("not waiting for audio");
  });

  test("a passing attempt without its clip is refused", async () => {
    const callId = await start();
    await expect(attempt(callId, clean, false)).rejects.toThrow("needs its clip");
  });
});

describe("the reply", () => {
  test("no reply is accepted before a checked clip has played", async () => {
    const callId = await start();
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for a reply");
    await attempt(callId, clean);
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for a reply");
  });

  test("the right strength writes one refill, once", async () => {
    const callId = await readyForReply();
    expect(await reply(callId, "15")).toBe("write");
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for a reply");
    const { call, prescription, refills } = await state(callId);
    expect(call.status).toBe("refilled");
    expect(prescription).toMatchObject({ refillsLeft: 1, version: 2 });
    expect(refills).toMatchObject([{ callId, prescriptionId, fields }]);
  });

  test("yes with the wrong strength asks again, then hands over and writes nothing", async () => {
    const callId = await readyForReply();
    expect(await reply(callId, "Yes, fifty.")).toBe("ask_again");
    expect(await reply(callId, "Fifty.")).toBe("handoff");
    const { call, prescription, refills } = await state(callId);
    expect(call).toMatchObject({
      status: "handed_over",
      handoffReason: "different_strength",
      repliesUsed: 2,
    });
    expect(prescription).toMatchObject({ refillsLeft: 2, version: 1 });
    expect(refills).toHaveLength(0);
  });

  test("a bare yes is kept and asked about, then the right number goes through", async () => {
    const callId = await readyForReply();
    expect(await reply(callId, "Yes.")).toBe("ask_again");
    expect(await reply(callId, "One five.")).toBe("write");
    const turns = await t.run((ctx) => ctx.db.query("turns").collect());
    expect(turns.filter((turn) => turn.speaker === "caller").map((turn) => turn.text)).toEqual([
      "Yes.",
      "One five.",
    ]);
  });

  test("a prescription edited after the read-back is never refilled", async () => {
    const callId = await readyForReply();
    await t.run((ctx) =>
      ctx.db.patch("prescriptions", prescriptionId, { version: 2, fields: { ...fields, strength: "30" } }),
    );
    expect(await reply(callId, "15")).toBe("handoff");
    const { call, refills } = await state(callId);
    expect(call.handoffReason).toBe("prescription_changed");
    expect(refills).toHaveLength(0);
  });

  test("two calls on one prescription cannot both write from the same read-back", async () => {
    const [a, b] = [await readyForReply(), await readyForReply()];
    expect(await reply(a, "15")).toBe("write");
    expect(await reply(b, "15")).toBe("handoff");
    expect((await state(b)).refills).toHaveLength(1);
  });
});

test("seeding twice adds the fictional patients once", async () => {
  expect(await t.mutation(internal.seed.run, {})).toBe(4);
  expect(await t.mutation(internal.seed.run, {})).toBe(0);
});
