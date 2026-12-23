import { pcmToWav } from "./wav";

export class PlaybackInterrupted extends Error {
  constructor() {
    super("Audio playback interrupted.");
  }
}

export class PlaybackStalled extends Error {
  constructor() {
    super("Audio playback stalled.");
  }
}

export type PlayerSnapshot = {
  url: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
};

type AudioFactory = () => HTMLAudioElement;

let silentUrl: string | null = null;

function unlockUrl() {
  if (!silentUrl) {
    const silence = new Int16Array(4000);
    silentUrl = URL.createObjectURL(new Blob([pcmToWav(silence, 16000)], { type: "audio/wav" }));
  }
  return silentUrl;
}

function sameSnapshot(a: PlayerSnapshot, b: PlayerSnapshot) {
  return a.url === b.url && a.playing === b.playing && Math.abs(a.currentTime - b.currentTime) < 0.05 && a.duration === b.duration;
}

export class SharedPlayer {
  private element: HTMLAudioElement | null = null;
  private currentToken = 0;
  private cancelPlayback: (() => void) | null = null;
  private activeUrl: string | null = null;
  private intentionalPause = false;
  private snapshot: PlayerSnapshot = { url: null, playing: false, currentTime: 0, duration: 0 };
  private readonly listeners = new Set<() => void>();

  constructor(private readonly factory: AudioFactory = () => new Audio()) {}

  private audio() {
    if (!this.element) {
      this.element = this.factory();
      this.element.preload = "auto";
      for (const event of ["play", "pause", "ended", "error", "timeupdate", "durationchange", "loadedmetadata"]) {
        this.element.addEventListener(event, () => this.updateSnapshot());
      }
    }
    return this.element;
  }

  private updateSnapshot() {
    const audio = this.element;
    if (!audio) return;
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const next = {
      url: this.activeUrl,
      playing: !audio.paused && !audio.ended,
      currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      duration,
    };
    if (sameSnapshot(this.snapshot, next)) return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  unlock() {
    const audio = this.audio();
    this.stop();
    const token = ++this.currentToken;
    this.activeUrl = unlockUrl();
    audio.src = this.activeUrl;
    try {
      audio.currentTime = 0;
    } catch {
      // Some browsers do not allow seeking before metadata; the clip is silent either way.
    }
    this.updateSnapshot();
    let play: Promise<void> | undefined;
    try {
      play = audio.play();
    } catch {
      return Promise.resolve();
    }
    return (play ?? Promise.resolve()).catch(() => undefined).finally(() => {
      if (token === this.currentToken) this.updateSnapshot();
    });
  }

  stop() {
    const cancel = this.cancelPlayback;
    this.cancelPlayback = null;
    cancel?.();
    this.currentToken += 1;
    this.intentionalPause = false;
    if (this.element) this.element.pause();
    this.updateSnapshot();
  }

  pause() {
    if (!this.element || this.element.paused) return;
    this.intentionalPause = true;
    this.element.pause();
    this.updateSnapshot();
  }

  async resume() {
    if (!this.element) throw new Error("There is no audio to resume.");
    this.intentionalPause = false;
    await this.element.play();
    this.updateSnapshot();
  }

  async playUrl(url: string) {
    const audio = this.audio();
    this.stop();
    const token = ++this.currentToken;
    this.activeUrl = url;
    this.intentionalPause = false;
    audio.src = url;
    try {
      audio.currentTime = 0;
    } catch {
      // A browser that has not read metadata yet will start the source at zero.
    }
    this.updateSnapshot();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let lastTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      let lastAdvance = Date.now();
      const finish = (error?: Error) => {
        if (settled || token !== this.currentToken) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve();
      };
      const ended = () => finish();
      const failed = () => finish(new Error("Audio playback failed."));
      const paused = () => {
        if (audio.paused && !this.intentionalPause && !audio.ended) finish(new Error("Audio playback paused before it ended."));
      };
      const cleanup = () => {
        clearInterval(interval);
        audio.removeEventListener("ended", ended);
        audio.removeEventListener("error", failed);
        audio.removeEventListener("pause", paused);
        if (token === this.currentToken) this.cancelPlayback = null;
      };

      audio.addEventListener("ended", ended);
      audio.addEventListener("error", failed);
      audio.addEventListener("pause", paused);
      this.cancelPlayback = () => finish(new PlaybackInterrupted());
      const interval = setInterval(() => {
        if (token !== this.currentToken) return;
        const now = Date.now();
        const time = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        if (this.intentionalPause) {
          lastAdvance = now;
        } else if (time > lastTime + 0.02) {
          lastTime = time;
          lastAdvance = now;
        } else if (now - lastAdvance >= 5000) {
          finish(new PlaybackStalled());
        }
        this.updateSnapshot();
      }, 250);

      let play: Promise<void> | undefined;
      try {
        play = audio.play();
      } catch (cause) {
        finish(cause as Error);
        return;
      }
      play.then(
        () => this.updateSnapshot(),
        (cause) => finish(cause as Error),
      );
    });
  }

  async playBuffer(buffer: ArrayBuffer, type: string) {
    const url = URL.createObjectURL(new Blob([buffer], { type }));
    try {
      await this.playUrl(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export const player = new SharedPlayer();
