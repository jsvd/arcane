/**
 * How bodies moved in nine scenes on 26 December 2026, as hashes of every number of every tick. The physics in Rust, calculated
 * with 64 bits, had the same numbers: `study.mjs exact` at LASTRUST, the last revision that has it.
 *
 * Another hash means that old recordings and saves go on differently. Change it only on purpose, together with a line in the
 * changelog. A solver that only got faster has the same hashes.
 */
export const FROZEN: Readonly<Record<string, string>> = {
  "yard with 10 bodies": "2d79dbe61ce75345",
  "yard with 100 bodies": "b7f7a9b3f1df08a2",
  "yard with 500 bodies": "61b4abe4e17e8358",
  "random mix 1": "24ad6a5a4f6bd139",
  "random mix 2": "dc7d514dfef96342",
  "random mix 3": "dfa7bf2a3246c7bb",
  "random mix 4": "1549978d6b2f7c37",
  "random mix 5": "504bedc51dfe8ecd",
  "slow lifts": "8f41669d4c01a80c",
};

/** Two times 32 bits (FNV-1a) of the bits of all numbers, so that 0 and -0 differ. */
export function hashOf(motion: readonly (readonly number[])[]): string {
  const bits = new Uint32Array(Float64Array.from(motion.flat()).buffer);
  let one = 0x811c9dc5, two = 0x1000193;
  for (const word of bits) {
    one = Math.imul(one ^ word, 0x01000193);
    one ^= one >>> 15;
    two = Math.imul(two ^ word, 0x5bd1e995);
    two ^= two >>> 13;
  }
  return [one, two].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
}
