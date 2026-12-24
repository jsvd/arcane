import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { checkRandomPlay } from "../../runtime/testing/index.ts";
import { checked, createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { traceOf } from "./evidence.ts";
import { routes } from "./routes.ts";
import type { Action } from "./routes.ts";

const game = checked(encounter);
type Result = StepResult<typeof game>;
const on = (surface: string, gx: number, gy: number): Spot => ({ surface, gx, gy });
const wait: Action = { type: "wait" };
const attack: Action = { type: "attack", target: "guard" };

function start({ hero, guard, ...changes }: { hero?: Partial<Encounter["hero"]>; guard?: Partial<Encounter["guard"]> } & Partial<Pick<Encounter, "key">> = {}) {
  const world = createWorld(encounter, { seed: 1 });
  const { state } = world;
  return { ...world, state: { ...state, ...changes, hero: { ...state.hero, ...hero }, guard: { ...state.guard, ...guard } } };
}
/** Play actions that must all be legal, and return the last result with all events. */
function play(world: ReturnType<typeof start>, actions: readonly Action[]): { state: Encounter; world: Result["world"]; events: string[] } {
  const events: string[] = [];
  for (const action of actions) {
    const result: Result = step(game, world, [action]);
    assert.deepEqual(result.rejected, []);
    events.push(...result.events.map((event) => event.type === "struck" ? `${event.target} -${event.damage}` : "who" in event ? `${event.type} ${event.who}` : event.type));
    world = result.world;
  }
  return { state: world.state, world, events };
}
const refused = (world: ReturnType<typeof start>, action: Action) => step(game, world, [action]).rejected[0]?.reason;
const hp = ({ hero, guard }: Encounter) => [hero.hp, guard.hp];

describe("the gatehouse", () => {
  it("is won by a fight over the key", () => {
    // Worked out by hand: the sword does 2 of the guard's 6 HP, and the guard hits back twice for 2 before it dies.
    const { state, events } = play(start(), routes.fight);
    assert.deepEqual(events, ["guard -2", "hero -2", "guard -2", "hero -2", "guard -2", "died guard", "took hero", "escaped"]);
    assert.deepEqual([state.phase, state.key, ...hp(state)], ["escaped", "hero", 2, 0]);
  });

  it("is won without a blow, by breaking the floor under the guard", () => {
    const { state, events } = play(start(), routes.trick);
    assert.deepEqual(events, ["fell", "took hero", "escaped"]);
    assert.deepEqual([state.phase, ...hp(state)], ["escaped", 6, 6]);
  });

  it("is lost by standing still beside the guard", () => {
    const { state, events } = play(start(), routes.defeat);
    assert.deepEqual(events, ["hero -2", "hero -2", "hero -2", "died hero"]);
    assert.equal(state.phase, "dead");
    assert.equal(refused(play(start(), routes.defeat).world, wait), "The game is over");
  });

  it("keeps the gate shut without the key", () => {
    assert.equal(refused(start(), { type: "leave" }), "The gate is somewhere else");
    const atGate = start({ hero: { at: on("ground", 2, 4) } });
    assert.equal(refused(atGate, { type: "leave" }), "The gate is locked, and the hero does not have the key");
  });

  it("lets only the hero with a dazed guard beside it take the key", () => {
    const beside = { hero: { at: on("ground", 3, 2) }, guard: { at: on("ground", 3, 1) } };
    assert.equal(refused(start(beside), { type: "steal" }), "The guard is on its feet");
    assert.equal(refused(start({ guard: { ...beside.guard, dazed: 3 } }), { type: "steal" }), "The guard is out of reach");
    const { state } = play(start({ ...beside, guard: { ...beside.guard, dazed: 1 } }), [{ type: "steal" }]);
    assert.equal(state.key, "hero");
  });

  it("gives a key on the floor to whoever steps on it, also to the guard", () => {
    const lying = start({ hero: { at: on("upper", 3, 4) }, guard: { at: on("upper", 0, 1) }, key: on("upper", 1, 1) });
    const { state, events } = play(lying, [wait]);
    assert.deepEqual([state.key, events], ["guard", ["took guard"]]);
  });

  it("drops the key with the floor that it lies on", () => {
    const { state } = play(start({ hero: { at: on("upper", 2, 1) }, guard: { at: on("upper", 0, 1), hp: 0 }, key: on("upper", 3, 1) }), [{ type: "smash" }]);
    assert.deepEqual(state.key, on("ground", 3, 1));
  });

  it("wears the shield beside the sword, so the same fight costs half", () => {
    // The sword still does 2. The shield takes 1 off each of the two hits.
    const { state, events } = play(start(), routes.shield);
    assert.deepEqual(events, ["guard -2", "hero -1", "guard -2", "hero -1", "guard -2", "died guard", "took hero", "escaped"]);
    assert.deepEqual([state.hero.equipment, ...hp(state)], [{ hand: "sword", arm: "shield" }, 4, 0]);
    assert.equal(refused(start(), { type: "equip", item: "sword" }), "The hero wears the sword already");
  });

  it("hits for 1 with bare hands, as in a save from revision 1", () => {
    const beside = start({ hero: { at: on("upper", 4, 0), equipment: { hand: null, arm: "shield" } }, guard: { at: on("upper", 4, 1) } });
    assert.deepEqual(play(beside, [attack]).events, ["guard -1", "hero -1"]);
  });

  it("knows a step by one name only, although the low wall is as high", () => {
    const foot = start({ hero: { at: on("ground", 0, 0) }, key: on("stairs.1", 1, 0) });
    assert.equal(refused(foot, { type: "walk", ...on("low-wall", 1, 0) }), '"low-wall" is not at (1, 0)');
    assert.equal(play(foot, [{ type: "walk", ...on("stairs.1", 1, 0) }]).state.key, "hero");
  });

  it("stops blows at the low wall", () => {
    const { state, events } = play(start({ hero: { at: on("ground", 1, 1) }, guard: { at: on("ground", 3, 1) } }), [wait]);
    // The guard goes around it. In the north there are the stairs, so by the south
    assert.deepEqual([events, state.guard.at], [[], on("ground", 3, 2)]);
    assert.equal(refused(start({ hero: { at: on("ground", 1, 1) }, guard: { at: on("ground", 1, 3) } }), attack), "The guard is out of reach");
  });

  it("sends the guard to where it last saw the hero, and then back to its post", () => {
    // Seen on the third step, with the guard at (3, 1). Then the hero hides under the floor, at the gate.
    const seen = play(start(), routes.fight.slice(0, 7));
    assert.deepEqual(seen.state.guard.seen, on("stairs.3", 3, 0));
    const hidden = { ...seen.world, state: { ...seen.state, hero: { ...seen.state.hero, at: on("ground", 2, 4) } } };
    // It is 2 steps to the top of the stairs and 1 down.
    const there = play(hidden, Array(3).fill(wait));
    assert.deepEqual(there.state.guard, { at: on("stairs.3", 3, 0), hp: 6, dazed: 0, seen: null });
    // Up again, and from (4, 0) to (0, 1) it is 5 steps.
    const back = play(there.world, Array(6).fill(wait));
    assert.deepEqual(back.state.guard.at, on("upper", 0, 1));
  });

  it("plays the same way each time, line by line", () => {
    assert.deepEqual(traceOf(routes.fight).slice(8, 14), [
      "8  hero upper(4,0) 6 sword  guard upper(4,1) 6  key guard  playing",
      "9  hero upper(4,0) 4 sword  guard upper(4,1) 4  key guard  playing",
      "10  hero upper(4,0) 2 sword  guard upper(4,1) 2  key guard  playing",
      "11  hero upper(4,0) 2 sword  guard upper(4,1) 0  key upper(4,1)  playing",
      "12  hero upper(4,1) 2 sword  guard upper(4,1) 0  key hero  playing",
      "13  hero upper(4,2) 2 sword  guard upper(4,1) 0  key hero  playing",
    ]);
  });

  it("keeps its promises in random games", () => {
    // From the start a random hero does not get out. So these start before a fight, near the gate with the key, and beside the dazed guard.
    const starts = [
      start({ hero: { at: on("upper", 3, 2) }, guard: { at: on("upper", 2, 1) } }),
      start({ hero: { at: on("ground", 3, 3) }, guard: { at: on("ground", 4, 1) }, key: "hero" }),
      start({ hero: { at: on("ground", 3, 2) }, guard: { at: on("ground", 3, 1), dazed: 8 } }),
    ];
    const reports = starts.map((world) => checkRandomPlay(encounter, { seed: 2, runs: 60, world }));
    for (const { results } of reports) assert.deepEqual(results.filter(({ verdict }) => verdict === "failed"), []);
    for (const { property } of reports[0].results) {
      assert.ok(reports.some(({ results }) => results.some((result) => result.property.id === property.id && result.verdict === "passed-within-bounds")), property.id);
    }
    for (const name of Object.keys(encounter.actions)) assert.ok(reports.some(({ actions }) => actions![name].applied > 0), name);
  });
});
