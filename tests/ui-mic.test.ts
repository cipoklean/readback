import { describe, expect, it } from "vitest";
import { TurnAudioBuffer } from "../src/lib/turnBuffer";

function frame(first: number, samples = 800) {
  const pcm = new Int16Array(samples);
  pcm.fill(first);
  return pcm.buffer;
}

function firstSample(frameBuffer: ArrayBuffer) {
  return new Int16Array(frameBuffer)[0];
}

describe("TurnAudioBuffer", () => {
  it("keeps a backlog while the socket is closed and prepends rolling pre-roll", () => {
    const buffer = new TurnAudioBuffer(1600);
    buffer.accept(frame(1));
    buffer.accept(frame(2));
    buffer.begin();
    buffer.accept(frame(3));
    buffer.accept(frame(4));

    expect(buffer.unsent().map(firstSample)).toEqual([1, 2, 3, 4]);
    buffer.markSent(2);
    expect(buffer.unsent().map(firstSample)).toEqual([3, 4]);
  });

  it("rolls pre-roll at 400 ms and clears every buffered turn", () => {
    const buffer = new TurnAudioBuffer(1600);
    buffer.accept(frame(1));
    buffer.accept(frame(2));
    buffer.accept(frame(3));
    buffer.begin();

    expect(buffer.unsent().map(firstSample)).toEqual([2, 3]);
    const finished = buffer.finish();
    expect(finished.map(firstSample)).toEqual([2, 3]);
    expect(buffer.unsent()).toEqual([]);

    buffer.accept(frame(4));
    buffer.begin();
    expect(buffer.unsent().map(firstSample)).toEqual([4]);
  });
});
