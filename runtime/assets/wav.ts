/** Reads and writes sound files without compression (WAV, 16 bits), and says about one what ears would. */
import { RATE } from "./wave.ts";

/** 1 is the most that a file can hold. */
const FULL = 32767;

export function encodeWav(channels: readonly Float64Array[]): Uint8Array {
  const count = channels[0].length, block = channels.length * 2;
  const bytes = new Uint8Array(44 + count * block), view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i); };
  text(0, "RIFF"); view.setUint32(4, 36 + count * block, true);
  text(8, "WAVEfmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, channels.length, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * block, true);
  view.setUint16(32, block, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, count * block, true);
  channels.forEach((values, c) => values.forEach((value, i) => view.setInt16(44 + i * block + c * 2, Math.max(-FULL, Math.min(FULL, Math.round(value * FULL))), true)));
  return bytes;
}

/** Any WAV file with 16 bits, or null for another kind of file. Several channels become one. */
export function decodeWav(bytes: Uint8Array): { rate: number; values: Float64Array } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 44 || text(0) !== "RIFF" || text(8) !== "WAVE") return null;
  let channels = 0, rate = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true), start = at + 8;
    if (text(at) === "fmt ") {
      if (view.getUint16(start, true) !== 1 || view.getUint16(start + 14, true) !== 16) return null;
      channels = view.getUint16(start + 2, true);
      rate = view.getUint32(start + 4, true);
    } else if (text(at) === "data" && channels > 0) {
      const count = Math.floor(Math.min(size, bytes.length - start) / (2 * channels));
      const values = Float64Array.from({ length: count }, (_, i) => {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += view.getInt16(start + (i * channels + c) * 2, true);
        return sum / channels / FULL;
      });
      return { rate, values };
    }
    at = start + size + (size % 2);
  }
  return null;
}

export const toDb = (level: number): number => 20 * Math.log10(Math.max(1e-6, level));

export type SoundFacts = Readonly<{
  seconds: number;
  /** How loud it seems: the loudest 50 milliseconds, in dB below the most that a file can hold. */
  loud: number;
  /** The same through the small speaker of a phone, which plays nothing below about 500 Hz. */
  phone: number;
  /** Milliseconds until it can be heard. */
  late: number;
  /** Middle of its pitches in Hz: 300 is dull, 3000 is bright. */
  bright: number;
}>;

/** How loud each 50 milliseconds are, from 0 to 1. */
export function loudnessOf(values: Float64Array, seconds = 0.05, rate = RATE): number[] {
  const size = Math.round(seconds * rate);
  return Array.from({ length: Math.max(1, Math.ceil(values.length / size)) }, (_, i) => {
    const part = values.subarray(i * size, (i + 1) * size);
    return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / size);
  });
}

/** What is left of a sound on a phone: two filters that let only what is above 500 Hz through. */
function throughPhone(values: Float64Array): Float64Array {
  const keep = Math.exp((-2 * Math.PI * 500) / RATE);
  const filter = (input: Float64Array): Float64Array => { let y = 0, before = 0; return input.map((x) => { y = keep * (y + x - before); before = x; return y; }); };
  return filter(filter(values));
}

export function measure(values: Float64Array): SoundFacts {
  const peak = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const round = (value: number, digits: number): number => Number(value.toFixed(digits));
  // How quickly it changes against how large it is: that is the pitch of a tone, and the middle of a mixture
  let change = 0, size = 0;
  for (let i = 1; i < values.length; i++) { change += (values[i] - values[i - 1]) ** 2; size += values[i] ** 2; }
  return {
    seconds: round(values.length / RATE, 2),
    loud: round(toDb(Math.max(...loudnessOf(values))), 1),
    phone: round(toDb(Math.max(...loudnessOf(throughPhone(values)))), 1),
    late: Math.round((values.findIndex((value) => Math.abs(value) > peak * 0.1) / RATE) * 1000),
    bright: Math.round((Math.sqrt(change / Math.max(size, 1e-9)) * RATE) / (2 * Math.PI)),
  };
}
