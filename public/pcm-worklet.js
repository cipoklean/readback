class PcmWorklet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const inputRate = options.processorOptions?.inputSampleRate || sampleRate;
    this.ratio = inputRate / 16000;
    this.position = 0;
    this.output = new Int16Array(800);
    this.used = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input || input.length === 0) return true;
    let previous = this.previous || 0;
    for (let index = 0; index < input.length; index++) {
      this.position += 1;
      while (this.position >= this.ratio) {
        this.position -= this.ratio;
        const sample = previous + (input[index] - previous) * (1 - this.position / this.ratio);
        this.output[this.used++] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
        if (this.used === this.output.length) {
          this.port.postMessage(this.output.buffer, [this.output.buffer]);
          this.output = new Int16Array(800);
          this.used = 0;
        }
      }
      previous = input[index];
    }
    this.previous = previous;
    return true;
  }
}

registerProcessor("pcm-worklet", PcmWorklet);
