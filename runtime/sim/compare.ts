import type { World } from "./types.ts";

/** Where two values first differ. A missing field reads as `undefined`. */
export type Difference = Readonly<{
  /** For example `state.units[0].hp`. */
  path: string;
  expected: unknown;
  actual: unknown;
}>;

type Values = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Values => typeof value === "object" && value !== null;

// Two values are equal here when no rule can tell them apart by reading them. So 0 and -0 differ.
// Key order, sharing and fields that are `undefined` do not count.
function difference(expected: unknown, actual: unknown, path: string): Difference | null {
  if (Object.is(expected, actual)) return null;
  if (!isObject(expected) || !isObject(actual) || Array.isArray(expected) !== Array.isArray(actual)) {
    return { path, expected, actual };
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
      const found = difference(expected[i], actual[i], `${path}[${i}]`);
      if (found) return found;
    }
    return difference(expected.length, actual.length, `${path}.length`);
  }
  for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    const at = /^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
    const found = difference(expected[key], actual[key], path + at);
    if (found) return found;
  }
  return null;
}

/** Return the first difference between two worlds, or null. The state comes before the random cursor. */
export function _worldDifference(expected: World<unknown>, actual: World<unknown>): Difference | null {
  return difference(expected.state, actual.state, "state") ??
    difference(expected.rng, actual.rng, "rng") ??
    difference(expected.tick, actual.tick, "tick");
}

const TAGS = { array: 1, record: 2, object: 3, number: 4, string: 5, boolean: 6, null: 7, undefined: 8 };
const float = new Float64Array(1);
const words = new Uint32Array(float.buffer);
const known = new WeakMap<object, number>();

// A hash of what `difference` compares, as a whole number below 2^53. The hash of a frozen object is
// kept, so the cost follows what a tick changed.
function hash(object: Values | readonly unknown[]): number {
  const kept = known.get(object);
  if (kept !== undefined) return kept;
  let a = 0x9e3779b9;
  let b = 0x85ebca6b;
  let settled = Object.isFrozen(object);

  function mix(word: number): void {
    a = Math.imul(a ^ word, 0x2c1b3c6d);
    a ^= a >>> 15;
    b = Math.imul(b ^ word, 0x297a2d39);
    b ^= b >>> 13;
  }
  function mixNumber(value: number): void {
    float[0] = value;
    mix(words[0]);
    mix(words[1]);
  }
  function mixString(text: string): void {
    mix(text.length);
    for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
  }
  function mixValue(value: unknown): void {
    mix(TAGS[value === null ? "null" : typeof value as keyof typeof TAGS]);
    if (typeof value === "number") mixNumber(value);
    else if (typeof value === "string") mixString(value);
    else if (typeof value === "boolean") mix(value ? 1 : 0);
    else if (isObject(value)) {
      mixNumber(hash(value));
      settled &&= known.has(value);
    }
  }

  if (Array.isArray(object)) {
    mix(TAGS.array);
    mix(object.length);
    object.forEach(mixValue);
  } else {
    mix(TAGS.record);
    const record = object as Values;
    for (const key of Object.keys(record).sort()) {
      if (record[key] === undefined) continue;
      mixString(key);
      mixValue(record[key]);
    }
  }
  const result = (b >>> 11) * 2 ** 32 + (a >>> 0);
  if (settled) known.set(object, result);
  return result;
}

/** A short name for everything in a world. Equal worlds have equal hashes in every host. */
export function _hashWorld({ state, rng, tick }: World<unknown>): string {
  return hash({ state, rng, tick }).toString(16).padStart(14, "0");
}
