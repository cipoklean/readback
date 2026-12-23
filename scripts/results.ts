import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { LISTEN_MODEL, SPEAK_MODEL, VOICES } from "../convex/lib/assembly";
import { checkReadback } from "../convex/lib/check";
import type { FieldResult, Locale, RefillFields, Unit } from "../convex/lib/fields";
import { checkStrengthReply } from "../convex/lib/reply";
import data from "../tests/cases.json";
import freshReplies from "../tests/fresh-replies.json";
import { writeReport } from "./report";

const RUNS = Number(process.env.RUNS ?? 3);
const CLIPS = "results/clips";
const BATCH_GAP_MS = 28_000; // the voice service allows 50 requests a minute
const exec = promisify(execFile);

async function convexRun<T>(name: string, args: object): Promise<T> {
  const { stdout } = await exec("npx", ["convex", "run", name, JSON.stringify(args)], { maxBuffer: 1 << 26 });
  return JSON.parse(stdout || "null") as T;
}

async function inBatches<T, R>(items: T[], size: number, run: (batch: T[]) => Promise<R[]>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    results.push(...(await run(batch).catch(() => sleep(60_000).then(() => run(batch)))));
    await sleep(BATCH_GAP_MS);
    console.log(`${Math.min(i + size, items.length)}/${items.length}`);
  }
  return results;
}

type Clip = {
  text: string;
  heard: string;
  passed: boolean;
  failed: FieldResult[];
  ms: number;
  clipId: string;
  clipUrl: string;
};
const prescriptions = data.prescriptions as Record<string, RefillFields>;

async function speakCases() {
  const lines = data.cases.map((c) => ({ text: c.heard ?? c.reply, voice: VOICES["en-US"] }));
  const heard = await inBatches(lines, 13, (batch) =>
    convexRun<string[]>("bench:roundTrip", { lines: batch }),
  );
  return data.cases.map((c, i) => {
    const fields = prescriptions[c.prescription];
    const row = { id: c.id, kind: c.kind, group: c.group, said: lines[i].text, heard: heard[i] };
    if (c.kind === "reply") {
      const got = checkStrengthReply(fields, heard[i]).outcome;
      return { ...row, want: c.expect!, got, right: got === c.expect, shouldPass: c.expect === "match" };
    }
    const failed = checkReadback({ ...fields, phone: c.phone }, heard[i])
      .fields.filter((f) => !f.ok)
      .map((f) => f.field);
    const [want, got] = [c.expectFailed!, failed].map((names) => names.join(", ") || "pass");
    return { ...row, want, got, right: want === got, shouldPass: want === "pass" };
  });
}

async function speakFreshReplies() {
  const lines = freshReplies.map(({ say, voice }) => ({ text: say, voice }));
  const heard = await inBatches(lines, 16, (batch) =>
    convexRun<string[]>("bench:roundTrip", { lines: batch }),
  );
  return freshReplies.map(({ strength, unit, say, expect }, i) => {
    const got = checkStrengthReply({ strength, unit: unit as Unit }, heard[i]).outcome;
    return { stored: `${strength} ${unit}`, said: say, heard: heard[i], want: expect, got };
  });
}

async function speakRefills() {
  const items = Array.from({ length: RUNS }, (_, run) =>
    (["en-GB", "en-US"] as Locale[]).flatMap((locale) =>
      Object.entries(prescriptions).map(([id, fields]) => ({ id, run: run + 1, locale, fields })),
    ),
  ).flat();
  const spoken = await inBatches(items, 8, (batch) =>
    convexRun<{ raw: Clip; attempts: Clip[] }[]>("bench:refills", {
      items: batch.map(({ fields, locale }) => ({ fields, locale })),
    }),
  );
  await mkdir(CLIPS, { recursive: true });
  const rows = [];
  for (const [i, { id, run, locale }] of items.entries()) {
    const { raw, attempts } = spoken[i];
    const save = async (clip: Clip, name: string) => {
      const file = `${CLIPS}/${id}-${locale}-${run}-${name}.mp3`;
      await writeFile(file, Buffer.from(await (await fetch(clip.clipUrl)).arrayBuffer()));
      const { text, heard, passed, failed, ms } = clip;
      return { text, heard, passed, failed, ms, file };
    };
    rows.push({
      id,
      run,
      locale,
      raw: await save(raw, "raw"),
      attempts: await Promise.all(attempts.map((clip, n) => save(clip, `readback-${n + 1}`))),
    });
  }
  const clipIds = spoken.flatMap(({ raw, attempts }) => [raw, ...attempts].map((clip) => clip.clipId));
  return { rows, clipIds };
}

const cases = await speakCases();
const replies = await speakFreshReplies();
const { rows: refills, clipIds } = await speakRefills();
const results = {
  when: new Date().toISOString(),
  speakModel: SPEAK_MODEL,
  listenModel: LISTEN_MODEL,
  voices: VOICES,
  runs: RUNS,
  cases,
  replies,
  refills,
};
export type Results = typeof results;
await writeFile("results/live.json", `${JSON.stringify(results, null, 2)}\n`);
await convexRun("bench:discard", { clipIds });
await writeReport(results, await readFile("results/second-listener.json", "utf8").catch(() => null));
