import { assert, describe, it } from "../../../runtime/testing/harness.ts";
import { newJumper, shapesOf, stepJumper } from "./puppet.ts";
import type { Jumper, Wishes } from "./puppet.ts";

const still: Wishes = { dx: 0, attack: false, jump: false, hit: false };
const play = (jumper: Jumper, wishes: Partial<Wishes>, steps: number): Jumper => {
  for (let i = 0; i < steps; i++) jumper = stepJumper(jumper, i ? { ...still, dx: wishes.dx ?? 0 } : { ...still, ...wishes }, 4000);
  return jumper;
};
/** How far each vertex is from where the plain animation has it, in the space of the figure. */
const offsets = (jumper: Jumper, name: string) => {
  const [plain, soft] = [false, true].map((lags) => shapesOf(jumper, lags).find(({ mesh }) => mesh.id === name)!.vertices);
  return Array.from({ length: plain.length / 2 }, (_, i) => ({ x: soft[i * 2] - plain[i * 2], y: soft[i * 2 + 1] - plain[i * 2 + 1], at: [plain[i * 2], plain[i * 2 + 1]] }));
};
const meanX = (jumper: Jumper, name: string) => offsets(jumper, name).reduce((sum, { x }, _, all) => sum + x / all.length, 0);
/** From the top of the head to the feet. */
const tall = (jumper: Jumper) => {
  const ys = shapesOf(jumper, true).filter(({ mesh }) => mesh.id !== "sword").flatMap(({ vertices }) => [...vertices].filter((_, i) => i % 2));
  return Math.max(...ys) - Math.min(...ys);
};

describe("stretch and lag", () => {
  it("leaves a figure alone that stands", () => {
    const rest = play(newJumper(2000, 400), {}, 240);
    for (const { mesh } of shapesOf(rest, true)) for (const { x, y } of offsets(rest, mesh.id)) assert.ok(Math.hypot(x, y) < 1.5, `${mesh.id} is off by ${Math.hypot(x, y)}`);
  });

  it("trails while the figure walks, swings past when it stops, and comes to rest", () => {
    const walking = play(newJumper(2000, 400), { dx: 1 }, 8);
    assert.ok(meanX(walking, "head") < -2, `the head is at ${meanX(walking, "head")}`);
    const after = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20].map((steps) => meanX(play(play(walking, { dx: 1 }, 50), {}, steps), "head"));
    assert.ok(Math.max(...after) > 1, `the head never swings forward: ${after.map((x) => x.toFixed(1))}`);
    assert.ok(Math.abs(meanX(play(walking, {}, 200), "head")) < 0.5);
  });

  it("makes the figure longer in a fall and shorter when it lands", () => {
    const rest = tall(play(newJumper(2000, 400), {}, 60));
    let jumper = play(newJumper(2000, 400), { jump: true }, 1);
    const [up, down, landed]: number[][] = [[], [], []];
    for (let i = 0; i < 70; i++) {
      jumper = play(jumper, {}, 1);
      (jumper.puppet.y >= 400 ? landed : jumper.fall < 0 ? up : down).push(tall(jumper));
    }
    assert.ok(Math.max(...down) > rest * 1.05, `${Math.max(...down)} after ${rest}`);
    assert.ok(Math.min(...landed) < rest * 0.95, `${Math.min(...landed)} after ${rest}`);
  });

  it("keeps the feet where they are", () => {
    const hit = play(newJumper(2000, 400), { hit: true }, 4);
    for (const { x, y, at } of offsets(hit, "front leg")) if (at[1] > -6) assert.ok(Math.hypot(x, y) < 4, `a foot moves by ${Math.hypot(x, y)}`);
    assert.ok(meanX(hit, "cape") > 15, `the cape trails by ${meanX(hit, "cape")}`);
  });

  it("is its own mirror image", () => {
    const run = (facesLeft: boolean) => play(newJumper(2000, 400, facesLeft), { hit: true, jump: true }, 7);
    const [right, left] = [run(false), run(true)];
    shapesOf(right, true).forEach(({ vertices }, i) => vertices.forEach((value, at) => {
      assert.ok(Math.abs(value - shapesOf(left, true)[i].vertices[at]) < 0.02);
    }));
  });
});
