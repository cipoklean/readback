import { readFile, writeFile } from "node:fs/promises";
import { checkReadback } from "../convex/lib/check";
import type { RefillFields } from "../convex/lib/fields";
import data from "../tests/cases.json";
import type { Results } from "./results";

type SecondListener = { model: string; transcripts: Record<string, string> };

const prescriptions = data.prescriptions as Record<string, RefillFields>;
const of = (part: number, whole: number) => `${part} of ${whole}`;
const count = <T>(items: T[], test: (item: T) => boolean) => items.filter(test).length;
const cell = (text: string) => text.replaceAll("|", "\\|");

export async function writeReport(results: Results, secondJson: string | null) {
  const { cases, replies, refills, runs, when } = results;
  const last = (r: (typeof refills)[number]) => r.attempts.at(-1)!;
  const locales = ["en-GB", "en-US"] as const;
  const names = { "en-GB": "UK callers", "en-US": "US callers" };

  const refillRows = [...locales, null].map((locale) => {
    const rows = refills.filter((r) => !locale || r.locale === locale);
    const raw = of(
      count(rows, (r) => r.raw.passed),
      rows.length,
    );
    const gated = of(
      count(rows, (r) => last(r).passed),
      rows.length,
    );
    const label = locale ? names[locale] : "**All**";
    return `| ${label} | ${raw} | ${gated} | ${count(rows, (r) => r.attempts.length > 1)} |`;
  });

  const rawFailures = new Map<string, number>();
  for (const { raw } of refills) {
    for (const { field, reason } of raw.failed) {
      const key = `${field}: ${reason?.replaceAll("_", " ")}`;
      rawFailures.set(key, (rawFailures.get(key) ?? 0) + 1);
    }
  }
  const times = refills.flatMap((r) => r.attempts.map((a) => a.ms)).sort((a, b) => a - b);
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

  const second = secondJson ? (JSON.parse(secondJson) as SecondListener) : null;
  const agrees = (id: string, file: string) =>
    checkReadback(prescriptions[id], second!.transcripts[file] ?? "").passed;
  const heardTwice = refills.filter((r) => second?.transcripts[r.raw.file] !== undefined);
  const secondFailures = (clip: (r: (typeof refills)[number]) => string) => {
    const fields = heardTwice.flatMap((r) =>
      checkReadback(prescriptions[r.id], second!.transcripts[clip(r)]).fields.filter((f) => !f.ok),
    );
    const names = [...new Set(fields.map((f) => f.field))];
    return names.map((name) => `${name} ${count(fields, (f) => f.field === name)}`).join(", ") || "none";
  };
  const disagreements = second
    ? heardTwice
        .filter((r) => last(r).passed && !agrees(r.id, last(r).file))
        .map((r) => {
          const heard = second.transcripts[last(r).file] ?? "";
          const failed = checkReadback(prescriptions[r.id], heard).fields.filter((f) => !f.ok);
          const why = failed.map((f) => `${f.field} (${f.heard ?? "not heard"})`).join(", ");
          return `| ${r.id}, ${r.locale}, run ${r.run} | ${why} | ${cell(heard)} |`;
        })
    : [];

  const groups = [...new Set(cases.map((c) => c.group))];
  const caseRows = [...groups, null].map((group) => {
    const rows = cases.filter((c) => group === null || c.group === group);
    const raw = of(
      count(rows, (c) => c.shouldPass),
      rows.length,
    );
    return `| ${group ?? "**All**"} | ${raw} | ${of(
      count(rows, (c) => c.right),
      rows.length,
    )} |`;
  });
  const misses = cases
    .filter((c) => !c.right)
    .map((c) => `| ${c.id} | ${cell(c.said)} | ${cell(c.heard)} | ${c.want} | ${c.got} |`);

  const lines = [
    "# Results",
    "",
    `Run ${when.slice(0, 16).replace("T", " ")} UTC with real audio. Voice: \`${results.speakModel}\`. ` +
      `Listener: \`${results.listenModel}\`, with no hints about what to expect.`,
    "Every transcript is in [`results/live.json`](results/live.json). Rerun with `npm run results`.",
    "",
    "## Read-back clips: does the caller hear the stored details?",
    "",
    `${Object.keys(prescriptions).length} prescriptions, for UK and US callers, ${runs} runs each. "Raw" is the agent's own sentence, ` +
      'played as it comes. "Readback" is the clip the gate released. A clip counts only if all seven fields were heard correctly.',
    "",
    "| | Raw | Readback | Needed a retry |",
    "|---|---|---|---|",
    ...refillRows,
    "",
    "What went wrong in the raw clips:",
    "",
    ...[...rawFailures].sort((a, b) => b[1] - a[1]).map(([reason, n]) => `- ${reason}: ${n}`),
    "",
    `Speaking and checking one Readback clip took ${seconds(times[Math.floor(times.length / 2)])} at the median and ` +
      `${seconds(times[Math.floor(times.length * 0.9)])} at the 90th percentile.`,
    "",
    ...(second
      ? [
          "### A second listener",
          "",
          "The gate releases a clip because its own listener heard the right values, so its pass rate alone proves little. " +
            `These are the first run's ${heardTwice.length} raw and ${heardTwice.length} released clips, transcribed afterwards by a different company's model (${second.model}) and put through the same field check:`,
          "",
          "| | Raw | Readback |",
          "|---|---|---|",
          `| All seven fields heard correctly | ${of(
            count(heardTwice, (r) => agrees(r.id, r.raw.file)),
            heardTwice.length,
          )} | ` +
            `${of(
              count(heardTwice, (r) => last(r).passed && agrees(r.id, last(r).file)),
              count(heardTwice, (r) => last(r).passed),
            )} |`,
          "",
          `Fields it heard differently in raw clips: ${secondFailures((r) => r.raw.file)}. In released clips: ` +
            `${secondFailures((r) => last(r).file)}. Its drug misses are misspellings of the right name. A released clip also spells ` +
            "the name out, so those letters usually settle it.",
          "",
          ...(disagreements.length
            ? [
                "Released clips the second listener heard differently:",
                "",
                "| Clip | Field | Transcript |",
                "|---|---|---|",
                ...disagreements,
                "",
              ]
            : []),
        ]
      : []),
    `## ${cases.length} scored cases, spoken aloud`,
    "",
    "Each line in [`tests/cases.json`](tests/cases.json) was spoken, transcribed and judged: wrong clips that must be blocked, right ones " +
      'that must pass, and caller replies. "Raw" is an agent with no gate, which plays every clip and takes every reply as a yes, so it is ' +
      "right only when nothing is wrong.",
    "",
    "| Group | Raw | Readback |",
    "|---|---|---|",
    ...caseRows,
    "",
    ...(misses.length
      ? [
          "Cases Readback got wrong:",
          "",
          "| Case | Said | Heard | Should be | Was |",
          "|---|---|---|---|---|",
          ...misses,
          "",
        ]
      : []),
    `## ${replies.length} fresh replies`,
    "",
    "Written after the reply check was finished, spoken by three other voices, and not used to tune it.",
    "",
    `- Right decision: ${of(
      count(replies, (r) => r.want === r.got),
      replies.length,
    )}`,
    `- Wrong or missing strength accepted: ${of(
      count(replies, (r) => r.want !== "match" && r.got === "match"),
      count(replies, (r) => r.want !== "match"),
    )}`,
    `- Right strength not accepted: ${of(
      count(replies, (r) => r.want === "match" && r.got !== "match"),
      count(replies, (r) => r.want === "match"),
    )}`,
    "",
    ...(replies.some((r) => r.want !== r.got)
      ? [
          "| Stored | Said | Heard | Should be | Was |",
          "|---|---|---|---|---|",
          ...replies
            .filter((r) => r.want !== r.got)
            .map((r) => `| ${r.stored} | ${cell(r.said)} | ${cell(r.heard)} | ${r.want} | ${r.got} |`),
          "",
        ]
      : []),
    "## Bugs these runs found",
    "",
    '- The first run on 23 December scored 38 of 39 cases. "Two, five." was transcribed as "2, 5." and read as two numbers. ' +
      "The parser was fixed and everything was run again.",
    '- The second listener heard "two five milligrams" as 2.5 milligrams in 3 of 16 released clips. The gate had passed them, because ' +
      'its own listener heard 25. The read-back now says the full number first: "25 milligrams. Digit by digit, that\'s two, five."',
    '- A correct 12.5 mg clip was refused because its digits were transcribed as "1, 2.5". The check now reads those digits together.',
    "",
    "## What this doesn't show",
    "",
    "- Most of these pickup dates can be read in either order (day 12 or lower), because that is the case being tested. " +
      "About a third of the days in a year are like that, so the raw UK failure rate here is higher than it would be on random dates.",
    "- The voices and callers are synthetic and the audio is clean. Phone lines, accents and background noise will do worse.",
    "- A verified clip means a model heard the right values. It doesn't prove that every person will.",
    "",
  ];
  await writeFile("RESULTS.md", lines.join("\n"));
  console.log(lines.slice(4, 60).join("\n"));
}

if (process.argv[1]?.endsWith("report.ts")) {
  const results = JSON.parse(await readFile("results/live.json", "utf8")) as Results;
  await writeReport(results, await readFile("results/second-listener.json", "utf8").catch(() => null));
}
