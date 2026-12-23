export class TurnAudioBuffer {
  private preRoll: ArrayBuffer[] = [];
  private preRollSamples = 0;
  private frames: ArrayBuffer[] = [];
  private sent = 0;
  private capturing = false;

  constructor(private readonly preRollSampleLimit: number) {}

  accept(frame: ArrayBuffer) {
    if (this.capturing) {
      this.frames.push(frame);
      return;
    }
    const samples = frame.byteLength / 2;
    if (samples >= this.preRollSampleLimit) {
      const keep = new Int16Array(this.preRollSampleLimit);
      keep.set(new Int16Array(frame).subarray(samples - this.preRollSampleLimit));
      this.preRoll = [keep.buffer];
      this.preRollSamples = this.preRollSampleLimit;
      return;
    }
    this.preRoll.push(frame);
    this.preRollSamples += samples;
    while (this.preRollSamples > this.preRollSampleLimit && this.preRoll.length > 1) {
      const first = this.preRoll.shift();
      this.preRollSamples -= first ? first.byteLength / 2 : 0;
    }
  }

  begin() {
    this.frames = [...this.preRoll];
    this.preRoll = [];
    this.preRollSamples = 0;
    this.sent = 0;
    this.capturing = true;
  }

  resetTurn() {
    this.frames = [];
    this.sent = 0;
    this.capturing = false;
  }

  unsent() {
    return this.frames.slice(this.sent);
  }

  markSent(count: number) {
    this.sent += count;
  }

  finish() {
    const out = [...this.frames];
    this.frames = [];
    this.preRoll = [];
    this.preRollSamples = 0;
    this.sent = 0;
    this.capturing = false;
    return out;
  }
}
