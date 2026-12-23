const silent =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YQAAAAA=";

export class PlaybackInterrupted extends Error {
  constructor() {
    super("Audio playback interrupted.");
  }
}

class SharedPlayer {
  private element: HTMLAudioElement | null = null;
  private currentToken = 0;
  private cancelPlayback: (() => void) | null = null;

  private audio() {
    if (!this.element) {
      this.element = new Audio();
      this.element.preload = "auto";
    }
    return this.element;
  }

  unlock() {
    const audio = this.audio();
    audio.src = silent;
    audio.volume = 0;
    const play = audio.play();
    return (play ?? Promise.resolve()).catch(() => undefined).finally(() => {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = 1;
      audio.removeAttribute("src");
      audio.load();
    });
  }

  stop() {
    this.currentToken += 1;
    const cancel = this.cancelPlayback;
    this.cancelPlayback = null;
    const audio = this.audio();
    audio.pause();
    cancel?.();
  }

  async playUrl(url: string) {
    const audio = this.audio();
    this.stop();
    const token = ++this.currentToken;
    audio.pause();
    audio.src = url;
    audio.currentTime = 0;

    let cleanup: () => void = () => {};
    const finished = new Promise<void>((resolve, reject) => {
      const done = () => {
        if (token === this.currentToken) resolve();
      };
      const failed = () => {
        if (token === this.currentToken) reject(new Error("Audio playback failed."));
      };
      cleanup = () => {
        audio.removeEventListener("ended", done);
        audio.removeEventListener("error", failed);
      };
      audio.addEventListener("ended", done, { once: true });
      audio.addEventListener("error", failed, { once: true });
      this.cancelPlayback = () => reject(new PlaybackInterrupted());
    });

    finished.catch(() => undefined);
    try {
      await audio.play();
      await finished;
    } finally {
      cleanup();
      if (token === this.currentToken) this.cancelPlayback = null;
    }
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
