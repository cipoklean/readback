export function concatenatePcm(chunks: ArrayBuffer[], maxSamples: number) {
  const sizes = chunks.map((chunk) => chunk.byteLength / 2);
  let total = sizes.reduce((sum, size) => sum + size, 0);
  let drop = Math.max(0, total - maxSamples);
  const out = new Int16Array(Math.min(total, maxSamples));
  let offset = 0;
  chunks.forEach((chunk) => {
    const source = new Int16Array(chunk);
    let start = 0;
    if (drop > 0) {
      const dropping = Math.min(drop, source.length);
      start = dropping;
      drop -= dropping;
    }
    if (start < source.length) {
      out.set(source.subarray(start), offset);
      offset += source.length - start;
    }
  });
  total = out.length;
  return out.subarray(0, total);
}

export function pcmToWav(pcm: Int16Array, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  return buffer;
}
