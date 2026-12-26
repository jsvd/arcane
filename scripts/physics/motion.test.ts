import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { FROZEN, hashOf } from "./motion.ts";
import { scenes } from "./script.ts";

describe("the motion of bodies", () => {
  for (const [name, play] of Object.entries(scenes)) {
    it(`is the same to the last bit as when the physics in Rust confirmed it: ${name}`, () => {
      assert.equal(hashOf(play().motion), FROZEN[name]);
    });
  }

  it("has another hash if one number changes in its last bit, or 0 becomes -0", () => {
    const { motion } = scenes["slow lifts"]();
    const changed = (to: (value: number) => number) => hashOf(motion.map((numbers, i) => i === 99 ? numbers.map((value, k) => k === 1 ? to(value) : value) : numbers));
    assert.equal(changed((value) => value), hashOf(motion));
    assert.notEqual(changed((value) => value * (1 + 2 ** -52)), hashOf(motion));
    assert.notEqual(hashOf([[0]]), hashOf([[-0]]));
  });
});
