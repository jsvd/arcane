# Taking Over a Game

For a game that already works, made by someone else or by you last month. Change one thing and keep the rest. In a small game this takes a few minutes. All of it works in a terminal, without a window.

## 1. Look

| Question | Where to look |
| --- | --- |
| What was going on? | `HANDOFF.md` if there is one, `git log --oneline -10` |
| Is there unfinished work? | `git status` and `git diff`. Edits that you did not make belong to someone. Ask, or commit them on their own. Never discard them |
| Does it work now? | `arcane test` checks types and tests. Write down what already fails |
| What are the numbers? | `src/config.ts`, or `src/content.ts` in a structured game |
| Which rule owns a field? | Search `src/` for its name. With `defineGame` also `arcane explain weapon --writers`. [Which one when](../AGENTS.md#taking-over-a-game) |
| What must stay true? | `arcane understand` lists the invariants. The tests have the rest |
| Do players have saves? | `grep -rn -e createSaveStore -e version: -e revision: src`. Without `createSaveStore` there are none, see [below](#4-saves-recordings-and-the-running-game) |

No git? Run `git init`, then commit everything before you edit.

## 2. Keep a baseline

Play the thing that you will change, and something that must stay the same. The game starts from its own seed, so the same input gives the same game, unless `visual.ts` takes the seed from the clock.

```bash
mkdir -p .arcane   # git ignores it
# A game with actions
arcane call src/visual.ts execute_action '{"name":"equip","args":{"item":"dagger"}}' execute_action '{"name":"attack"}' get_state > .arcane/before.txt
# A game that reads keys: 30 frames to the right, then the state
arcane call src/visual.ts play_frames '{"steps":[{"keys":["ArrowRight"],"frames":30}]}' get_state | grep -v '^{"frame"' > .arcane/before.txt
```

Each action prints its events and what it changed, so one `get_state` at the end is enough. An empty file means that the command failed. So does exit code 1, but not always by mistake: an action that the rules refuse gives `"status":"rejected"` with the reason, stops the calls after it and makes `arcane call` exit with 1. If a refusal belongs to your baseline, make it the last call, and use a second command for `get_state`. In a script with `set -e`, add `|| true`.

Then write down, before the edit: the revision (`git rev-parse --short HEAD`), the command, and **what you expect to change and what not**. "The ogre has 12 HP instead of 15. The goblin fight stays as it is."

If players have saves, also keep one, made by the old code at a point that uses what you will change. Copy its text into a [test](saves.md#test-it), because git ignores the folder `src/.arcane/saves/` where the window saves. Without a window, let a test print it, then delete that test:

```typescript
it("prints a save", () => {
  let world = createWorld(game, { seed: 42 });
  for (const action of actions) world = step(game, world, [action]).world;
  const saves = createSaveStore<typeof world>({ version: 1, storage: createMemoryStorage() });   // as the game does it
  saves.save(world);
  throw new Error(saves.readRaw()!);
});
```

## 3. Change one thing and compare

Find the smallest edit: a number in the config or content file, else the one function that owns the field. Do not tidy up on the way. Run the same command into `.arcane/after.txt`, then:

```bash
git diff --no-index --word-diff --word-diff-regex='[^,{}]+' .arcane/before.txt .arcane/after.txt
arcane test
```

Go through every difference. A new `world` value only says that something in the state differs.

| Difference | What to do |
| --- | --- |
| You wrote it down | Correct the test that says otherwise, by hand, with the number you wrote down |
| Same cause, but not what you wrote, such as a fight that takes as long as before | Your idea of the rule was wrong. Decide if you want the result, and say so in the handoff |
| Something unrelated | A regression. Fix the edit, not the test |

**Leave a test behind** with the start, the inputs and the expected values. Take the edit out once to see it fail. The next person then has your baseline too.

For the balance of a whole game, [compare two versions](testing.md#compare-two-versions) on many seeds. To see how a rule plays out from one tick, use [`compareBranches`](recordings.md#go-back-and-try-something-else).

## 4. Saves, recordings and the running game

**The game has no save store?** Then no player has a save, and the column for old saves does not apply. Do not add a store or a `version` for your change. Still raise `revision` as the table says, and write "Saves: none" in the handoff. A hot reload still needs a migration when the state changes its shape, or start a new game with `{"state":"reset"}`.

| You changed | Old saves | Old recordings |
| --- | --- | --- |
| Drawing, text, sounds | Fine | Fine |
| How a game goes, but nothing that is saved, such as the damage of a sword | Fine | Raise `revision` in `defineGame`. They need the old game |
| A number that saves contain, such as the HP an enemy starts with | Raise the save `version` and [migrate](saves.md#change-the-state-of-a-released-game) | The same |
| A field: added, renamed, moved, another meaning | The same | The same |

- **Recordings are never migrated.** `replay` refuses another `revision`. To look at an old one, check out the commit that made it. A test that keeps its inputs as a list of actions works with any revision, and shows what changed.
- **Load an old save in a test, then play a turn** with `step(checked(game), …)`. Loading alone checks the invariants only if the store has [`assertState`](saves.md#a-save-of-the-whole-world) in its `validate`. Without it, an ogre saved with 13 HP loads into a game where 12 is the maximum, and no one is told.

What survives when you save a file while `arcane dev` runs:

| | Game with `registerAgent({ game, world, commit })` | Any other game, and any with physics |
| --- | --- | --- |
| State, tick, random numbers | Kept | Starts over |
| Menus, camera, log and other variables | Start over | Start over |
| Save files | Not touched | Not touched |

A recorder needs `restore` in `registerAgent`, as in `src/visual.ts` of a structured game, and its recording starts again at the edit.

The kept state needs the migration too. Give it to `registerAgent` as `saves: { version, migrations }`. These get the state alone. If your save files hold the whole world, as in `saves.save(world)`, wrap the same step for the save store: `up: (world) => ({ ...world, state: lowerOgre(world.state) })`, if `lowerOgre` is the `up` of the state.

## 5. When an edit fails

1. The window goes on with the old code. The reason is in the terminal, and in the answer of `hot_reload`. `arcane test` shows type errors and failing tests without a window.
2. **Fix it or go back.** `git diff`, then `git restore src/content.ts` for your own edit only. Do not restore files with work of others.
3. Run the baseline command again. No difference to `before.txt` means that you are back.

If the state changed its shape, or breaks an invariant of the new code, the reload is refused until there is a migration. `hot_reload` with `{"state":"reset"}` starts a new game instead. It does not repair old saves.

## 6. Hand over

Commit the change with its test, and replace `HANDOFF.md`. Short is fine:

```markdown
Revision:  the commit of this file. Rules revision 3, save version 2
Changed:   the ogre has 12 HP instead of 15 (content.ts)
Check:     arcane test: 14 passed. Baseline: arcane call src/visual.ts … get_state
Expected:  ogre fights are shorter. The goblin fight is the same
Saves:     version 1 loads, an ogre above 12 HP is set to 12 (saves.test.ts)
Not done:  nobody played it in a window
Risk:      the ogre may be too easy with the sword
Next:      try 3 attack for the ogre
```

## Without the skills

The skills in `.claude/` are shortcuts. These do the same:

| Skill | Command |
| --- | --- |
| `/check` | `arcane test`, or `arcane check` for types and missing files |
| `/start` | `arcane dev` |
| `/api createSaveStore` | `grep -B12 "function createSaveStore" types/persistence.d.ts` |
| `@arcane-api` | The guides in `docs/` |
| Look at a game without a window | `arcane describe src/visual.ts`, `arcane call src/visual.ts observe`, or [a picture](drawing.md#look-at-it) |

Sound and how it feels need a window and a person. If you have none, write that down as not done.
