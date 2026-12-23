import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { RefillFields } from "../convex/lib/fields";
import { buildReadback, levelsAt, type Opening } from "../convex/lib/wording";
import schema from "../convex/schema";

const modules = import.meta.glob(["../convex/**/*.*s", "!../convex/**/*.d.ts"]);
const demoKey = "00000000-0000-4000-8000-000000000001";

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
  vi.useFakeTimers();
  vi.stubEnv("ASSEMBLYAI_API_KEY", "test-key");
  t = convexTest(schema, modules);
  rateLimiter.register(t);
  prescriptionId = await t.run(async (ctx) => {
    const demoId = await ctx.db.insert("demos", { key: demoKey });
    const patient = { demoId, name: "Test Patient", locale: "en-GB" as const, phone: "07700 900123" };
    const patientId = await ctx.db.insert("patients", patient);
    const opening = "readback_rules" as const;
    return await ctx.db.insert("prescriptions", {
      demoId,
      patientId,
      rxNumber: "RX-1",
      opening,
      fields,
      refillsLeft: 2,
      version: 1,
    });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const start = (opening: Opening = "readback_rules") =>
  t.mutation(api.gate.startCall, { demoKey, prescriptionId, opening });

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

async function reply(callId: Id<"calls">, heard: string, liveText = heard) {
  const { call } = await state(callId);
  return await t.mutation(internal.gate.decideReply, {
    callId,
    replyNumber: call.repliesUsed,
    heard,
    liveText,
  });
}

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
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for that reply");
    await attempt(callId, clean);
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for that reply");
  });

  test("the right strength writes one refill, once", async () => {
    const callId = await readyForReply();
    expect(await reply(callId, "15")).toBe("write");
    await expect(reply(callId, "15")).rejects.toThrow("not waiting for that reply");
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

describe("what the browser can and cannot do", () => {
  test("a live transcript can block a match but never make one", async () => {
    const blocked = await readyForReply();
    expect(await reply(blocked, "15", "50")).toBe("ask_again");
    const faked = await readyForReply();
    expect(await reply(faked, "Yes.", "15")).toBe("ask_again");
    expect(await reply(faked, "Yes.", "15")).toBe("handoff");
    expect((await state(faked)).refills).toHaveLength(0);
  });

  test("the same reply sent twice counts once", async () => {
    const callId = await readyForReply();
    const args = { callId, replyNumber: 0, heard: "Yes.", liveText: "Yes." };
    expect(await t.mutation(internal.gate.decideReply, args)).toBe("ask_again");
    await expect(t.mutation(internal.gate.decideReply, args)).rejects.toThrow("not waiting for that reply");
    expect((await state(callId)).call.repliesUsed).toBe(1);
  });

  test("a prescription from another demo cannot be called", async () => {
    const other = "00000000-0000-4000-8000-000000000002";
    await t.mutation(api.demos.open, { key: other });
    await expect(
      t.mutation(api.gate.startCall, { demoKey: other, prescriptionId, opening: "readback_rules" }),
    ).rejects.toThrow("Prescription not found");
  });

  test("another demo's calls are not visible", async () => {
    const callId = await start();
    const other = "00000000-0000-4000-8000-000000000002";
    await t.mutation(api.demos.open, { key: other });
    expect(await t.query(api.calls.list, { demoKey: other })).toEqual([]);
    expect(await t.query(api.calls.get, { demoKey: other, callId })).toBeNull();
    expect(await t.query(api.calls.list, { demoKey })).toHaveLength(1);
  });

  test("calls are rate limited per demo", async () => {
    for (let i = 0; i < 6; i++) await start();
    await expect(start()).rejects.toThrow("Too many requests");
  });
});

describe("the audio pipeline", () => {
  function provider(transcripts: string[]) {
    const spoken: Record<string, unknown>[] = [];
    const listened: { config: unknown; model: string | null; audio: string }[] = [];
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.url.endsWith("/v1/speech")) {
        spoken.push((await request.json()) as Record<string, unknown>);
        return new Response(`clip ${spoken.length}`);
      }
      const form = await request.formData();
      listened.push({
        config: JSON.parse(form.get("config") as string),
        model: request.headers.get("X-AAI-Model"),
        audio: await (form.get("audio") as File).text(),
      });
      return Response.json({ text: transcripts[listened.length - 1] });
    });
    return { spoken, listened };
  }

  test("blocks the wrong date, fixes it, and keeps the exact clip that passed", async () => {
    const { spoken, listened } = provider([swapped, clean]);
    const callId = await start("agent_draft");
    await t.action(internal.audio.prepareClip, { callId });

    expect(spoken.map((s) => s.model_id)).toEqual(["assemblyai-tts-1-1", "assemblyai-tts-1-1"]);
    expect(spoken[0].text).toContain("05/01/2027");
    expect(spoken[1].text).toContain("the 5th of January 2027");
    expect(listened.map((l) => l.audio)).toEqual(["clip 1", "clip 2"]);
    expect(listened.map((l) => l.config)).toEqual([{ language_codes: ["en"] }, { language_codes: ["en"] }]);

    const { call } = await state(callId);
    expect(call.status).toBe("clip_ready");
    expect(await t.run(async (ctx) => (await ctx.storage.get(call.clipId!))!.text())).toBe("clip 2");
    const [shown] = await t.query(api.calls.list, { demoKey });
    expect(shown.fieldStatuses).toMatchObject({ drug: "verified", pickupDate: "fixed" });
  });

  test("a provider failure hands over and never leaves the call hanging", async () => {
    vi.stubGlobal("fetch", async () => new Response("bad key", { status: 401 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const callId = await start();
    await t.action(internal.audio.prepareClip, { callId });
    const { call, refills } = await state(callId);
    expect(call).toMatchObject({ status: "handed_over", handoffReason: "audio_unavailable" });
    expect(refills).toHaveLength(0);
  });

  test("a reply is decided from the server's own transcript, and its audio is not stored", async () => {
    const callId = await readyForReply();
    const files = () => t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length);
    const before = await files();
    provider(["Fifty."]);
    const audio = new TextEncoder().encode("caller audio").buffer;
    expect(
      await t.action(api.audio.sendReply, {
        callId,
        replyNumber: 0,
        audio,
        audioType: "audio/wav",
        liveText: "15",
      }),
    ).toBe("ask_again");
    expect(await files()).toBe(before);
  });
});

test("a call with no reply is handed over", async () => {
  const callId = await readyForReply();
  await t.mutation(internal.gate.noReply, { callId });
  expect((await state(callId)).call).toMatchObject({ status: "handed_over", handoffReason: "no_reply" });
});

test("opening a demo twice adds its four patients once, and old demos are removed", async () => {
  const key = "00000000-0000-4000-8000-000000000003";
  await t.mutation(api.demos.open, { key });
  await t.mutation(api.demos.open, { key });
  expect(await t.query(api.calls.prescriptions, { demoKey: key })).toHaveLength(4);
  expect(await t.mutation(internal.demos.removeOld, {})).toBe(0);
  vi.setSystemTime(Date.now() + 49 * 60 * 60 * 1000);
  expect(await t.mutation(internal.demos.removeOld, {})).toBeGreaterThan(0);
  expect(await t.query(api.calls.prescriptions, { demoKey: key })).toBeNull();
});
