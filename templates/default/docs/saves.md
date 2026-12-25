# Saves & Migrations

## Save and load

Create one store per kind of state, once, at startup.

```typescript
import { createAutoSave, createFileStorage, createSaveStore } from "@arcane/runtime/persistence";

const saves = createSaveStore<GameState>({ version: 1, storage: createFileStorage() });

const saved = saves.save(gameState, { slot: "save1", label: "Level 3" });
if (!saved.ok) showMessage(saved.message);

const loaded = saves.load("save1");
if (loaded.ok) gameState = loaded.state;
else showMessage(loaded.message);     // loaded.reason: "corrupt", "future-version", ...

saves.has("save1");                   // true for damaged data too
saves.list();                         // [{ slot, result }], newest first
saves.readRaw("save1");               // the stored text, for a bug report
saves.remove("save1");
```

- Always check `ok`. Only replace live state with `loaded.state`.
- State may hold records, arrays, strings, booleans, finite numbers, null, undefined and `createRng()` handles. A handle continues from its cursor. Anything else, such as a `Map`, a function or `NaN`, makes `save` return `unsupported-state` with the path.
- A slot that cannot be loaded is never overwritten. `save` returns `slot-unreadable`. Use another slot, or call `remove` after asking the player.
- Slot names and prefixes in file storage allow letters, digits, `_` and `-`. Others give `invalid-key`. Tests use memory storage, which accepts any name. Files are in `.arcane/saves/` beside the entry file.
- Two stores on one storage need different `prefix` values.

### Auto-save

```typescript
const autoSave = createAutoSave({
  store: saves, getState: () => gameState, interval: 60, options: { slot: "auto" },
});

// Each frame. Returns undefined when no save was due.
const result = autoSave.update(dt);
if (result && !result.ok) showMessage(result.message);

// The page is hidden or closed, or the window is closed. This may be the last frame
if (isLeaving()) {
  saves.save(gameState, { slot: "auto" });
  paused = true; // A page in the background gets no frames. The next one is when the player is back
}
```

`isLeaving()` comes from `@arcane/runtime/rendering`. It is true in one frame, so there is no need to save every second. A crash gives no such frame. In a test, `playFrame({ leaving: true })` is that frame.

## Change the state of a released game

Raise `version` when old saves would no longer load or would mean something else. Add one migration for each new version and keep the old ones.

```typescript
import type { Migration } from "@arcane/runtime/persistence";

type V1 = { items: { id: string; kind: string }[] };

const migrations: Migration[] = [
  {
    version: 2,
    description: "rename rusty_sword to iron_sword",
    up(data) {
      const s = data as V1;
      return { ...s, items: s.items.map((i) => i.kind === "rusty_sword" ? { ...i, kind: "iron_sword" } : i) };
    },
  },
];

const saves = createSaveStore<GameState>({
  version: 2,
  storage: createFileStorage(),
  migrations,
  validate: (s) => {
    if (!s.items.some((i) => i.id === s.equipped)) throw new Error(`equipped item ${s.equipped} does not exist`);
  },
  missingContent: (s) => s.items.map((i) => i.kind).filter((kind) => !Object.hasOwn(ITEMS, kind)),
});
```

1. **Keep a save file before the change.** Copy its exact text into a test and never regenerate it.
2. **Return the new state from `up`.** It receives a private copy of data from the version before. Throw if the data is not what you expect.
3. **Copy old numbers into the migration.** Do not import current content, which will change again.
4. **Refer to things by stable ID**, not by array position: `equipped: "item_2"`.
5. **Look bonuses up when a rule needs them.** Do not add them to saved numbers, where a later change has to take them out again.

A migration runs once per save. The next `save` writes the current version, and `load` never writes.

### A save of the whole world

A game on `step` often saves its [world](simulation.md): `saves.save(world)`. The world holds the tick, the random cursor and the state, and `up` gets all of it. Change the state inside and keep the rest:

```typescript
import type { World } from "@arcane/runtime/sim";

type HeroV1 = { hp: number };
const addMaxHp = (state: { hero: HeroV1 }) => ({ ...state, hero: { ...state.hero, maxHp: 30 } });

const migrations: Migration[] = [{
  version: 2,
  description: "add hero.maxHp",
  up(data) {
    const world = data as World<{ hero: HeroV1 }>;
    return { ...world, state: addMaxHp(world.state) };
  },
}];

const saves = createSaveStore<World<State>>({ version: 2, storage: createFileStorage(), migrations });
```

`validate` and `missingContent` get the world too. Only the `saves` of `registerAgent`, for [hot reloads](taking-over.md#4-saves-recordings-and-the-running-game), work on the state alone, so keep the step for the state as a function of its own.

To refuse a save that breaks an [invariant](simulation.md) of the game, check it on loading:

```typescript
import { assertState } from "@arcane/runtime/sim";

const checkedSaves = createSaveStore<World<State>>({
  version: 2, storage: createFileStorage(), migrations,
  validate: ({ state }) => assertState(game, state),
});
```

It checks the promises about a `state`, not those about a `step`. The store also refuses to write a state that breaks one, so tell the player when `save` fails.

### Test it

```typescript
import { createMemoryStorage, createSaveStore } from "@arcane/runtime/persistence";

it("loads a version 1 save", () => {
  const storage = createMemoryStorage();
  storage.write("arcane_save_default", V1_SAVE_TEXT);
  const result = createSaveStore<GameState>({ version: 2, storage, migrations }).load();
  if (!result.ok) throw new Error(result.message);   // TypeScript then knows that there is a state
  // Compare result.state with the state a new game would have, then play a turn with a known result.
});
```

## Saves and recordings

A [recording](recordings.md#record-and-replay) holds actions, not results. It replays only with the rules that made it, and `replay` refuses another `revision`. Migrations do not apply to it, even if its start state is migrated. To keep the result of an old recording, replay it with the old game, save, and migrate that save.
