/** How this game is saved. Save files hold the whole world, and a reload hands over the state alone. */
import type { SaveRules } from "../../runtime/agent/index.ts";
import { createSaveStore } from "../../runtime/persistence/index.ts";
import type { Migration, SaveStore, StorageBackend } from "../../runtime/persistence/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import type { Space, Spot } from "../../runtime/spatial/index.ts";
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

const tiles = (gx: number, gy: number, w = 1, h = 1) => ({ x0: gx * 64, y0: gy * 64, x1: (gx + w) * 64, y1: (gy + h) * 64 });
/** The building as of version 3. It is not taken from level.ts, which will change again. */
const NORTH_STAIRS: Space = {
  solids: [
    { id: "ground", area: tiles(0, 0, 5, 5), bottom: -16, top: 0 },
    { id: "upper", area: tiles(0, 0, 5, 5), bottom: 176, top: 192, holes: [tiles(1, 0, 3), tiles(3, 3, 2)] },
    { id: "stairs.1", area: tiles(1, 0), bottom: 0, top: 48 },
    { id: "stairs.2", area: tiles(2, 0), bottom: 0, top: 96 },
    { id: "stairs.3", area: tiles(3, 0), bottom: 0, top: 144 },
    { id: "east-wall", area: { x0: 320, y0: 0, x1: 336, y1: 320 }, bottom: -16, top: 256 },
    { id: "low-wall", area: { x0: 128, y0: 64, x1: 144, y1: 192 }, bottom: 0, top: 48 },
  ],
  connections: [{
    id: "stairs", kind: "stairs",
    path: [["ground", 0], ["stairs.1", 1], ["stairs.2", 2], ["stairs.3", 3], ["upper", 4]].map(([surface, gx]) => ({ surface: String(surface), area: tiles(Number(gx), 0) })),
  }],
};
/** Tile (3, 1), the only one that could break. */
const CRACK = tiles(3, 1);

const moveStairs: Migration = {
  version: 3,
  description: "the stairs are at the north wall instead of the east wall",
  up(data) {
    type Old = Pick<Encounter, "space" | "hero" | "guard" | "key">;
    const { space, hero, guard, key, ...state } = data as Old;
    const broken = space.solids.find(({ id }) => id === "upper")!.holes!.some(({ x0, y0, x1, y1 }) => x0 === CRACK.x0 && y0 === CRACK.y0 && x1 === CRACK.x1 && y1 === CRACK.y1);
    const solids = NORTH_STAIRS.solids.map((solid) => solid.id === "upper" && broken ? { ...solid, holes: [...solid.holes!, CRACK] } : solid);

    /**
     * The old steps, at (4, 3) to (4, 1), take along who stands on them. Where the new ones are, one stands on
     * them, whether under the floor or over it before. The tile decides, because old saves can have another name
     * for a step: version 2 took that of any surface of the same height.
     */
    const move = (spot: Spot): Spot => {
      const step = spot.gx === 4 && spot.gy >= 1 && spot.gy <= 3 ? 4 - spot.gy : spot.gy === 0 && spot.gx >= 1 && spot.gx <= 3 ? spot.gx : 0;
      return step ? { surface: `stairs.${step}`, gx: step, gy: 0 } : spot;
    };
    const at = move(hero.at);
    const to = move(guard.at);
    // Two who were over each other may meet on one step. Then the guard starts from its post
    const meet = guard.hp > 0 && to.surface === at.surface && to.gx === at.gx && to.gy === at.gy;
    return {
      ...state, space: { ...NORTH_STAIRS, solids },
      hero: { ...hero, at },
      guard: { ...guard, at: meet ? { surface: "upper", gx: 0, gy: 1 } : to, dazed: meet ? 0 : guard.dazed, seen: guard.seen && move(guard.seen) },
      key: typeof key === "string" ? key : move(key),
    };
  },
};

const addBat: Migration = {
  version: 4,
  description: "a bat that flies",
  up(data) {
    const state = data as Pick<Encounter, "hero" | "guard">;
    // Its perch, or the next tile if someone stands there. Two people cannot take three tiles
    const at = [4, 3, 2].map((gx): Spot => ({ surface: "upper", gx, gy: 4 }))
      .find((spot) => [state.hero.at, state.guard.at].every((other) => other.surface !== spot.surface || other.gx !== spot.gx || other.gy !== spot.gy))!;
    return { ...state, bat: { at, hp: 1, rest: 0 } };
  },
};

export const saveRules: SaveRules<Encounter> = { version: 4, validate, migrations: [wearShieldAndSword, moveStairs, addBat] };

export const openSaves = (storage: StorageBackend): SaveStore<World<Encounter>> => createSaveStore<World<Encounter>>({
  storage, version: saveRules.version, prefix: "gatehouse_",
  validate: ({ state }) => validate(state),
  migrations: saveRules.migrations?.map(({ up, ...step }) => ({
    ...step, up: (data) => ({ ...(data as World<unknown>), state: up((data as World<unknown>).state) }),
  })),
});
