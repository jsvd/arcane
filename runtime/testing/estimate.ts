import { createRng } from "../state/rng.ts";

/** A number worked out from a sample, and how far it can be trusted. */
export type Estimate = Readonly<{
  /** The share or mean in the sample. Null without cases. */
  value: number | null;
  /** The 95% interval. Null when the sample cannot give one: no cases, or for a mean fewer than ten or all the same. */
  interval: readonly [low: number, high: number] | null;
  /** Cases in the sample. */
  n: number;
}>;

const Z = 1.959963984540054; // 95% of a normal distribution lies within this many standard deviations.

const MIN_CASES = 10;

/**
 * A share of cases, such as games won, with the 95% Wilson score interval. The interval stays
 * inside 0 to 1, and is not empty when all cases agree.
 *
 * @example
 * estimateShare(8, 10); // { value: 0.8, interval: [0.49, 0.94], n: 10 }, rounded
 */
export function estimateShare(count: number, n: number): Estimate {
  if (!(Number.isInteger(n) && Number.isInteger(count) && count >= 0 && count <= n)) {
    throw new Error(`A share needs whole numbers from 0 to the number of cases, got ${count} of ${n}`);
  }
  if (n === 0) return { value: null, interval: null, n };
  const value = count / n;
  const scale = 1 + Z * Z / n;
  const middle = (value + Z * Z / (2 * n)) / scale;
  const reach = Z * Math.sqrt(value * (1 - value) / n + Z * Z / (4 * n * n)) / scale;
  // At the ends the formula gives exactly 0 or 1, but rounding does not.
  return { value, interval: [count === 0 ? 0 : middle - reach, count === n ? 1 : middle + reach], n };
}

/**
 * A mean with a 95% percentile bootstrap interval: the sample is drawn again with replacement many
 * times, and the interval holds the middle 95% of the means. It makes no assumption about the shape
 * of the values. A few cases show too little of the spread, so with fewer than 10 there is no
 * interval, and with fewer than about 20 it is rather too narrow.
 *
 * For a paired comparison, give it the difference of each pair.
 *
 * @param options.resamples - Default: 10,000.
 * @param options.seed - Seed of the draws. Default: 1. The same values in the same order give the same interval.
 *
 * @example
 * estimateMean(pairs.map(({ before, after }) => after.damage - before.damage));
 */
export function estimateMean(
  values: readonly number[], options: Readonly<{ resamples?: number; seed?: number }> = {},
): Estimate {
  const { resamples = 10_000, seed = 1 } = options;
  const n = values.length;
  if (n === 0) return { value: null, interval: null, n };
  const value = values.reduce((sum, each) => sum + each, 0) / n;
  // Equal values show no spread, and drawing them again would look like certainty.
  if (n < MIN_CASES || values.every((each) => each === values[0])) return { value, interval: null, n };
  const rng = createRng(seed);
  const means = Float64Array.from({ length: resamples }, () => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += values[rng.int(0, n - 1)];
    return sum / n;
  }).sort();
  const tail = Math.floor(resamples * 0.025);
  return { value, interval: [means[tail], means[resamples - 1 - tail]], n };
}
