import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createMemoryStorage } from "../../runtime/persistence/index.ts";
import { createWorld } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { decodeSnapshot } from "../../runtime/state/index.ts";
import { bodyAt, spotProblem } from "../../runtime/spatial/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { encounter, MOVERS } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import revision1 from "./history/revision-1.json" with { type: "json" };
import { gatehouse } from "./level.ts";
import { openSaves, saveRules } from "./saves.ts";

/** Load a kept save, after a change of its text. */
function load(text: string, change: (text: string) => string = (same) => same) {
  const storage = createMemoryStorage();
  storage.write("gatehouse_default", change(text));
  return openSaves(storage).load();
}
function stateOf(loaded: ReturnType<typeof load>): Encounter {
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.state.state;
}
const [, sword, shield, trick] = revision1.saves.map(({ text }) => text);

describe("saves of the gatehouse", () => {
  it("puts what a hero of version 1 held into its slot", () => {
    assert.deepEqual(stateOf(load(sword)).hero.equipment, { hand: "sword", arm: null });
    assert.deepEqual(stateOf(load(shield)).hero.equipment, { hand: null, arm: "shield" });
  });

  it("moves the stairs of version 2 into the building of now, and keeps the broken floor", () => {
    assert.deepEqual(stateOf(load(sword)).space, gatehouse.space);
    const [, upper] = stateOf(load(trick)).space.solids;
    // The stairwell, the terrace, and the cracked tile at (3, 1)
    assert.deepEqual(upper.holes, [...gatehouse.space.solids[1].holes!, { x0: 192, y0: 64, x1: 256, y1: 128 }]);
  });

  it("finds a legal place in the new building for a hero and a guard anywhere in the old one", () => {
    const [toSlots, ...later] = saveRules.migrations!;
    let pairs = 0;
    for (const text of [sword, trick]) {
      const { state } = decodeSnapshot<World<unknown>>(JSON.stringify(JSON.parse(text).state));
      const old = toSlots.up(state) as Encounter;
      const { space } = old;
      const spots = space.solids.flatMap(({ id }) => [...Array(25).keys()].map((i): Spot => ({ surface: id, gx: i % 5, gy: Math.floor(i / 5) })));
      // Version 2 also took the name of the low wall for the first step, which is as high. A save can have it
      const real = (at: Spot) => at.surface === "low-wall" && at.gx === 4 && at.gy === 3 ? { ...at, surface: "stairs.1" } : at;
      const heroes = spots.filter((at) => !spotProblem(space, MOVERS.hero, real(at)));
      const guards = spots.filter((at) => !spotProblem(space, MOVERS.guard, real(at)));
      for (const hero of heroes) for (const guard of guards) {
        if (spotProblem(space, MOVERS.hero, real(hero), [{ id: "guard", ...bodyAt(space, MOVERS.guard, guard) }])) continue;
        const before = { ...old, hero: { ...old.hero, at: hero }, guard: { ...old.guard, at: guard, seen: hero } };
        saveRules.validate!(later.reduce<unknown>((data, { up }) => up(data), before) as Encounter);
        pairs++;
      }
    }
    // 20 tiles of the ground, 3 steps, one of them with a second name, and 21 or 20 tiles upstairs, for each of the two
    assert.ok(pairs > 3_500, `${pairs}`);
  });

  it("puts the bat of version 4 on its perch, or beside it if someone is there", () => {
    const addBat = saveRules.migrations![2];
    const batFor = (hero: number, guard: number) => {
      const { bat: _, ...old } = stateOf(load(sword));
      const at = (gx: number) => ({ surface: "upper", gx, gy: 4 });
      return (addBat.up({ ...old, hero: { ...old.hero, at: at(hero) }, guard: { ...old.guard, at: at(guard) } }) as Encounter).bat.at.gx;
    };
    assert.deepEqual([batFor(0, 1), batFor(4, 0), batFor(0, 4), batFor(4, 3), batFor(3, 4)], [4, 3, 3, 2, 2]);
  });

  it("refuses a thing that version 1 did not have", () => {
    const loaded = load(shield, (text) => text.replace('"shield"', '"halberd"'));
    assert.ok(!loaded.ok && loaded.reason === "migration-failed" && loaded.message.includes("The hero wears an unknown thing: halberd"));
  });

  it("neither loads nor saves a state that breaks a promise", () => {
    const loaded = load(sword, (text) => text.replace(/(\["guard",\["record".*?\["hp",)\d/, "$19"));
    assert.ok(!loaded.ok && loaded.reason === "invalid-state");
    const { state, ...world } = createWorld(encounter, { seed: 1 });
    const broken: World<Encounter> = { ...world, state: { ...state, phase: "dead" } };
    const saved = openSaves(createMemoryStorage()).save(broken);
    assert.ok(!saved.ok && saved.message.includes("encounter.hp-in-bounds"));
  });
});
