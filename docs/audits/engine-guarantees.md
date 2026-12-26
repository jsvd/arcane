# Engine guarantees: evidence and limits

For [#62](https://github.com/jsvd/arcane/issues/62). It feeds the decision in [#46](https://github.com/jsvd/arcane/issues/46). Based on revision `a283964`, 24 December 2026. The [state audit](state-ownership.md) covers ownership and design.

**Updated 24 December 2026, after the store was removed.** The player, agent, preview and rewind contracts now run on [`step`](../simulation.md). Rows and cases about observers, transactions and the component index were replaced or dropped.

**A green run means the examples below behave as stated.** It proves nothing for other games, inputs or state sizes. [What a check shows](../verification.md) compares the kinds of evidence.

## Tested guarantees

Tests marked **C** are in [contracts.test.ts](../../runtime/testing/contracts.test.ts) and those marked **P** in [play-contract.test.ts](../../demos/roguelike/play-contract.test.ts). Faults are defined in [check-faults.mjs](../../scripts/check-faults.mjs).

| Guarantee | Independent evidence | Tested domain | Fault caught |
| --- | --- | --- | --- |
| Player, agent, replay, a session and a resumed save give the same turns | C: a six-turn fight worked out by hand, with dice computed outside the engine | One fight, seed 7 | `lost-cursor` |
| An agent action reports the same events as a player step | C: a hand-written event list with causes. [sim.test.ts](../../runtime/agent/sim.test.ts) | One fight | `agent-bypasses-commit`, `single-reaction` |
| A preview leaves state and dice alone | C: both actions previewed before each turn. | One fight | `preview-commits` |
| Rewind restores state and dice | C: the same fight three times | One fight | None |
| A search finds a shortest win, and the plan works in the live game | C: every sequence of up to 8 inputs, played on plain numbers | 511 sequences, two inputs | `search-ignores-rng` |
| A truncated search never reports a negative | C: 16 state limits. [search.test.ts](../../runtime/testing/search.test.ts): 300 random games | Up to 7 states and 5 ticks per random game | `truncated-search` |
| A search of every state counts them, finds a shortest way to the goal and a shortest way into a dead end | [explore.test.ts](../../runtime/testing/explore.test.ts): distances between all rooms by relaxation. [key-puzzle.test.ts](../../demos/key-puzzle/key-puzzle.test.ts): tiles and steps counted on the map | 400 random games of 2 to 8 states. Two levels, 41 and 59 states | `one-way-is-enough`, `search-ignores-inventory`, `search-counts-ticks`, `search-ignores-rng` |
| A search that was cut short never says that there is no way, and never passes what it did not cover | explore.test.ts: the same distances | 400 random games, each with a state limit and a step limit | `cut-exploration-passes`, `frontier-is-dead-end` |
| A dead end found by a search is saved and breaks again in the same way | [failures.test.ts](../../demos/key-puzzle/failures.test.ts): the five steps counted on the map | One saved file | `lost-code` |
| A save from version 1 or 2 loads as the equivalent version 3 state and plays the same turns | [migration.test.ts](../../runtime/persistence/migration.test.ts): two turns worked out by hand, from frozen save files | One game, two migrations | `unstamped-save` |
| Data that cannot be loaded is diagnosed and never overwritten by a save | Same file: the stored text compared before and after | 11 kinds of bad save, and one save cut at every length | `overwritten-original` |
| A refused or failed step changes nothing | [sim.test.ts](../../runtime/sim/sim.test.ts) | Plain data. Writes outside the state are not covered | `refused-action-runs`, `editable-state` |
| No two units spawn on one tile | Direct occupancy check | Seeds 1–500 in tests, 1–10,000 in the sweep | `stacked-spawns` |
| Living units never share a tile or enter a wall | P: direct occupancy check each turn | One route per dungeon, seeds 1–20 | `stacked-moves` |
| `findPath` returns the shortest route to the stairs | P: flood fill over the tiles | Seeds 1–20, 50 × 40, unit cost | `short-path-search` |
| `findPath` returns a cheapest route, or says that a limit stopped it | [guarantees.test.ts](../../runtime/pathfinding/guarantees.test.ts): repeated relaxation over every tile | 1,600 random 9 × 9 maps, without diagonals and with each rule for corners, with and without tile costs of 1 to 4. One maze of 150 × 151 | `greedy-search`, `stopped-search-says-no`, `between-two-walls`, `diagonal-has-two-prices` |
| `distanceField` says for every tile what `findPath` finds, and walking along `next` costs that much | [field.test.ts](../../runtime/pathfinding/field.test.ts): `findPath` from every tile, and a walk with prices of its own | 1,600 random 7 × 7 maps, with the same variants | `field-charges-wrong-tile`, `last-digits-choose-the-way` |
| Of two free tiles, `fieldOfView` lets both see each other or neither, and it sees what rays reach | [view.test.ts](../../runtime/pathfinding/view.test.ts): every pair both ways. Rays between all edges, for each tile on its own. [view.test.ts](../../demos/roguelike/view.test.ts) of the roguelike: the old view must fail | 200 random 16 × 16 maps and 20 generated dungeons, radius 8. Rays: 200 random 17 × 17 maps, one tile each | `one-sided-view`, `view-through-corners` |
| The same actions per tick give the same world at any frame rate, with stalls and pauses | [ticker.test.ts](../../runtime/sim/ticker.test.ts): a plain loop of steps. [breakout.test.ts](../../demos/breakout/breakout.test.ts) | Five cadences, 200 ticks. Four for breakout, 600 ticks | `repeated-press`, `endless-catch-up` |
| A replay reports the first tick, field, values and actions that differ | [recording.test.ts](../../runtime/sim/recording.test.ts): changed rules with the difference worked out by hand | One game, six ticks | `unhashed-cursor`, `refusal-overlooked`, `mixed-branches` |
| A recording is refused with the wrong rules, and rules cannot read devices or native physics | Same file | Wrong ID, revision and rate. Nine functions | `wrong-rules-replayed`, `rules-read-devices` |
| Node and embedded V8 give the same state after every tick | [check-parity.mjs](../../scripts/check-parity.mjs): the world of every tick, recorded in Node | 38 runs, 16,739 ticks, on [three systems](#macos-and-windows) | None. A control with its last bit changed runs each time |
| A refused action changes nothing in a step | [invariants.test.ts](../../runtime/sim/invariants.test.ts): results changed by hand. `engine.rejection-is-atomic` in random play | Card battler, encounter and structured template, 100 random games each | `refusal-costs-a-turn`, `refusal-spends-dice` |
| An invariant means the same in a live step and in random play | [random-play.test.ts](../../runtime/testing/random-play.test.ts): the found and the shortened game, saved, loaded, replayed and finished with `checked` | One game with a known shortest failure | `unchecked-live-step` |
| A check that never applied or did not finish is not a pass, and only a proof is `proved` | [report.test.ts](../../runtime/testing/report.test.ts): every method with every cause | 4 methods, 5 causes | `vacuous-pass`, `unfinished-pass`, `tested-is-proved` |
| The transfer rule keeps its promises for any balances and any number of accounts, **under listed assumptions** | [verified-transfer.md](verified-transfer.md): Z3 on the rule. [verified-transfer.test.ts](../../demos/verified-transfer/verified-transfer.test.ts): plain code against the game | The rule: all cases. The game: 15,104 cases | `rule-runs-differently`, `unknown-is-proved`, `other-code-is-proved` |
| A failing game is shortened to one that fails in the same way | random-play.test.ts: shortest games worked out by hand | Three games | `shrunk-to-another-error` |
| Card battler never loses or copies a card | Random play with an invariant over all zones | 100 random games of up to 100 steps | `duplicated-card` |
| Height queries give the exact answer, and edges and ties do not depend on the order of the data | [reference.test.ts](../../runtime/spatial/reference.test.ts): counting unit cubes. [ruin.test.ts](../../demos/two-storey-ruin/ruin.test.ts): values worked out by hand | 400 random worlds of 6 × 6 × 6 units with up to 7 volumes, and one level | `shared-edge`, `touch-collides`, `holes-one-by-one`, `ties-by-position`, `far-floor-first` |
| A traced line reports exactly the volumes it goes through, nearest first, with ties by ID | [trace-reference.test.ts](../../runtime/spatial/trace-reference.test.ts): single points in exact whole numbers. [sight.test.ts](../../demos/two-storey-ruin/sight.test.ts) and [trace.test.ts](../../runtime/spatial/trace.test.ts): values worked out by hand | 6,000 lines in 500 worlds of 6 × 6 × 6 units, 500 lines at the largest coordinates, and one level | `line-hits-upper-faces`, `line-ignores-holes`, `blockers-by-position`, `limit-too-large`, `glass-stops-sight` |
| A level at height 0 is drawn and picked where flat isometric maps are | [spatial.test.ts](../../runtime/spatial/spatial.test.ts): the sprites of `drawIsoTilemap` and the tiles of `worldToGrid` | One 6 × 5 map, 97,263 pixels | `tile-corner-drawn` |
| Stacked floors, walls and actors are drawn in the order in which a line of sight meets them. A cutaway leaves nothing in front of an actor. A click gives what is drawn there, with the ID that movement uses | [iso-stack-reference.test.ts](../../runtime/spatial/iso-stack-reference.test.ts): lines of sight in small steps. [bridge.test.ts](../../demos/two-storey-ruin/bridge.test.ts) and `check-stacked-floors.mjs`: three frames made by such lines, against recorded sprites and a real window. [iso-stack.test.ts](../../runtime/spatial/iso-stack.test.ts): values worked out by hand | 80 random worlds of 3 × 3 × 3 tiles with 40 lines each. One bridge at 9 times, with three cameras in the window. Boxes that hide each other in a circle did not occur | `height-out-of-order`, `holes-drawn-shut`, `cuts-the-floor-behind`, `click-behind-the-wall`, `pick-by-position` |
| A corpus does not depend on the order of its seeds or the number of workers | [corpus.test.ts](../../runtime/testing/corpus.test.ts) and [balance.test.ts](../../demos/roguelike/balance.test.ts): the seeds in parts and backwards. `compare-policies.mjs --check`: real workers | 7 hand-made corridors, 12 dungeons, 3 policies | `corpus-follows-workers`, `shared-policy-stream` |
| Games of a corpus are played and judged correctly | corpus.test.ts: fates worked out by hand. [The trials of #53](../../demos/roguelike/experiments/corpus.test.ts), which have their own loop | 7 seeds, and 32 trials | `blocked-level-played`, `budget-is-defeat`, `blocked-left-out`, `unlike-pairs` |
| The 95% intervals are what they claim | [estimate.test.ts](../../runtime/testing/estimate.test.ts): Wilson's formula by hand, the binomial distribution, and how often the true mean is inside | 400 samples of 40 skewed values | `certain-from-two`, `narrow-interval` |
| A path over several floors is a cheapest one, consists of legal steps and does not depend on the order of the data. A step is legal exactly when the body fits all the way | [movement-reference.test.ts](../../runtime/spatial/movement-reference.test.ts): a body pushed through unit cubes, and repeated relaxation. [navigation.test.ts](../../demos/two-storey-ruin/navigation.test.ts): lengths counted by hand | 200 random levels of 4 × 4 tiles with two floors, stairs, walls and actors. One level | `bottomless-drop`, `through-the-ceiling`, `jump-to-the-next-tile`, `one-way-both-ways`, `heads-are-floors`, `same-place-twice` |
| A promise that was removed, narrowed or changed, a new assumption and a lower limit are listed for review, although names and revisions stay the same | [inventory.test.ts](../../scripts/promises/inventory.test.ts): one change at a time, with the expected lines written by hand. [pull-request.test.ts](../../scripts/promises/pull-request.test.ts): edits to a copy of the repository | One small game, and one pull request with four weaker promises | `same-name-same-promise`, `removed-promise-unseen`, `assumption-is-progress` |
| A check that did not finish cannot be recorded as reviewed, and a proof does not count after its files changed | pull-request.test.ts | One check without time, one lost file, one changed file | `unfinished-check-accepted`, `stale-proof-counts` |
| A compiled level is what its maps say, and broken ones are refused with room, object and tile | [level.test.ts](../../runtime/spatial/level.test.ts): each tile of random maps, and 21 broken levels with the answer written out. [The ruin](../../demos/two-storey-ruin/level.test.ts) against the literal from before | 200 random maps up to 7 × 7, one kind of mistake at a time, and one level | `dangling-room`, `overlap-in-a-hole`, `problem-in-level-tiles`, `stairs-with-a-gap`, `locked-in` |
| Decoration ends when the space runs out, and changes neither the layout nor the places nor the dice | The same files: free tiles counted by hand, and a fight that compiles its level in `setup` | 6 densities in a room, 5 in the fight, 50 seeds | `foliage-takes-space`, `foliage-reshuffled`, `shared-foliage-stream`, `foliage-on-everything` |
| An asset build that fails, at any write, leaves a whole build that a game can load | [build.test.ts](../../runtime/assets/build.test.ts): a disk that fails at each write in turn, and sheets compared with drawings | One small manifest, 22 kinds of mistake | `sheet-published-last`, `unchecked-sprites-published`, `shared-padding` |
| An asset build makes only what depends on a change, and never loses hand-made work | Same file: lists of what was made. [build-assets.test.mjs](../../scripts/build-assets.test.mjs): the command on real files, without a network | The same manifest, and the knight | `everything-rebuilt`, `stale-image-kept`, `stale-fix-applied`, `hand-edit-overwritten` |
| Collision shapes and points are where the sprite is drawn, also when flipped | [atlas.test.ts](../../runtime/rendering/atlas.test.ts) and [knight.test.ts](../../demos/knight/knight.test.ts): positions worked out by hand | Two sprites, without rotation | `flipped-off-the-pivot` |
| A ball has a contact with a polygon exactly when it is near enough, and the contact consists of real numbers | [narrow.test.ts](../../runtime/physics/narrow.test.ts): distances to a block worked out apart from the solver. [What Kani proved for the Rust physics](physics-guarantees.md#claim-by-claim) and what is left of it | One block of 100 × 20 with every ball on whole numbers in two ranges, 146,580 and 103,212 balls. 60,000 random triangles and octagons each, up to 10¹⁸, and 60,000 edges up to 1,000 | `ball-on-an-edge-divides`, `touching-ball-is-dropped`, `edge-without-end`, `short-edge-divides` |
| A fast body in `runtime/physics` does not pass through a thin wall, and leaves with the speed that its bounce says | [fast.test.ts](../../runtime/physics/fast.test.ts): the place and speed after the flight | 1,920 flights at up to 20,000 units per second and 480 bounces. Nothing that spins | None |
| Every pass of global illumination reads its own cascade, and light from upper cascades arrives | [gpu_tests.rs](../../core/src/renderer/radiance/gpu_tests.rs): the textures of each pass against a separate calculation on the CPU | Small scenes with one to four cascades, a blocked ray and a moving emitter. Software Vulkan only | None. The tests failed before the fixes of [#59](https://github.com/jsvd/arcane/issues/59) and [#60](https://github.com/jsvd/arcane/issues/60) |
| A lit character of bones behind a masked wall has the pixels that its numbers say | [check-character.mjs](../../scripts/check-character.mjs): a picture painted without the engine, within 3 of 255 | One scene at three times. Software Vulkan only | None. By hand: a frozen pose, no mask, no normal map, a lamp that stays and a wall behind |

## Commands and cost

| Tier | Command | CPU time | In CI |
| --- | --- | ---: | --- |
| Fast | `node --test runtime/testing/contracts.test.ts demos/roguelike/play-contract.test.ts` | 1 s | Yes, in the Node and V8 jobs |
| Faults | `node scripts/check-faults.mjs [name...]` | 86 s for 162 faults, wall time in CI at `1bc8667` | Yes, own job |
| Promises | `node scripts/check-promises.mjs` | 2 s | Yes, own job. [What it compares](../reviewing-promises.md) |
| Suite, Node | `./scripts/run-tests.sh` | 38 s | Yes |
| Suite, V8 | `cargo run -- test` | 134 s, build excluded | Yes |
| Host parity | `node scripts/check-parity.mjs` | 6 s, build excluded | Yes, in the V8 job |
| Scripted players | `node scripts/compare-policies.mjs --seeds 12 --workers 2 --check` | 9 s | Yes, in the Node job |
| Larger corpus | `node scripts/compare-policies.mjs --seeds 400` | 190 s wall time on two workers | No |
| Long sweep | `node scripts/sweep-spawns.mjs` | 1.4 s | No |
| Proof of one rule | `node scripts/prove-transfer.mjs` | 9 s, install excluded | No |
| Interpolated sprites | `node scripts/evaluate-interpolation.mjs` | 1 s | Its main findings, in the Node job |
| GPU | `./scripts/run-gpu-tests.sh` | 3 s, build excluded | Yes, on software Vulkan |
| macOS and Windows | `gh workflow run platforms.yml --ref <branch>` | About 20 to 25 minutes on each, builds included | When a pull request changes Rust code, and on request |

Measured on a shared two-core machine with load near 10. Wall time there was about three times CPU time.

Each fault must fail a named test with a named message, after the same tests pass on an unbroken copy. A syntax error or an unrelated failure does not count. A fault whose source text has changed is reported as an error, so refactoring that code means updating the fault.

**Seeds.** 7 for the fight. 58 for the random search games. 1–20, 1–500 and 1–10,000 for dungeons, plus seed 2, the original overlap in [#21](https://github.com/jsvd/arcane/issues/21).

## Runtime matrix

| Host | Contracts | Faults | Status here |
| --- | --- | --- | --- |
| Node 24.24.0, Linux x64 | Run | Run | Pass |
| Node 24.24.0, macOS and Windows | Run | Run | [Pass](#macos-and-windows) |
| Embedded V8, Linux x64 | Run | Not run. Failure messages differ | Pass |
| Embedded V8, macOS and Windows | Run | Not run | [Pass](#macos-and-windows) |
| GPU | Not applicable | None defined | 91 renderer tests pass on lavapipe, a software adapter, in CI at `1bc8667`, and all 122 on the [adapters of macOS and Windows](#macos-and-windows). **Graphics cards skipped** |
| Chromium 159, Linux x64 | Not run. [Whole games](../browser.md#what-was-checked) are replayed instead | Not run | Pass, with software rendering |
| Other browsers | — | — | **Skipped.** No host available |
| Sound | — | — | **Skipped.** No device available |

Without an adapter, the GPU script prints `SKIPPED` and exits 77. Plain `cargo test` lists those tests as ignored.

### macOS and Windows

For [#176](https://github.com/jsvd/arcane/issues/176). Tried on 25 December 2026 on GitHub's computers, by [platforms.yml](../../.github/workflows/platforms.yml). Everything in the table passed on [macOS](https://github.com/jsvd/arcane/actions/runs/51718956961) and [Windows](https://github.com/jsvd/arcane/actions/runs/51717259729), except the injected faults, which the workflow leaves out. They were caught in [an earlier run](https://github.com/jsvd/arcane/actions/runs/51697974660). **Nobody has used Arcane on either system and told us.** The rest of CI runs on Linux x64 only.

| | macOS 26.7.3, Apple silicon | Windows Server 2025, x64 |
| --- | --- | --- |
| Compiler | Rust 1.101, `aarch64-apple-darwin` | Rust 1.101, `x86_64-pc-windows-msvc` |
| Graphics | Metal, `Apple Paravirtual device` | DirectX 12, `Microsoft Basic Render Driver`, which draws on the CPU |
| Rust, Node and V8 tests, injected faults | Pass | Pass |
| 122 renderer tests that read pixels | Pass | Pass |
| New projects from both templates, `arcane` commands, browser build | Pass | Pass, in Git Bash and in PowerShell |
| Windows: every demo, input, camera, pictures against references | Pass | Pass |
| 100 edits of a running game through the file watcher, and every kind of bad edit | Pass | Pass |
| Chromium 159, with its software driver | Pass | Pass |

- **The same recordings.** The 38 runs of [traces.ts](../../scripts/parity/traces.ts) are the same on all three systems, byte for byte. [Numbers](../simulation.md#numbers) lists the functions that rules must not use, some of which differ.
- **Not tried:** Intel Macs, Windows on ARM, Windows 10 and 11, a graphics card, sound, gamepads, installing from crates.io, and a computer without the build tools of a developer.
- **On Windows shaders have to pass DirectX's own compiler.** It refused the light for stacked floors, which Vulkan and Metal took. [platforms.yml](../../.github/workflows/platforms.yml) found it.
- **A display with scale 2**, such as Retina: the computers of GitHub have none. Five scenes at scale 2 on Linux looked like those at scale 1. The `windows` checks compare pixels at scale 1 and fail there.

## Unresolved cases

IDs refer to probes in [audit-state.mjs](../../scripts/audit-state.mjs).

| Case | Effect | Owner |
| --- | --- | --- |
| Physics state cannot be captured [A4] | Replay, search, seek and fork exclude it | [#148](https://github.com/jsvd/arcane/issues/148) |

## Not proven

- **Any unbounded claim about the game.** The [transfer rule](verified-transfer.md) is proved as formulas, and its code is tested. Search results hold for the listed inputs, the tick limit and rules that read only their arguments. A finished `checkReachableStates` covers every state from one start with the dice of one seed.
- **Randomness quality.** The first 24 die rolls for seed 7 match an outside calculation. Nothing tests distribution.
- **Equal results in every host.** The 38 runs were compared on Linux x64, macOS on Apple silicon and Windows x64. [Numbers](../simulation.md#numbers) lists what may differ elsewhere.
- **Every fast body in native physics.** A Rust test flies a ball, a box and a square polygon at a wall 2 units wide, at 1,500 to 20,000 units per second from 80 starts each, and none gets through. Before that fix 775 of the 1,920 did. In a trial, 9 to 16 of 600 spinning planks of 20 by 2 units still passed the wall at 1,000 to 2,000 units per second. So did 1 of 600 spinning squares at 6,000, and 6 of 200 resting balls close to the wall that another ball hit at 6,000.
- **Time on a physical GPU.** No measurement is recorded. See [what a rendering check shows](../rendering-philosophy.md#what-a-rendering-check-shows).
- **That games stay easy to change.** [#38](https://github.com/jsvd/arcane/issues/38) has not been run.
- **Test completeness.** The faults were chosen by hand from past defects and likely mistakes, so they say nothing about faults nobody tried.
