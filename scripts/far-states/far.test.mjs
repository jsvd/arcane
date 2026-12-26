// The prototype and the study of #209: that they do what the page about them says, with few steps.
import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { puzzle } from "../../demos/key-puzzle/key-puzzle.ts";
import { playFar } from "./far.ts";
import { subjects } from "./games.ts";
import { PLAN } from "./plan.ts";
import { planted, run } from "./study.mjs";
import { ways } from "./ways.mjs";

const all = { seed: 3, options: { chest: "key" }, cell: (state) => JSON.stringify(state), steps: 2000 };

describe("Far states", () => {
  it("gets to all 59 states of the key puzzle, which a complete search counts too", () => {
    const { kinds, steps, full } = playFar(puzzle, all);
    assert.deepEqual({ kinds, steps, full }, { kinds: 59, steps: 2000, full: false });
  });

  it("says when it could not keep a world of every kind", () => {
    const { kinds, full } = playFar(puzzle, { ...all, maxKinds: 10 });
    assert.deepEqual({ kinds, full }, { kinds: 10, full: true });
  });

  for (const name of Object.keys(PLAN)) {
    it(`${name}: a play by hand gets to the defect, and the game without it holds`, () => {
      assert.ok(planted(name));
    });
  }

  for (const way of Object.keys(ways)) {
    it(`${way} takes the same steps twice for one seed, and others for another`, async () => {
      const game = "battler";
      const trace = async (seed) => {
        const seen = [];
        await ways[way]({ ...subjects[game], seed, steps: 300, length: 100 }, (_before, after) => seen.push(JSON.stringify(after)));
        return seen;
      };
      const [once, twice, other] = [await trace(1), await trace(1), await trace(2)];
      assert.equal(once.length, 300);
      assert.deepEqual(once, twice);
      assert.notDeepEqual(once, other);
      assert.equal((await run(game, way, 1, 300)).steps, 300);
    });
  }
});
