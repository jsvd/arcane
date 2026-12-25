/** Writes and reads sound files, and says about one what ears would: how loud it is, how long, and whether something is broken. */

export const RATE = 32000;
/** 1 is the most that a file can hold. */
const FULL = 32767;

export function encodeWav(channels: readonly Float64Array[]): Buffer {
  const count = channels[0].length, block = channels.length * 2;
  const out = Buffer.alloc(44 + count * block);
  out.write("RIFF", 0); out.writeUInt32LE(36 + count * block, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(channels.length, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * block, 28); out.writeUInt16LE(block, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(count * block, 40);
  channels.forEach((values, c) => values.forEach((value, i) => { out.writeInt16LE(Math.max(-FULL, Math.min(FULL, Math.round(value * FULL))), 44 + i * block + c * 2); }));
  return out;
}

/** The only channel of a file that `encodeWav` made. */
export function decodeWav(file: Buffer): Float64Array {
  return Float64Array.from({ length: (file.length - 44) / 2 }, (_, i) => file.readInt16LE(44 + i * 2) / FULL);
}

export const toDb = (level: number): number => 20 * Math.log10(Math.max(1e-6, level));

export type Facts = Readonly<{
  seconds: number;
  /** The highest value, from 0 to 1. At 1 it is cut off, and rattles. */
  peak: number;
  /** How loud it seems: the loudest 50 milliseconds, in dB below the most that there can be. */
  loud: number;
  /** The same through the small speaker of a phone, which plays nothing below about 500 Hz. */
  phone: number;
  /** Milliseconds until it can be heard. More than 60 feels late after a key. */
  late: number;
  /** The last value. More than a little clicks. */
  end: number;
  /** The middle of the wave. Away from 0 it clicks at both ends. */
  middle: number;
  /** Middle of its pitches in Hz: 300 is dull, 3000 is bright. */
  bright: number;
}>;

/** The loudness of each 50 milliseconds, from 0 to 1. */
export function loudnessOf(values: Float64Array, seconds = 0.05): number[] {
  const size = Math.round(seconds * RATE);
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

export function measureSound(values: Float64Array): Facts {
  const peak = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const round = (value: number, digits: number): number => Number(value.toFixed(digits));
  // How quickly it changes against how large it is: that is the pitch of a tone, and the middle of a mixture.
  let change = 0, size = 0;
  for (let i = 1; i < values.length; i++) { change += (values[i] - values[i - 1]) ** 2; size += values[i] ** 2; }
  return {
    seconds: round(values.length / RATE, 2), peak: round(peak, 3), loud: round(toDb(Math.max(...loudnessOf(values))), 1),
    phone: round(toDb(Math.max(...loudnessOf(throughPhone(values)))), 1),
    late: Math.round((values.findIndex((value) => Math.abs(value) > peak * 0.1) / RATE) * 1000),
    end: round(Math.abs(values.at(-1)!), 3), middle: round(Math.abs(values.reduce((sum, value) => sum + value, 0) / values.length), 4),
    bright: Math.round((Math.sqrt(change / Math.max(size, 1e-9)) * RATE) / (2 * Math.PI)),
  };
}
