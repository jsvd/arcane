# A six-turn encounter

Use this [#43 baseline](https://github.com/jsvd/arcane/issues/43) to compare a rule change with the same inputs. The [fixture](encounter.ts) is a game for [`step`](../../docs/simulation.md). Its actions call the hero's half of the demo's `movePlayer`, and its `enemies` system calls the other half. Only this fixture adds equipment and Focus.

## Run from the repository root

```sh
node --test demos/roguelike/*.test.ts demos/roguelike/modules/*.test.ts
node scripts/check-encounter.mjs
cargo run -- dev demos/roguelike/encounter-visual.ts
```

The first command checks the expected trace and the generated control. The second runs headlessly, plays the viewer frame by frame with key presses, checks the HUD text it draws and prints one JSON record per action. The third opens the native viewer. Use **Space** to advance, **Tab** to switch routes and restart, and **R** to restart the selected route. **F** [forks](../../docs/simulation.md#seek-and-fork) onto the other route, one turn back if this one is complete, and **B** shows the next branch. A route ends at step six. **C** [compares other rules](#other-rules-for-the-skeleton).

## Armor and poison

[modules/](modules) adds two features without touching the encounter. [armor.ts](modules/armor.ts) takes 2 off hits on the hero until it is worn out. [poison.ts](modules/poison.ts) makes a hit cost 1 HP for three more turns and doubles the next one, and has an antidote. Neither knows of the other, and [game.ts](modules/game.ts) says that armor comes first. How they work: [Modules](../../docs/simulation.md#modules).

The encounter offers three things to them: every hit asks for `damage` before it lands, `hurt` takes HP, and `waited` passes a turn. Its own rules never emit the last two. The viewer shows the plain encounter.

## Saved failures

[failures/](failures) holds three runs that the tests play again. [How they work](../../docs/simulation.md#saved-failures).

```sh
node scripts/replay-failure.mjs demos/roguelike/failures/*.json
```

| File | Expects | What it shows |
| --- | --- | --- |
| `generated-hero-hp.json` | fails | Dungeon seed 1: the hero ends at -1 HP after twelve written inputs ([#22](https://github.com/jsvd/arcane/issues/22)) |
| `encounter-skeleton-hp.json` | fails | The last hit leaves the skeleton below zero. Shortened from 7 steps to 6 |
| `generated-shared-spawn.json` | passes | Dungeon seed 2 once put two enemies on one tile ([#21](https://github.com/jsvd/arcane/issues/21)) |

"HP is never below zero" is a [policy for these examples](hp-policy.ts), not a combat rule. [generated.ts](generated.ts) is the generated dungeon as a game for `step`.

## Scripted players

[balance.ts](balance.ts) has three players for the generated dungeon and the corpus they play. `random-legal` picks any legal move, `stairs-first` takes a shortest way, and `cautious` lets enemies come so that it hits first. The last two know the whole map.

```sh
node scripts/compare-policies.mjs --seeds 40 --out /tmp/corpus
```

This changes the hero's attack from 5 to 6 and compares the same seeds. [What the numbers mean, and a larger run](../../docs/simulation.md#comparing-versions-of-a-game). Damage can pass the hero's 20 HP, because the last hit does not stop at zero. `collapsedRoguelike` closes corridor tiles, so some of its levels are blocked and must be replaced.

## Other rules for the skeleton

[encounter-rules.ts](encounter-rules.ts) makes the encounter with a shorter `alertRadius`, or with a skeleton that steps back when it has fewer HP than `retreatBelow`. They are examples for the tool, not proposals. Tuning the enemy is the [experiment](experiments/README.md).

```sh
node scripts/compare-branches.mjs --rules short-sight
node scripts/compare-branches.mjs --rules retreat --field state.game.player.hp --out /tmp/branches
node scripts/compare-branches.mjs --rules retreat --policy fighter
node scripts/compare-branches.mjs --rules unchanged     # the control: nothing differs
```

From turn 2 with the rest of the damage route:

| Rules | First difference | At turn 6: hero x, HP, skeleton x, HP |
| --- | --- | --- |
| Usual | None | 5, 16, 6, 2 |
| `alertRadius` 4 | Turn 3: the skeleton stays at 9 | 6, 20, 7, 10 |
| `retreatBelow` 3 | Turn 6: it has 2 HP and steps back instead of hitting | 5, 20, 7, 2 |

In the viewer, **C** plays the rest of the route with the usual and the next other rules and shows the first difference. **1** or **2** takes over that branch there. Then the arrow keys move, **E** draws the sword and **Q** is Focus. **X** drops both and goes back to the run, which waited. [What agents can do with it](../../docs/agent-tooling.md#comparing-rules-in-a-running-game).

## One session with all of it

[check-session.mjs](../../scripts/check-session.mjs) changes the encounter while it runs, and gets the original back. You can do the same by hand: everything but the first two rows is a key in the viewer or an edit of [encounter.ts](encounter.ts).

```sh
cargo build && node scripts/check-session.mjs     # needs Xvfb and Vulkan
```

| Do | See |
| --- | --- |
| Space twice, and `pause` as an agent | Turn 2, before the skeleton sees the hero. Hero 20 HP, skeleton 10 |
| `compare_branches` and `resume_branch` with `"tick": 1` | Turn 1: the sword, but no Focus yet. `discard_branches` goes back to turn 2 |
| **F**, then Space four times | The fork escapes over the stairs. **B** goes back to turn 2 |
| Save `encounter.ts` with a syntax error | Refused. The old rules go on at turn 2 |
| Add a field to the state in `setup` | Refused, because no migration says what it is in turn 2 |
| Give the sword 3 more attack instead of 1 | Loaded, still turn 2. The hit on turn 6 would now take all 10 HP |
| **C** until it compares `short-sight`, then **2** | The first difference is at turn 3, where the skeleton stays at 9. Play on there, and **X** goes back to turn 2 |
| Undo the edit, then Space four times | The damage route ends as in the table below: 16 HP against 2 |

## Expected trace

The fixed 12 × 7 room has a wall border and stairs at (5,4). The hero and a single visible skeleton start seven tiles apart, just outside the six-tile pursuit range. Both stay on row 3 until escape. The RNG starts at seed 1. Equipping the sword and activating Focus each consume one wait. Focus adds two attack points for the next four turns. Attack is worked out when it is needed. The table shows its value after the turn, so the hit on turn 6A still uses 8.

| Turn | Input | Hero x | Enemy x | Attack | Focus left | Ordered events |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 0 | Start | 2 | 9 | 5 | 0 | Dagger equipped, hero 20 HP, skeleton 10 HP |
| 1 | Equip | 2 | 9 | 6 | 0 | Equip sword |
| 2 | Focus | 2 | 9 | 8 | 4 | Focus begins |
| 3 | Right | 3 | 8 | 8 | 3 | Hero moves, skeleton pursues |
| 4 | Right | 4 | 7 | 8 | 2 | Hero moves, skeleton pursues. Reload here |
| 5 | Right | 5 | 6 | 8 | 1 | Hero moves, skeleton pursues |
| 6A | Right | 5 | 6 | 6 | 0 | Deal 8, take 4, Focus ends. Hero 16 HP, skeleton 2 HP |
| 6B | Down | 5 | 6 | 6 | 0 | Step onto stairs, win before retaliation, Focus ends. HP stays 20 and 10 |

The [test](encounter.test.ts) also checks a normal generated game at seed 1 with unique spawns. Seed 2 is the separate [overlap reproduction](https://github.com/jsvd/arcane/issues/21). At the baseline revision, enemy_27 and enemy_28 share (33,36). That defect is deliberately outside this fixture.

## Who changes what

[encounter.manifest.json](encounter.manifest.json) lists the encounter's rules, events and fields, with who reads and writes each field on the two routes. [How to read it](../../docs/simulation.md#manifest). It holds line numbers, so it changes with most edits to `encounter.ts`, `roguelike.ts` or `fov.ts`. A test fails until it is current:

```sh
node scripts/update-manifest.mjs   # then review the diff
```

## Reload at turn four

Step four times, then change a rule in [encounter.ts](encounter.ts) or the text in [encounter-visual.ts](encounter-visual.ts) and save. The encounter goes on at turn four with the same HP, weapon, Focus and positions. The route shown is Damage again, the events say "Reloaded at turn 4.", and earlier turns and other branches are gone, because they are not in the world. If the edit does not work, the old encounter goes on. [check-reload.mjs](../../scripts/check-reload.mjs) does this in a real window at turn five. See [Hot Reload](../../docs/testing-hot-reload.md).

The fixed route consumes no randomness, and the headless script checks that the cursor stays at the seed. The separate [snapshot tests](snapshot.test.ts) explicitly restore both outcomes from turn four and compare 100 RNG-driven moves from a generated dungeon with uninterrupted play. These use the [logical snapshot codec](../../docs/architecture.md#logical-snapshots).

## Two isolated edits

Baseline engine [v0.26.1](https://github.com/jsvd/arcane/tree/b0a82cbdc354f8f12b1b68486f00688c3dfa3bbe), Node 24.24.0 on Linux x64, TypeScript 5.9.3 for explicit strict checks. This is the Arcane pilot for [#38](https://github.com/jsvd/arcane/issues/38). It makes no comparison with other stacks.

Two fresh GPT-6.2 Sol sessions at medium reasoning each received the same local game and runtime subset, a 120-second budget and a request to change only `roguelike.ts` and smoke-test with Node. The second started from the first edit. The encounter and original roguelike tests were held out until after editing. Elapsed edit time runs from the session's first timestamp to the modified file's last write. Setup and verification are excluded.

| Change in a disposable copy | Edit time | Diff | First divergence | Damage / Escape at turn 6 |
| --- | ---: | --- | --- | --- |
| Unchanged | — | — | None | 16 HP playing / 20 HP won |
| Raise pursuit radius from 6 to 7 | 9.77 s | +1 −1 | Turn 1 vs baseline. Skeleton moves during equip | 16 HP playing / 16 HP playing |
| Keep radius 7. Retreat one tile on the dominant axis below 25% HP, wait if blocked | 24.02 s | +21 −24 | Turn 5 vs radius 7. Wounded skeleton retreats instead of hitting | 20 HP playing / 20 HP playing |

Only the enemy turn in [roguelike.ts](roguelike.ts) changed. The radius session consulted dungeon, visibility and state APIs and completed its smoke test in 26.92 s including editing. The retreat session stopped after writing the edit. The coordinator checked movement, adjacency and range separately. No end-to-end time for that session or token totals were available.

Both edits left the 28 original tests green. The two fixed trace assertions and the generated control caught changes in both copies. Both prefix replay tests still passed. Replaying a changed rule consistently can still produce the wrong outcome. Recovery consisted of discarding the two copies and rerunning the untouched baseline. No expected values were updated.

## Enemy spawns and generator versions

No two enemies start on one tile, and none starts on the hero. A spawn that draws a taken tile moves to the next free tile of its room, row by row, wrapping once. A spawn in a full room is skipped. Generation does not fail or retry. The rooms this generator makes have at least 16 tiles for two enemies, so only hand-built dungeons can fill one.

```sh
node scripts/sweep-spawns.mjs   # seeds 1 to 10,000; the tests cover 1 to 500
```

**Generator version 2.** Version 1 is v0.26.1 and earlier. Seeds are not stored with a generator version, so a replay recorded as a seed plus inputs cannot say which one it needs. Where version 1 stacked enemies (3,400 of seeds 1–10,000), version 2 moves the later enemy, and a replay of that seed can diverge. Other seeds generate the same state. The random stream is the same for every seed. Saved snapshots store positions, so loading one does not move anything.

## Next experiment

The [enemy experiment brief](experiments/README.md) fixes the goals, limits and seeds for [#53](https://github.com/jsvd/arcane/issues/53). It uses this room and the same `movePlayer`.
