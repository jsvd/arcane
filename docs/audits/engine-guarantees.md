# Engine guarantees: evidence and limits

For [#62](https://github.com/jsvd/arcane/issues/62). It feeds the decision in [#46](https://github.com/jsvd/arcane/issues/46). Based on revision `a283964`, 24 December 2026. The [state audit](state-ownership.md) covers ownership and design.

**A green run means the examples below behave as stated.** It proves nothing for other games, inputs or state sizes.

## Tested guarantees

Tests marked **C** are in [contracts.test.ts](../../runtime/testing/contracts.test.ts) and those marked **P** in [play-contract.test.ts](../../demos/roguelike/play-contract.test.ts). Faults are defined in [check-faults.mjs](../../scripts/check-faults.mjs).

| Guarantee | Independent evidence | Tested domain | Fault caught |
| --- | --- | --- | --- |
| Player, agent, replay, a session and a resumed save give the same turns | C: a six-turn fight worked out by hand, with dice computed outside the engine | One fight, seed 7 | `lost-rng` |
| A committed agent action notifies observers as a player action does | C: hand-written notifications. [commit.test.ts](../../runtime/agent/commit.test.ts) | One fight, three path patterns | `dropped-observer`, `single-observer` |
| A preview leaves state and dice alone | C: both actions previewed before each turn | One fight | `preview-spends-dice` |
| Rewind restores state, dice and component index | C: the same fight three times | One fight | `restore-through-json` |
| A search finds a shortest win, and the plan works in the live store | C: every sequence of up to 8 inputs, played on plain numbers | 511 sequences, two inputs | `search-ignores-rng` |
| A truncated search never reports a negative | C: 16 state limits. [search.test.ts](../../runtime/testing/search.test.ts): 300 random games | Up to 7 states and 5 ticks per random game | `truncated-search` |
| A save from version 1 or 2 loads as the equivalent version 3 state and plays the same turns | [migration.test.ts](../../runtime/persistence/migration.test.ts): two turns worked out by hand, from frozen save files | One game, two migrations | `unstamped-save` |
| Data that cannot be loaded is diagnosed and never overwritten by a save | Same file: the stored text compared before and after | 11 kinds of bad save, and one save cut at every length | `overwritten-original` |
| A rejected transaction changes nothing | [isolation.test.ts](../../runtime/state/isolation.test.ts) | Plain acyclic data reached through the draft | `leaky-rejection` |
| No two units spawn on one tile | Direct occupancy check | Seeds 1–500 in tests, 1–10,000 in the sweep | `stacked-spawns` |
| Living units never share a tile or enter a wall | P: direct occupancy check each turn | One route per dungeon, seeds 1–20 | `stacked-moves` |
| `findPath` returns the shortest route to the stairs | P: flood fill over the tiles | Seeds 1–20, 50 × 40, unit cost | `short-path-search` |
| `findPath` returns a cheapest route, or says that a limit stopped it | [guarantees.test.ts](../../runtime/pathfinding/guarantees.test.ts): repeated relaxation over every tile | 800 random 9 × 9 maps, with and without diagonals and tile costs of 1 to 4. One maze of 150 × 151 | None |
| The same actions per tick give the same world at any frame rate, with stalls and pauses | [ticker.test.ts](../../runtime/sim/ticker.test.ts): a plain loop of steps. [breakout.test.ts](../../demos/breakout/breakout.test.ts) | Five cadences, 200 ticks. Four for breakout, 600 ticks | `repeated-press`, `endless-catch-up` |
| A replay reports the first tick, field, values and actions that differ | [recording.test.ts](../../runtime/sim/recording.test.ts): changed rules with the difference worked out by hand | One game, six ticks | `unhashed-cursor`, `refusal-overlooked`, `mixed-branches` |
| A recording is refused with the wrong rules, and rules cannot read devices or native physics | Same file | Wrong ID, revision and rate. Nine functions | `wrong-rules-replayed`, `rules-read-devices` |
| Node and embedded V8 give the same state after every tick | [check-parity.mjs](../../scripts/check-parity.mjs): the world of every tick, recorded in Node | 13 runs of six games, 2,539 ticks, Linux x64 | None. A control with its last bit changed runs each time |
| A refused action changes nothing in a step | [invariants.test.ts](../../runtime/sim/invariants.test.ts): results changed by hand. `engine.rejection-is-atomic` in random play | Card battler, encounter and structured template, 100 random games each | `refusal-costs-a-turn`, `refusal-spends-dice` |
| An invariant means the same in a live step and in random play | [random-play.test.ts](../../runtime/testing/random-play.test.ts): the found and the shortened game, saved, loaded, replayed and finished with `checked` | One game with a known shortest failure | `unchecked-live-step` |
| A check that never applied or did not finish is not a pass, and only a proof is `proved` | [report.test.ts](../../runtime/testing/report.test.ts): every method with every cause | 4 methods, 4 causes | `vacuous-pass`, `unfinished-pass`, `tested-is-proved` |
| A failing game is shortened to one that fails in the same way | random-play.test.ts: shortest games worked out by hand | Three games | `shrunk-to-another-error` |
| Card battler never loses or copies a card | Random play with an invariant over all zones | 100 random games of up to 100 steps | `duplicated-card` |

`restore-through-json` is the cross-subsystem case. With it injected, every test in `runtime/state/` still passes. The RNG handle is lost only when a store holding one is restored and played on. The script checks both halves.

## Commands and cost

| Tier | Command | CPU time | In CI |
| --- | --- | ---: | --- |
| Fast | `node --test runtime/testing/contracts.test.ts demos/roguelike/play-contract.test.ts` | 1 s | Yes, in the Node and V8 jobs |
| Faults | `node scripts/check-faults.mjs [name...]` | 13–16 s | Yes, own job |
| Suite, Node | `./scripts/run-tests.sh` | 38 s | Yes |
| Suite, V8 | `cargo run -- test` | 134 s, build excluded | Yes |
| Host parity | `node scripts/check-parity.mjs` | 6 s, build excluded | Yes, in the V8 job |
| Long sweep | `node scripts/sweep-spawns.mjs` | 1.4 s | No |
| GPU | `./scripts/run-gpu-tests.sh` | 3 s, build excluded | Yes, on software Vulkan |

Measured on a shared two-core machine with load near 10. Wall time there was about three times CPU time.

Each fault must fail a named test with a named message, after the same tests pass on an unbroken copy. A syntax error or an unrelated failure does not count. A fault whose source text has changed is reported as an error, so refactoring that code means updating the fault.

**Seeds.** 7 for the fight. 58 for the random search games. 1–20, 1–500 and 1–10,000 for dungeons, plus seed 2, the original overlap in [#21](https://github.com/jsvd/arcane/issues/21).

## Runtime matrix

| Host | Contracts | Faults | Status here |
| --- | --- | --- | --- |
| Node 24.24.0, Linux x64 | Run | Run | Pass |
| Embedded V8, Linux x64 | Run | Not run. Failure messages differ | Pass |
| GPU | Not applicable | None defined | 49 renderer tests pass on lavapipe, a software adapter. **Real hardware skipped** |
| macOS, Windows, browser | — | — | **Skipped.** No host available |
| Sound | — | — | **Skipped.** No device available |

Without an adapter, the GPU script prints `SKIPPED` and exits 77. Plain `cargo test` lists those tests as ignored.

## Unresolved cases

IDs refer to probes in [audit-state.mjs](../../scripts/audit-state.mjs).

| Case | Effect | Owner |
| --- | --- | --- |
| Observers miss fields inside an added or removed parent [E3, E4] | A health bar misses a spawn | [#46](https://github.com/jsvd/arcane/issues/46) |
| A dispatch inside an observer shows later observers the newest change first [E1] | Events arrive out of order | [#46](https://github.com/jsvd/arcane/issues/46) |
| Store history continues across a rewind and holds closures [H2] | Reapplying it does not rebuild the state | [#61](https://github.com/jsvd/arcane/issues/61) |
| Physics state cannot be captured [A4] | Replay and search exclude it | [#46](https://github.com/jsvd/arcane/issues/46) |
| Radiance cascades may read the wrong index or drop upper levels | Lighting output is unverified | [#59](https://github.com/jsvd/arcane/issues/59), [#60](https://github.com/jsvd/arcane/issues/60) |

## Not proven

- **Any unbounded claim.** Search results hold for the listed inputs, the tick limit and rules that read only their arguments.
- **Randomness quality.** The first 24 die rolls for seed 7 match an outside calculation. Nothing tests distribution.
- **Equal results in every host.** The 13 runs were compared on Linux x64 only. [Numbers](../simulation.md#numbers) lists what may differ elsewhere.
- **Test completeness.** The faults were chosen by hand from past defects and likely mistakes, so they say nothing about faults nobody tried.
