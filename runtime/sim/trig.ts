// Pi / 2 in three parts. The first two have 33 bits, so their products with a whole number below 2^20 are exact.
const HALF_PI_1 = 1.5707963267341256;
const HALF_PI_2 = 6.077100506303966e-11;
const HALF_PI_3 = 2.0222662487959506e-21;

// Taylor series for |r| <= pi / 4. The first term left out is below 1e-17.
function sinNearZero(r: number): number {
  const z = r * r;
  return r + r * z * (-1 / 6 + z * (1 / 120 + z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 +
    z * (1 / 6227020800 + z * (-1 / 1307674368000 + z / 355687428096000)))))));
}
function cosNearZero(r: number): number {
  const z = r * r;
  return 1 - z * (1 / 2 - z * (1 / 24 - z * (1 / 720 - z * (1 / 40320 - z * (1 / 3628800 -
    z * (1 / 479001600 - z * (1 / 87178291200 - z / 20922789888000)))))));
}

/** The sine of the angle `quarters` quarter turns after `x`. */
function wave(x: number, quarters: number): number {
  const turns = Math.round(x / (HALF_PI_1 + HALF_PI_2));
  const r = x - turns * HALF_PI_1 - turns * HALF_PI_2 - turns * HALF_PI_3;
  const quarter = (turns + quarters) & 3;
  const value = quarter % 2 === 0 ? sinNearZero(r) : cosNearZero(r);
  return quarter < 2 ? value : -value;
}

/**
 * Sine of an angle in radians, the same in every host. Use it in rules instead of `Math.sin`, whose
 * last digit sometimes differs between Node and `arcane dev`. The error is at most two units in the
 * last place up to a million radians, and grows beyond.
 */
export function sin(x: number): number {
  return wave(x, 0);
}

/** Cosine of an angle in radians, the same in every host. Use it in rules instead of `Math.cos`. See {@link sin}. */
export function cos(x: number): number {
  return wave(x, 1);
}
