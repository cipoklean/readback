import { afterEach, describe, expect, it, vi } from "vitest";
import { PlaybackInterrupted, PlaybackStalled, SharedPlayer } from "../src/lib/audioPlayer";

type Listener = () => void;

class FakeAudioElement {
  src = "";
  preload = "";
  currentTime = 0;
  duration = 20;
  paused = true;
  ended = false;
  playResult: Promise<void> = Promise.resolve();
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(event: string, listener: Listener) {
    const listeners = this.listeners.get(event) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(event, listeners);
  }

  removeEventListener(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
  }

  dispatch(event: string) {
    for (const listener of this.listeners.get(event) ?? []) listener();
  }

  play() {
    this.paused = false;
    this.ended = false;
    this.dispatch("play");
    return this.playResult;
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.dispatch("pause");
  }

  finish() {
    this.paused = true;
    this.ended = true;
    this.dispatch("ended");
  }
}

function fakeElement() {
  return new FakeAudioElement() as unknown as HTMLAudioElement & { __fake: FakeAudioElement };
}

function unwrap(element: HTMLAudioElement & { __fake: FakeAudioElement }) {
  return element as unknown as FakeAudioElement;
}

describe("SharedPlayer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects with PlaybackStalled when the time never advances", async () => {
    vi.useFakeTimers();
    const element = fakeElement();
    const fake = unwrap(element);
    fake.playResult = new Promise<void>(() => undefined);
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    const outcome = expect(playback).rejects.toBeInstanceOf(PlaybackStalled);
    await vi.advanceTimersByTimeAsync(5000);
    await outcome;
  });

  it("keeps the original play() rejection", async () => {
    const element = fakeElement();
    const fake = unwrap(element);
    const blocked = new DOMException("Autoplay was blocked", "NotAllowedError");
    fake.playResult = Promise.reject(blocked);
    const player = new SharedPlayer(() => element);
    await expect(player.playUrl("https://example.com/clip.mp3")).rejects.toBe(blocked);
  });

  it("rejects an unexpected pause before the clip ends", async () => {
    const element = fakeElement();
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    const outcome = expect(playback).rejects.toThrow("paused before it ended");
    unwrap(element).pause();
    await outcome;
  });

  it("ignores a late pause event left over from the previous clip", async () => {
    const element = fakeElement();
    const fake = unwrap(element);
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    fake.dispatch("pause");
    fake.finish();
    await expect(playback).resolves.toBeUndefined();
  });

  it("does not reject or stall after an intentional pause", async () => {
    vi.useFakeTimers();
    const element = fakeElement();
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    let rejected = false;
    playback.catch(() => {
      rejected = true;
    });
    player.pause();
    await vi.advanceTimersByTimeAsync(6000);
    expect(rejected).toBe(false);
    const outcome = expect(playback).rejects.toBeInstanceOf(PlaybackInterrupted);
    player.stop();
    await outcome;
  });

  it("rejects with PlaybackInterrupted when stop interrupts playback", async () => {
    const element = fakeElement();
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    const outcome = expect(playback).rejects.toBeInstanceOf(PlaybackInterrupted);
    player.stop();
    await outcome;
  });

  it("resolves at ended and exposes progress through the snapshot", async () => {
    const element = fakeElement();
    const fake = unwrap(element);
    const player = new SharedPlayer(() => element);
    const playback = player.playUrl("https://example.com/clip.mp3");
    fake.currentTime = 7;
    fake.dispatch("timeupdate");
    expect(player.getSnapshot()).toMatchObject({ url: "https://example.com/clip.mp3", playing: true, currentTime: 7, duration: 20 });
    fake.finish();
    await playback;
  });
});
