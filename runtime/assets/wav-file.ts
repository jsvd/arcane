/** @internal Writes the bytes of a sound file. Apart from wav.ts, because games use it too. */

/** The most that a file with 16 bits can hold. */
export const FULL = 32767;

/** A WAV file with 16 bits. Every channel has as many values, from -1 to 1. What is beyond is cut off. */
export function wavFile(channels: readonly (Float32Array | Float64Array)[], rate: number): Uint8Array {
  const count = channels[0].length, block = channels.length * 2;
  const bytes = new Uint8Array(44 + count * block), view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i); };
  text(0, "RIFF"); view.setUint32(4, 36 + count * block, true);
  text(8, "WAVEfmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, channels.length, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * block, true);
  view.setUint16(32, block, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, count * block, true);
  channels.forEach((values, c) => {
    for (let i = 0; i < count; i++) {
      view.setInt16(44 + i * block + c * 2, Math.max(-FULL, Math.min(FULL, Math.round(values[i] * FULL))), true);
    }
  });
  return bytes;
}
