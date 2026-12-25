# Save migrations

How saves are versioned, how to write a migration, and how recordings relate to saves. The worked example is [migration.test.ts](../runtime/persistence/migration.test.ts), which runs in Node and embedded V8 in CI.

## What a store does

```ts
import { createFileStorage, createSaveStore } from "@arcane/runtime/persistence";

const saves = createSaveStore<Game>({
  version: 3,
  storage: createFileStorage(),
  migrations: [renameSword, addEquipmentSlots], // to version 2, to version 3
  validate: checkReferences,                    // throws
  missingContent: listUnknownIds,               // returns IDs
});
```

| Step | `load` | `save` |
| --- | --- | --- |
| 1 | Read the slot | Run `validate`, then `missingContent` |
| 2 | Check the format, the metadata and the version | Encode with the [snapshot codec](architecture.md#logical-snapshots) |
| 3 | Decode into a new state | Load what the slot holds. Refuse if that fails |
| 4 | Run each migration on a private copy | Write |
| 5 | Run `validate`, then `missingContent` | |

`load` returns a state only if every step passes, so assign it to live state only when `ok` is true. It never writes. The old version stays in the slot until the game saves there again.

**A game made with `defineGame` uses `createWorldSaves(game, { version, migrations })`** instead. It makes such a store for whole worlds, with migrations that get the state alone, and checks the invariants of the game. A hot reload and a text without a slot go through the same list. [The guide](../templates/default/docs/saves.md#a-game-on-step) shows it, and [the gatehouse](../demos/two-storey-encounter/saves.ts) has three migrations.

## File storage

`createFileStorage()` writes `.arcane/saves/<key>.json` beside the entry file, where the key is the prefix and the slot. Keys allow letters, digits, `_` and `-`. Anything else is refused: `load` and `save` report `invalid-key`, and `has`, `readRaw` and `remove` throw. Headless runs use memory, which accepts any key.

## When a load fails

| `reason` | Cause | What the game can do |
| --- | --- | --- |
| `not-found` | The slot is empty | Start a new game |
| `future-version` | A newer game wrote it | Ask the player to update |
| `migration-failed` | A step threw, returned nothing, or does not exist | Fix the migration and release an update |
| `missing-content` | The state uses IDs the game does not define | Add the content back, or migrate the ID |
| `invalid-state` | `validate` threw | Fix the migration, or the rule that produced the state |
| `corrupt` | The data is damaged | Offer another slot |
| `unknown-format` | Not an Arcane save, or one from 0.26 or earlier | Offer another slot |
| `invalid-key` | The slot name or prefix is not allowed by the storage | Fix the name |
| `storage-failed` | The backend reported an error, such as a file that cannot be read or is not UTF-8 | Read the message and try again |

The stored text is unchanged in every case, and `readRaw(slot)` returns it for a backup or a bug report. `save` refuses such a slot with `slot-unreadable`. Only `remove(slot)` clears it, so ask the player first.

## Write a migration

Raise the version when old data would no longer load or would mean something else: a renamed ID, a moved field, a value that changes its unit. A new balance number needs no version unless saves contain its result.

1. **Keep a save file first.** Before you change the state, save a game that uses the part you will change and copy the exact text into a test. Never regenerate it.
2. **Raise `version` by one and add one step.** `up` receives data of the version before. It must return the new state, and it may edit its argument.
3. **Compare with a fresh state.** Write the state a new game would have at that point, load the old text, and compare. Then play a turn with a known result on both.
4. **Keep every old step.** A version 1 save goes through version 2 on its way to 3. Do not edit a released step, unless it fails.

```ts
import type { Migration } from "@arcane/runtime/persistence";

type Item = { id: string; kind: string };
type V2 = { hero: { hp: number; attack: number; equipped: string | null }; items: Item[] };

const addEquipmentSlots: Migration = {
  version: 3,
  description: "add equipment slots and take the weapon bonus out of attack",
  up(data) {
    const s = data as V2;
    const { hp, attack, equipped } = s.hero;
    const bonuses: Record<string, number> = { wooden_club: 1, iron_sword: 3 }; // as of version 2
    let bonus = 0;
    if (equipped !== null) {
      const item = s.items.find(({ id }) => id === equipped);
      if (!item) throw new Error(`equipped item ${equipped} does not exist`);
      bonus = bonuses[item.kind];
      if (bonus === undefined) throw new Error(`equipped item ${item.kind} has no known bonus`);
    }
    return { ...s, hero: { hp, attack: attack - bonus, equipment: { weapon: equipped, armor: null } } };
  },
};
```

- **Refer to things by stable ID**, never by array position or object identity. Save `equipped: "item_2"`, not `equipped: 1`. An ID for a kind of item (`iron_sword`) names content. An ID for one item (`item_2`) names an entity.
- **Copy old numbers into the step.** Do not import current content. In the example the sword gave 3 in version 2 and gives 4 now, so reading the live table would leave the wrong base attack.
- **Do not store derived values.** A bonus added to a saved number has to be taken out again in every later change. Look it up when a rule needs it.
- **Throw when data is not what you expect.** A guess writes a wrong save that looks right.
- **Do not guard against running twice.** The store writes the current version with each save, so a migrated save skips its old steps. Loading the old file again starts from the same data.
- **Leave RNG handles alone** unless the rules draw in a different order. Moving the handle to another field keeps its cursor.

`missingContent` runs after the last step. Return the IDs that current content lacks, and use `Object.hasOwn(ITEMS, id)` so that an ID such as `toString` does not pass.

## Modules

[Modules](simulation.md#modules) keep their part under their ID, beside the fields of the game. A save has one version for all of it. When a module joins, leaves or changes the shape of its part, raise that version:

```ts
const addArmor: Migration = {
  version: 2, description: "add armor",
  up: (data) => ({ ...(data as object), armor: { points: 4 } }),   // as of version 2, not armor.setup()
};
const removeArmor: Migration = {
  version: 3, description: "remove armor",
  up(data) {
    const { armor: _, ...rest } = data as { armor: unknown };
    return rest;
  },
};
```

Without the first one, an old save loads, and the first rule of the module that runs throws: `the state has no "armor"`. A `validate` that checks for the part refuses the save earlier. Without the second one, the old part stays in the state and in later saves, and nothing reads it. [game.test.ts](../demos/roguelike/modules/game.test.ts) does both.

## Hot reload

`arcane dev` reads the live world with the same rules when the code changes. Give `registerAgent` the `saves` of `createWorldSaves()`, which has the version, migrations and checks for both. The state goes through a store in memory, so save files stay as they are. An unreleased step can be edited until it is right: the reload is refused until then, and the old code goes on. See [Hot Reload](testing-hot-reload.md#a-state-with-another-shape).

## Recordings and save versions

A save holds a state. A [recording](simulation.md#recordings) holds actions, and only the rules can turn those into a state. Three versions are involved:

| Version | Owner | Changes when |
| --- | --- | --- |
| Snapshot format | Engine | The encoding of plain values changes |
| Save version | Game | The shape or meaning of the state changes |
| Rules and content revision, `revision` in `defineGame` | Game | Any action could lead to a different state |

- **A new save version is always a new rules revision.** The reverse is not true. Giving the sword 4 attack instead of 3 needs no migration by itself, but it changes the result of every recorded fight.
- **Recordings are never migrated.** Play one only with the rules and content that made it. A migrated start state is not enough: the test shows a version 1 turn ending differently on the version 3 rules.
- **To keep the result of an old recording**, replay it with the old game, save the final state, and migrate that save.
- **A new recording may start from a migrated save.** Give the loaded world to the recorder: `createRecorder(game, { world })`. The recording then contains it.

A recording carries the revision, and `replay` refuses a game with another one. The save version is not in it, so raise `revision` with it.

## Limits

- There is no checksum. A changed digit that still parses is caught only if `validate` rejects it.
- `validate` and `missingContent` check what you write in them. Without them, any well-formed state loads. `validate: (state) => assertState(game, state)` checks the [invariants](simulation.md#invariants) of a game on `step`. Like every `validate`, it also refuses to save a state that breaks one.
- File storage keeps one save per slot, not a history. A write goes to a temporary file that is then renamed over the save, so a crash or a full disk leaves the previous save. A crash can leave a `.tmp` file, which is never listed. The next write of that slot replaces it.
- File storage expects one running game per save folder. Two that write one slot at the same moment can damage it.
- On a file system that ignores case, which is the default on macOS and Windows, slots that differ only in case are the same file.
