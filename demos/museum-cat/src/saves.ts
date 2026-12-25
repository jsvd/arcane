/**
 * What is written down: the progress over all rooms, and the room that is played, so that a player who closes the page goes
 * on where they were. Both have a version of their own, because they change for different reasons.
 *
 * Changed `Progress` or `State`? Raise its version here, add a migration, and copy a save of the old version into
 * `old-saves.ts`. docs/save-migrations.md says how.
 */
import { createFileStorage, createSaveStore } from "../../../runtime/persistence/index.ts";
import type { Migration, StorageBackend } from "../../../runtime/persistence/index.ts";
import { assertState } from "../../../runtime/sim/index.ts";
import type { World } from "../../../runtime/sim/index.ts";
import { game } from "./game.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { SOUND } from "./progress.ts";
import type { Progress } from "./progress.ts";
import type { State } from "./state.ts";

/** A room that somebody is in. `plan` says how the room looked, because a save of a room that was changed since is of no use. */
type Visit = Readonly<{ world: World<State>; plan: string }>;

const planOf = (level: string): string => {
  const { map, things, vases, cushion, door, guards, lights, dogs } = levelOf({ level }).data;
  return JSON.stringify([map, things, vases, cushion, door, guards, lights, dogs]);
};

const PROGRESS_VERSION = 3;
const progressMigrations: Migration[] = [
  {
    version: 2,
    description: "add which rooms were won unseen, and what the player knows",
    // Whoever has won a room knows the keys. That it was won unseen, nobody has written down.
    up(data) {
      const old = data as { best: Record<string, number>; sound: number; lessMotion: boolean };
      const many = Object.keys(old.best).length > 0 ? 1000 : 0;
      return { ...old, unseen: [], practice: { walk: many, sneak: many, paw: many, meow: many, jump: Object.hasOwn(old.best, "shelves") ? many : 0 } };
    },
  },
  {
    version: 3,
    description: "add how loud the music is",
    // As usual. Whoever has turned the sounds down hears less of the music too.
    up: (data) => ({ ...(data as object), music: SOUND.usual }),
  },
];

const VISIT_VERSION = 1;
const visitMigrations: Migration[] = [];

export function createSaves(storage: StorageBackend = createFileStorage()) {
  const progress = createSaveStore<Progress>({
    version: PROGRESS_VERSION, storage, prefix: "museum_cat_progress_", migrations: progressMigrations,
    validate: ({ best, sound, music }) => {
      for (const loud of [sound, music]) if (!(loud >= 0 && loud <= SOUND.most)) throw new Error(`the sound is ${sound}, the music ${music}`);
      for (const [id, ticks] of Object.entries(best)) if (!(ticks > 0)) throw new Error(`the best time of ${id} is ${ticks}`);
    },
  });
  const visit = createSaveStore<Visit>({
    version: VISIT_VERSION, storage, prefix: "museum_cat_visit_", migrations: visitMigrations,
    validate: ({ world: { state }, plan }) => {
      if (!LEVEL_IDS.includes(state.level)) throw new Error(`there is no room ${state.level} any more`);
      if (plan !== planOf(state.level)) throw new Error(`the room ${state.level} was changed`);
      assertState(game, state);
    },
  });
  return {
    /** Null if there is none, or none that can be read. A save that cannot be read is kept beside the new one. */
    loadProgress(): Progress | null {
      const loaded = progress.load();
      if (loaded.ok) return loaded.state;
      const raw = progress.readRaw();
      if (raw !== null) { storage.write("museum_cat_unreadable", raw); progress.remove(); }
      return null;
    },
    /** Returns whether it is written. A browser may forbid it or be full, and then the game goes on without. */
    saveProgress: (state: Progress): boolean => progress.save(state).ok,
    /** The room that was left in the middle. A room that has changed since starts again from its door, which is no loss of more than minutes. */
    loadVisit(): World<State> | null {
      const loaded = visit.load();
      if (loaded.ok) return loaded.state.world;
      visit.remove();
      return null;
    },
    saveVisit: (world: World<State>): boolean => visit.save({ world, plan: planOf(world.state.level) }).ok,
    forgetVisit: (): void => visit.remove(),
  };
}
export type Saves = ReturnType<typeof createSaves>;
