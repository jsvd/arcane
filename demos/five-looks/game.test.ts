import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { assertPassed, checkRandomPlay } from "../../runtime/testing/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { DIRECTIONS, HIGH, MAX_HP, ROOMS, WIDE, game, lineOf } from "./game.ts";
import type { State } from "./game.ts";
import { WAYS, actionsOf } from "./ways.ts";

type Action = ActionOf<typeof game>;
const go = (direction: (typeof DIRECTIONS)[number]): Action => ({ type: "go", direction });
const wait: Action = { type: "wait" };
const first = (room = 0) => createWorld(game, { seed: 1, options: { room } });
/** One turn from the first room, after something about it was changed. */
const from = (change: Partial<State>, ...actions: Action[]) => {
  let world = { ...first(), state: { ...first().state, ...change } };
  const events: string[] = [], rejected: string[] = [];
  for (const action of actions) {
    const result = step(game, world, [action]);
    world = result.world;
    events.push(...result.events.map(({ type }) => type));
    rejected.push(...result.rejected.map(({ reason }) => reason));
  }
  return { state: world.state, events, rejected };
};
const { hero, foes: [hunter, shooter] } = first().state;
/** Far away from everybody in the first room: beside the potion. */
const alone = { foes: [] };

describe("the rules of five looks", () => {
  it("has rooms of one size, each with one of everything", () => {
    for (const map of ROOMS) {
      assert.equal(map.length, HIGH);
      assert.ok(map.every((row) => row.length === WIDE));
      for (const sign of "@!/cl>h") assert.equal([...map.join("")].filter((char) => char === sign).length, 1);
      assert.ok(map.join("").includes("s"));
    }
  });

  it("stops at walls, water, the edge and the locked stairs", () => {
    assert.deepEqual(from({}, go("down")).rejected, ["A wall is in the way"]);
    assert.deepEqual(from({ ...alone, hero: { ...hero, x: 2, y: 3 } }, go("right")).rejected, ["The water is too deep"]);
    assert.deepEqual(from({ ...alone, hero: { ...hero, x: 4, y: 0 } }, go("right")).rejected, ["The stairs are locked. The key is in the chest"]);
    const won = from({ ...alone, hero: { ...hero, x: 4, y: 0, key: true } }, go("right"));
    assert.deepEqual([won.state.outcome, won.events], ["won", ["moved", "won"]]);
  });

  it("gives the key out of the chest, and only once", () => {
    const { state, events, rejected } = from({ ...alone, hero: { ...hero, x: 0, y: 1 } }, go("up"), go("up"));
    assert.deepEqual([state.hero.key, state.chest.open, state.hero.y], [true, true, 1]);
    assert.deepEqual([events, rejected], [["struck", "took"], ["The chest is empty"]]);
  });

  it("drinks the potion only when it helps, and never above the most", () => {
    const beside = { ...hero, x: 0, y: 8 };
    assert.deepEqual([from({ ...alone, hero: { ...beside, hp: 2 } }, go("up")).state.hero.hp, from({ ...alone, hero: { ...beside, hp: 5 } }, go("up")).state.hero.hp], [5, MAX_HP]);
    const full = from({ ...alone, hero: beside }, go("up")).state;
    assert.deepEqual([full.potion, full.hero.y], [{ x: 0, y: 7 }, 7]);
  });

  it("hits twice as hard with the sword", () => {
    const beside = { x: 4, y: 6, hp: 6, key: false };
    const target = { ...hunter, x: 4, y: 7 };
    assert.equal(from({ foes: [target], hero: { ...beside, sword: false } }, go("down")).state.foes[0].hp, 2);
    assert.equal(from({ foes: [target], hero: { ...beside, sword: true } }, go("down"), go("down")).state.foes.length, 0);
  });

  it("warns before a hunter strikes, and whoever steps aside is not hit", () => {
    const near = { hero: { ...hero, x: 4, y: 6 }, foes: [{ ...hunter, x: 4, y: 7 }] };
    const warned = from(near, wait);
    assert.deepEqual([warned.state.foes[0].aim, warned.state.hero.hp, warned.events], ["up", 6, ["aimed"]]);
    const hit = from(near, wait, wait);
    assert.deepEqual([hit.state.hero.hp, hit.state.foes[0].aim, hit.events.slice(1)], [4, null, ["struck", "hurt"]]);
    const aside = from(near, wait, go("left"));
    assert.deepEqual([aside.state.hero.hp, aside.events.slice(1)], [6, ["moved", "struck"]]);
  });

  it("lets shots fly over water, and stops them at walls and foes", () => {
    const over = { hero: { ...hero, x: 1, y: 4 }, foes: [{ ...shooter, x: 5, y: 4 }] };
    const hit = from(over, wait, wait);
    assert.deepEqual([hit.state.hero.hp, hit.events], [5, ["aimed", "shot", "hurt"]]);
    const between = { ...over, foes: [...over.foes, { ...hunter, id: 9, x: 2, y: 4, hp: 3 }] };
    assert.equal(from(between, wait).state.foes[0].aim, null);
    const { state } = first();
    assert.deepEqual(lineOf(state, { x: 0, y: 2 }, "right").length, 6);
    assert.deepEqual(lineOf(state, { x: 0, y: 2 }, "down"), []);
  });

  it("hides whoever puts the lamp out", () => {
    const far = { hero: { ...hero, x: 3, y: 6 }, foes: [{ ...shooter, x: 3, y: 2 }], tiles: Array.from({ length: HIGH }, () => ".".repeat(WIDE)), lamp: { x: 2, y: 6, lit: true } };
    assert.equal(from(far, wait).state.foes[0].aim, "down");
    const dark = from(far, go("left"), wait);
    assert.deepEqual([dark.state.lamp.lit, dark.state.foes[0].aim, dark.events], [false, null, ["struck", "lamp"]]);
    assert.equal(from(far, go("left"), go("left")).state.foes[0].aim, "down");
  });

  it("is lost without HP, and then nothing goes on", () => {
    const { state, events, rejected } = from({ hero: { ...hero, x: 4, y: 6, hp: 1 }, foes: [{ ...hunter, x: 4, y: 7, aim: "up" }] }, wait, wait);
    assert.deepEqual([state.hero.hp, state.outcome, events, rejected], [0, "lost", ["struck", "hurt", "died", "lost"], ["The game is over"]]);
  });

  it("can be won in every room, and lost", () => {
    WAYS.forEach(({ room, moves, outcome }) => {
      let world = first(room);
      for (const action of actionsOf(moves)) {
        const result = step(game, world, [action]);
        assert.equal(result.rejected.length, 0);
        world = result.world;
      }
      assert.equal(world.state.outcome, outcome);
    });
    assert.deepEqual(ROOMS.map((_, i) => WAYS.some(({ room, outcome }) => room === i && outcome === "won")), ROOMS.map(() => true));
    assert.ok(WAYS.some(({ outcome }) => outcome === "lost"));
  });

  it("keeps its promises in random games in every room", () => {
    for (const room of ROOMS.keys()) assertPassed(checkRandomPlay(game, { seed: 5, runs: 40, options: { room } }));
  });
});
