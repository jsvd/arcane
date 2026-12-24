import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { assertPassed, checkRandomPlay } from "../../runtime/testing/index.ts";
import { checked, createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult } from "../../runtime/sim/index.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { hunt } from "./hunt.ts";
import type { Hunt } from "./hunt.ts";

type Action = ActionOf<typeof hunt>;
const game = checked(hunt);
const on = (surface: string, gx: number, gy: number): Spot => ({ surface, gx, gy });
const start = (changes: Partial<Hunt> = {}) => {
  const world = createWorld(hunt, { seed: 1 });
  return { ...world, state: { ...world.state, ...changes } };
};
/** Play actions that must all be legal, and return the last result. */
function play(world: ReturnType<typeof start>, actions: Action[]): StepResult<typeof hunt> {
  let result: StepResult<typeof hunt> = { world, events: [], applied: [], rejected: [] };
  for (const action of actions) {
    result = step(game, result.world, [action]);
    assert.deepEqual(result.rejected, []);
  }
  return result;
}
const wait: Action = { type: "wait" };
const walk = (...spots: Spot[]): Action[] => spots.map((spot) => ({ type: "walk", ...spot }));
const fly = (...spots: Spot[]): Action[] => spots.map((spot) => ({ type: "fly", ...spot }));
const ground = (...tiles: [number, number][]) => tiles.map(([gx, gy]) => on("ground", gx, gy));

describe("the hunt in the ruin", () => {
  it("is won by luring the ghoul down and once around the low wall", () => {
    const lure = walk(...ground([0, 3], [1, 3], [2, 3], [3, 3], [3, 4], [4, 4], [3, 4], [2, 4], [2, 3], [1, 3]));
    const around = walk(...ground([1, 2], [1, 1], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [4, 4]));
    const climb = walk(on("stairs.1", 4, 3), on("stairs.2", 4, 2), on("stairs.3", 4, 1),
      on("upper", 4, 0), on("upper", 3, 0), on("upper", 2, 0), on("upper", 1, 0), on("upper", 0, 0));
    const { world, events } = play(start(), [...lure, ...around, ...climb]);
    assert.equal(world.state.phase, "escaped");
    assert.deepEqual(events.map(({ type }) => type), ["escaped"]);
    assert.equal(step(game, world, [wait]).rejected[0].reason, "The hunt is over");
  });

  it("is lost by standing still, after as many turns as the ghoul's way is long", () => {
    // 5 steps to the top of the stairs, 4 down to (4, 4), 4 along the wall and 2 more around the raven at (1, 4).
    const { world } = play(start(), Array(14).fill(wait));
    assert.deepEqual(world.state.ghoul, on("ground", 0, 3));
    assert.equal(world.state.phase, "playing");
    const last = play(world, [wait]);
    assert.equal(last.world.state.phase, "caught");
    assert.deepEqual(last.events.map(({ type }) => type), ["caught"]);
  });

  it("stops the ghoul for as long as the raven is in the only way", () => {
    // From the stairs to the rest of the ground everyone has to pass (3, 4).
    const blocked = play(start(), [...fly(...ground([2, 4], [3, 4])), wait, wait]).world;
    assert.deepEqual(blocked.state.ghoul, on("upper", 1, 1));
    // The space above the raven's perch is too low for a ghoul too.
    const above = play(blocked, fly(on("stairs.1", 3, 4))).world;
    assert.deepEqual(above.state.ghoul, on("upper", 1, 1));
    const free = play(above, fly(on("stairs.1", 3, 3))).world;
    assert.deepEqual(free.state.ghoul, on("upper", 2, 1));
  });

  it("sends the raven through the opening that no walker can use upwards", () => {
    const world = start({ raven: on("ground", 3, 3) });
    const { state } = play(world, fly(on("upper", 3, 3), on("upper", 3, 2))).world;
    assert.deepEqual(state.raven, on("upper", 3, 2));
    const { rejected } = step(game, start({ hero: on("ground", 3, 3) }), [{ type: "walk", ...on("upper", 3, 2) }]);
    assert.equal(rejected[0].reason, '"upper" at (3, 2) is 192 units higher, and no usable connection leads there');
  });

  it("breaks the floor under the ghoul, which then comes back over the stairs", () => {
    const world = start({ hero: on("upper", 0, 2), ghoul: on("upper", 0, 4) });
    const smashed = play(world, [wait, { type: "smash", gx: 0, gy: 3 }]);
    // It fell to the ground and has made one step since.
    assert.deepEqual(smashed.events.map(({ type }) => type), ["fell"]);
    assert.equal(smashed.world.state.ghoul.surface, "ground");
    assert.deepEqual(decodeSnapshot(encodeSnapshot(smashed.world)), smashed.world);
    // Straight up through the new hole would be 1 step. Over the stairs it takes many.
    const later = play(smashed.world, Array(5).fill(wait)).world;
    assert.equal(later.state.phase, "playing");
    // The hero dares to jump after it.
    const jumped = play(smashed.world, walk(on("ground", 0, 3))).world;
    assert.equal(jumped.state.hero.surface, "ground");
    assert.equal(step(game, smashed.world, [{ type: "smash", gx: 0, gy: 3 }]).rejected[0].reason, "There is no floor left");
  });

  it("keeps everyone in a legal place in random games", () => {
    assertPassed(checkRandomPlay(hunt, { seed: 1, runs: 15 }));
    // Both upstairs, so that floors break and actors fall.
    const upstairs = checkRandomPlay(hunt, { seed: 2, runs: 15, world: start({ hero: on("upper", 2, 4), ghoul: on("upper", 4, 0) }) });
    assertPassed(upstairs);
    assert.ok(Object.values(upstairs.actions!).every(({ applied }) => applied > 0));
  });
});
