import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createMemoryStorage } from "../../runtime/persistence/index.ts";
import { createWorld } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import revision1 from "./history/revision-1.json" with { type: "json" };
import { openSaves } from "./saves.ts";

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
const [, sword, shield] = revision1.saves.map(({ text }) => text);

describe("saves of the gatehouse", () => {
  it("puts what a hero of version 1 held into its slot, and changes nothing else about the hero", () => {
    assert.deepEqual(stateOf(load(sword)).hero, { at: { surface: "upper", gx: 3, gy: 0 }, hp: 2, equipment: { hand: "sword", arm: null } });
    assert.deepEqual(stateOf(load(shield)).hero, { at: { surface: "upper", gx: 3, gy: 0 }, hp: 4, equipment: { hand: null, arm: "shield" } });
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
