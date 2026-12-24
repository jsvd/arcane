import { describe, it, assert } from "./harness.ts";
import { createRng } from "../state/rng.ts";
import { estimateMean, estimateShare } from "./estimate.ts";

const near = (actual: readonly number[] | null, expected: readonly number[]) =>
  assert.deepEqual(actual?.map((value) => Number(value.toFixed(4))), expected);

describe("estimateShare", () => {
  it("gives the published Wilson interval", () => {
    // Worked out by hand from Wilson's formula with z = 1.96. 0 of 10 is z² / (n + z²) at the top.
    near(estimateShare(8, 10).interval, [0.4902, 0.9433]);
    near(estimateShare(0, 10).interval, [0, 0.2775]);
    near(estimateShare(10, 10).interval, [0.7225, 1]);
  });

  it("says nothing without cases and refuses impossible counts", () => {
    assert.deepEqual(estimateShare(0, 0), { value: null, interval: null, n: 0 });
    for (const [count, n] of [[3, 2], [-1, 2], [0.5, 2]]) assert.throws(() => estimateShare(count, n), /whole numbers/);
  });
});

describe("estimateMean", () => {
  it("gives the interval that the binomial distribution predicts", () => {
    // Three ones in ten: a resampled sum is Binomial(10, 0.3). P(0) = 0.028, P(<=5) = 0.953, P(<=6) = 0.989.
    const { value, interval, n } = estimateMean([1, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
    assert.deepEqual([value, interval, n], [0.3, [0, 0.6], 10]);
  });

  it("covers the true mean about 95 times in 100", () => {
    const rng = createRng(5);
    let covered = 0;
    for (let sample = 0; sample < 400; sample++) {
      // The square of a uniform number is skewed. Its mean is 1/3.
      const values = Array.from({ length: 40 }, () => rng.float() ** 2);
      const [low, high] = estimateMean(values, { resamples: 400, seed: sample }).interval!;
      if (low <= 1 / 3 && 1 / 3 <= high) covered++;
    }
    assert.ok(covered >= 364 && covered <= 392, `${covered} of 400`);
  });

  it("gives no interval when the sample shows too little spread", () => {
    assert.deepEqual(estimateMean([]), { value: null, interval: null, n: 0 });
    assert.deepEqual(estimateMean([4]), { value: 4, interval: null, n: 1 });
    // Drawing two cases again could only give -2, -1.5 or -1, which looks like a sure thing.
    assert.deepEqual(estimateMean([-1, -2]), { value: -1.5, interval: null, n: 2 });
    assert.equal(estimateMean([1, 2, 3, 4, 5, 6, 7, 8, 9]).interval, null);
    assert.deepEqual(estimateMean(Array(20).fill(0)), { value: 0, interval: null, n: 20 });
  });
});
