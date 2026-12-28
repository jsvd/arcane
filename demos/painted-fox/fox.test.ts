import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { compilePuppet, placePuppet } from "../../runtime/rig/index.ts";
import type { PuppetFile } from "../../runtime/rig/index.ts";
import { moveFox, newFox } from "./fox.ts";
import type { Fox, Keys } from "./fox.ts";

const NOTHING: Keys = { right: 0, run: false, jump: false, down: false };
/** The legs of the fox, without its picture. */
const bone = (id: string, x: number, y: number, parent?: string) => ({ id, x, y, ...(parent && { parent }) });
const legs = ["near-front", "far-front", "near-hind", "far-hind"];
const puppet = compilePuppet({
  format: "arcane.puppet", version: 1, picture: "", layers: [], limbs: legs.map((leg) => `${leg}-foot`),
  skeleton: {
    id: "fox", bones: [
      bone("root", 0, -109), bone("chest", 4, 0, "root"), bone("hips", -4, 0, "root"), bone("neck", 60, -12, "chest"), bone("head", 34, -35, "neck"),
      bone("tail1", -76, -7, "hips"), bone("tail2", -27, -5, "tail1"), bone("tail3", -30, -8, "tail2"),
      ...legs.flatMap((leg) => {
        const [body, x] = leg.endsWith("front") ? ["chest", 60] : ["hips", -57];
        return [bone(`${leg}1`, x, -5, body), bone(`${leg}2`, -10, 50, `${leg}1`), bone(`${leg}-foot`, 4, 42, `${leg}2`)];
      }),
    ],
  },
} satisfies PuppetFile);
const play = (fox: Fox, keys: Partial<Keys>, seconds: number, look: (fox: Fox) => void = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) look(fox = moveFox(fox, { ...NOTHING, ...keys }, 1 / 60));
  return fox;
};
const feet = (fox: Fox) => {
  const { bones, skeleton } = placePuppet(puppet, fox.motion.stance);
  return Object.fromEntries(skeleton.bones.flatMap(({ id }, i) => (id.endsWith("foot") ? [[id, { x: fox.x + bones[i].x * fox.faces, y: bones[i].y }]] : [])));
};

describe("the painted fox", () => {
  for (const [name, keys] of [["walks", { right: 1 }], ["runs to the left", { right: -1, run: true }]] as const) {
    it(`${name} without sliding on a foot that stands`, () => {
      const fox = play(newFox(0), keys, 2);
      const ground = feet(newFox(0))["near-front-foot"].y;
      let last = feet(fox);
      let [stood, worst] = [0, 0];
      play(fox, keys, 2, (now) => {
        const places = feet(now);
        for (const [id, { x, y }] of Object.entries(places)) {
          if (y < ground - 0.05 || last[id].y < ground - 0.05) continue;
          stood++;
          worst = Math.max(worst, Math.abs(x - last[id].x));
        }
        last = places;
      });
      assert.ok(stood > 60, `${stood}`);
      assert.ok(worst < 1, `a foot slid ${worst.toFixed(2)} in one frame, in which the fox goes ${Math.abs(fox.vx / 60).toFixed(1)}`);
    });
  }

  it("jumps with all feet off the ground, and stands again", () => {
    const up = play(newFox(0), { jump: true }, 0.3);
    assert.ok(up.up > 60);
    const down = play(up, {}, 1.4);
    assert.equal(down.up, 0);
    const [now, rest] = [feet(down), feet(play(newFox(0), {}, 1.2))];
    for (const id of Object.keys(rest)) assert.ok(Math.abs(now[id].x - rest[id].x) < 1.5 && Math.abs(now[id].y - rest[id].y) < 1, id);
  });
});
