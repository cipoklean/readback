import { listen, speak, VOICES } from "./assembly";
import { checkReadback, type CheckResult } from "./check";
import type { Locale, RefillFields } from "./fields";
import { buildReadback, type Levels } from "./wording";

export type ClipAttempt = {
  levels: Levels;
  text: string;
  heard: string;
  clip: Blob;
  result: CheckResult;
  speakMs: number;
  listenMs: number;
};

export async function tryClip(
  apiKey: string,
  fields: RefillFields,
  locale: Locale,
  levels: Levels,
): Promise<ClipAttempt> {
  const text = buildReadback(fields, locale, levels);
  const { clip, ms: speakMs } = await speak(apiKey, text, VOICES[locale]);
  const { heard, ms: listenMs } = await listen(apiKey, clip);
  return { levels, text, heard, clip, result: checkReadback(fields, heard), speakMs, listenMs };
}
