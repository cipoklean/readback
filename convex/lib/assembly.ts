import type { Locale } from "./fields";

export const SPEAK_MODEL = "assemblyai-tts-1-1";
export const LISTEN_MODEL = "universal-3-6-pro";
export const VOICES: Record<Locale, string> = { "en-US": "aai-selena", "en-GB": "aai-nancy" };
export const CALLER_VOICES: Record<Locale, string> = { "en-US": "aai-peter", "en-GB": "aai-hoyt" };

const MAX_WAIT_MS = 5_000;

export class ProviderError extends Error {
  constructor(
    readonly step: "speak" | "listen" | "token",
    readonly status: number,
    detail: string,
  ) {
    super(`AssemblyAI ${step} failed with ${status}: ${detail.slice(0, 200)}`);
  }
}

async function send(step: ProviderError["step"], url: string, init: () => RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init());
    if (response.ok) return response;
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 2) throw new ProviderError(step, response.status, await response.text());
    const wait = Number(response.headers.get("Retry-After") ?? 1) * 1000;
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait || 1000, MAX_WAIT_MS)));
  }
}

export async function speak(
  apiKey: string,
  text: string,
  voice: string,
): Promise<{ clip: Blob; ms: number }> {
  const started = Date.now();
  const response = await send("speak", "https://tts.us.assemblyai.com/v1/speech", () => ({
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: SPEAK_MODEL,
      voice_id: voice,
      language: "english",
      encoding: "mp3",
      stream: false,
    }),
  }));
  const clip = new Blob([await response.arrayBuffer()], { type: "audio/mpeg" });
  return { clip, ms: Date.now() - started };
}

export async function listen(apiKey: string, audio: Blob): Promise<{ heard: string; ms: number }> {
  const started = Date.now();
  const response = await send("listen", "https://sync.assemblyai.com/v1/transcribe", () => {
    const body = new FormData();
    body.append("config", JSON.stringify({ language_codes: ["en"] }));
    body.append("audio", audio, audio.type === "audio/mpeg" ? "clip.mp3" : "reply.wav");
    return { method: "POST", headers: { Authorization: apiKey, "X-AAI-Model": LISTEN_MODEL }, body };
  });
  const { text } = (await response.json()) as { text: string };
  return { heard: text.trim(), ms: Date.now() - started };
}

export async function mintListenToken(apiKey: string): Promise<string> {
  const response = await send("token", "https://token.us.assemblyai.com/v1/token", () => ({
    method: "POST",
    headers: { Authorization: apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      product: "streaming",
      expires_in_seconds: 60,
      max_session_duration_seconds: 120,
      access: {
        tts: { enabled: false },
        speech_to_speech: { enabled: false },
        llm_gateway: { enabled: false },
        sync: { enabled: false },
        dictation: { enabled: false },
      },
    }),
  }));
  return ((await response.json()) as { token: string }).token;
}
