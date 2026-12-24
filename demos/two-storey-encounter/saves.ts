/** How this game is saved. Save files hold the whole world, and a reload hands over the state alone. */
import type { SaveRules } from "../../runtime/agent/index.ts";
import { createSaveStore } from "../../runtime/persistence/index.ts";
import type { Migration, SaveStore, StorageBackend } from "../../runtime/persistence/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";

/** Refuse a state that the rules could not have made. */
function validate(state: Encounter): void {
  for (const { id, state: holds, when } of encounter.invariants ?? []) {
    const problem = holds && (when?.(state as never) ?? true) ? holds(state) : true;
    if (problem !== true) throw new Error(`${id}: ${typeof problem === "string" ? problem : problem.reason}`);
  }
}

const wearShieldAndSword: Migration = {
  version: 2,
  description: "a slot for the hand and one for the arm, instead of one thing at a time",
  up(data) {
    const { hero: { equipped, ...hero }, ...state } = data as { hero: { equipped: string | null } };
    if (equipped !== null && equipped !== "sword" && equipped !== "shield") throw new Error(`The hero wears an unknown thing: ${equipped}`);
    // The other thing stays in the bag. So the fight goes on as it was until the player takes it out
    return { ...state, hero: { ...hero, equipment: { hand: equipped === "sword" ? "sword" : null, arm: equipped === "shield" ? "shield" : null } } };
  },
};

export const saveRules: SaveRules<Encounter> = { version: 2, validate, migrations: [wearShieldAndSword] };

export const openSaves = (storage: StorageBackend): SaveStore<World<Encounter>> => createSaveStore<World<Encounter>>({
  storage, version: saveRules.version, prefix: "gatehouse_",
  validate: ({ state }) => validate(state),
  migrations: saveRules.migrations?.map(({ up, ...step }) => ({
    ...step, up: (data) => ({ ...(data as World<unknown>), state: up((data as World<unknown>).state) }),
  })),
});
