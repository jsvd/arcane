/** How this game is saved. Save files hold the whole world, and a reload hands over the state alone. */
import type { SaveRules } from "../../runtime/agent/index.ts";
import { createSaveStore } from "../../runtime/persistence/index.ts";
import type { SaveStore, StorageBackend } from "../../runtime/persistence/index.ts";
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

export const saveRules: SaveRules<Encounter> = { version: 1, validate, migrations: [] };

export const openSaves = (storage: StorageBackend): SaveStore<World<Encounter>> => createSaveStore<World<Encounter>>({
  storage, version: saveRules.version, prefix: "gatehouse_",
  validate: ({ state }) => validate(state),
  migrations: saveRules.migrations?.map(({ up, ...step }) => ({
    ...step, up: (data) => ({ ...(data as World<unknown>), state: up((data as World<unknown>).state) }),
  })),
});
