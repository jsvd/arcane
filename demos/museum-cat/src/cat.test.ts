import { createWorld, step } from "../../../runtime/sim/index.ts";
import type { ActionOf, EventOf } from "../../../runtime/sim/index.ts";
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { CAT, CUSHION_REACH, PAW, T } from "./config.ts";
import { game } from "./game.ts";
import { startOf } from "./state.ts";
import type { Cat, State } from "./state.ts";

type Action = ActionOf<typeof game>;
/** The first room without a guard, and the cat wherever the test wants it. */
const alone = (cat: Partial<Cat> = {}): State => {
  const state = startOf();
  return { ...state, guards: [], cat: { ...state.cat, asleep: false, idle: 0, ...cat } };
};
function play(state: State, ticks: number, actions: (state: State) => Action[] = () => []): { state: State; events: EventOf<typeof game>[] } {
  let world = { ...createWorld(game, { seed: 1 }), state };
  const events: EventOf<typeof game>[] = [];
  for (let i = 0; i < ticks; i++) {
    const result = step(game, world, actions(world.state));
    world = result.world;
    events.push(...result.events);
  }
  return { state: world.state, events };
}
const walk = (x: number, y: number, pace: "walk" | "sneak" = "walk") => (): Action[] => [{ type: "walk", x, y, pace }];

describe("the cat", () => {
  it("walks 156 units in a second, whichever way", () => {
    assert.equal(Math.round(play(alone({ x: 100, y: 430 }), 60, walk(1, 0)).state.cat.x), 256);
    const { cat } = play(alone({ x: 260, y: 300 }), 60, walk(100, 100)).state;
    assert.equal(Math.round(Math.sqrt((cat.x - 260) ** 2 + (cat.y - 300) ** 2)), 156);
  });

  it("is heard when it walks and not when it sneaks", () => {
    const steps = (pace: "walk" | "sneak"): number => play(alone({ x: 100, y: 430 }), 120, walk(1, 0, pace)).events.filter(({ type }) => type === "noise").length;
    assert.equal(steps("walk"), 5);
    assert.equal(steps("sneak"), 0);
  });

  it("slides along a wall and does not go through it", () => {
    const { cat } = play(alone({ x: 100, y: 200 }), 120, walk(-1, 1)).state;
    assert.ok(cat.x >= T + CAT.half && cat.x < T + CAT.half + 3, `x is ${cat.x}`);
    assert.ok(cat.y > 330, `y is ${cat.y}`);
  });

  it("slips around the corner of a thing, but not around its middle", () => {
    const stand = { x: 8.1875 * T, y0: 3.1875 * T, y1: 3.8125 * T };
    const corner = play(alone({ x: stand.x - 40, y: stand.y0 - CAT.half + 8 }), 60, walk(1, 0)).state.cat;
    assert.ok(corner.x > stand.x + 40, `stopped at ${corner.x}`);
    const middle = play(alone({ x: stand.x - 40, y: (stand.y0 + stand.y1) / 2 }), 60, walk(1, 0)).state.cat;
    assert.ok(middle.x < stand.x);
  });

  it("falls asleep on its cushion when it is left alone, and nowhere else", () => {
    const bed = startOf().cat;
    assert.ok(play(alone({ x: bed.x + CUSHION_REACH - 1 }), CAT.dozeOff + 1).state.cat.asleep);
    assert.ok(!play(alone({ x: bed.x + CUSHION_REACH + 2 }), 200).state.cat.asleep);
    assert.ok(!play(alone(), CAT.dozeOff + 30, walk(1, 0)).state.cat.asleep);
  });
});

describe("the vase", () => {
  const beside = alone({ x: 8.1875 * T - CAT.half - 4, y: 3.5 * T });
  const paw = (): Action[] => [{ type: "paw" }];

  it("falls at the fifth pat, away from the cat", () => {
    const { state, events } = play(beside, PAW.rest * 4 + 40, paw);
    assert.equal(events.filter(({ type }) => type === "patted").length, 5);
    assert.equal(state.vases[0].phase, "broken");
    assert.ok(state.vases[0].x > 8.8125 * T, "it lies on the other side of the stand");
    assert.deepEqual(events.filter((event) => event.type === "noise").map((event) => event.what), ["scrape", "scrape", "scrape", "scrape", "crash"]);
  });

  it("stays where it is when the cat stops", () => {
    const { state } = play(beside, PAW.rest * 3 + 1, paw);
    assert.equal(state.vases[0].phase, "stands");
    assert.deepEqual(play(state, 300).state.vases, state.vases);
  });

  it("is out of reach from two steps away, and says so", () => {
    const result = step(game, { ...createWorld(game, { seed: 1 }), state: alone({ x: 7 * T, y: 3.5 * T }) }, [{ type: "paw" }]);
    assert.equal(result.rejected[0].reason, "No vase and no lamp is in reach");
  });

  it("cannot be reached from far below", () => {
    const high = { ...beside, vases: beside.vases.map((vase) => ({ ...vase, z: PAW.height + 1 })) };
    assert.equal(step(game, { ...createWorld(game, { seed: 1 }), state: high }, [{ type: "paw" }]).rejected.length, 1);
  });
});
