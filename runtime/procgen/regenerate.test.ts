import { describe, it, assert } from "../testing/harness.ts";
import { regenerate } from "./regenerate.ts";

/** Counts what it makes. A level is its seed. */
function generator(isGood: (nth: number) => boolean) {
  const made: number[] = [];
  return {
    made,
    generate: (seed: number) => { made.push(seed); return { seed, nth: made.length }; },
    problem: ({ nth }: { nth: number }) => (isGood(nth) ? null : `level ${nth} is bad`),
  };
}

describe("regenerate", () => {
  it("keeps a good level of the original seed", () => {
    const { made, ...level } = generator(() => true);
    assert.deepEqual(regenerate(17, { attempts: 5, ...level }), { found: { seed: 17, level: { seed: 17, nth: 1 } }, rejected: [] });
    assert.deepEqual(made, [17]);
  });

  it("retains the original seed and every reason, and gives the same level again", () => {
    const { made, ...level } = generator((nth) => nth === 3);
    const { found, rejected } = regenerate(17, { attempts: 5, ...level });
    assert.deepEqual(rejected[0], { seed: 17, reason: "level 1 is bad" });
    assert.deepEqual(rejected.map(({ reason }) => reason), ["level 1 is bad", "level 2 is bad"]);
    assert.deepEqual([...rejected.map(({ seed }) => seed), found!.seed], made);
    assert.equal(new Set(made).size, 3);
    const again = generator((nth) => nth === 3);
    assert.equal(regenerate(17, { attempts: 5, ...again }).found!.seed, found!.seed);
  });

  it("does not hand out the level of a neighbouring seed", () => {
    const { made, ...level } = generator((nth) => nth % 2 === 0);
    for (let seed = 1; seed <= 100; seed++) regenerate(seed, { attempts: 2, ...level });
    assert.equal(new Set(made).size, 200);
  });

  it("stops after the given number of levels and says that none was good", () => {
    const { made, ...level } = generator(() => false);
    const { found, rejected } = regenerate(17, { attempts: 4, ...level });
    assert.deepEqual([found, rejected.length, made.length, rejected[0].seed], [null, 4, 4, 17]);
    for (const attempts of [0, -1, 1.5, Infinity]) assert.throws(() => regenerate(1, { attempts, ...level }), /attempts/);
  });
});
