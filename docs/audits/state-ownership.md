# State ownership audit

For [#45](https://github.com/jsvd/arcane/issues/45), with the measurements [#61](https://github.com/jsvd/arcane/issues/61) asks for. It feeds the decision in [#46](https://github.com/jsvd/arcane/issues/46). Revision `6409d4e`, Node 24.24.0, 24 December 2026. No engine behavior changed.

## Conclusions

1. **The store is not where Arcane games keep state.** Two of 31 demos create one. Nothing outside the engine's own tests uses its observers, history or component index [A1, A2].
2. **Observers are the wrong hook for game rules.** They run after the commit, depend on registration order, and see paths where a rule needs entities. Removing a dead enemy reads as damage to the next one [E3].
3. **Replay breaks at the RNG handle and at module state.** A save silently drops the handle [T4, fixed on 24 December 2026]. 92 mutable bindings in 26 runtime modules sit outside any game state.
4. **Recommendation:** one plain state value per game, one `step(state, action)` that returns the next state and its events, and extensions as ordered functions inside that step. Remove `createStore`. Keep the snapshot codec.

## Evidence

Bracketed IDs are probes in `audit-state.mjs`. They assert what the code does today, defects included, so a fix is expected to turn one stale. The text below describes revision `6409d4e`. Later fixes carry a date, and their probe then checks the fixed behavior.

| Fixed | Probe | Change |
| --- | --- | --- |
| 24 December 2026, [#15](https://github.com/jsvd/arcane/issues/15) | T4 | `serialize` is gone. A [save store](../save-migrations.md) writes with the snapshot codec, keeps the RNG cursor and refuses an unsupported value with its path. Save and autosave settings are no longer module state, which leaves 83 bindings in 24 modules |
| 24 December 2026, [#13](https://github.com/jsvd/arcane/issues/13) | T3 | `computeFOV` returns new grids, so `movePlayer` no longer changes the state it was given. The [encounter](../../demos/roguelike/encounter.ts) runs on [`step`](../simulation.md), works out attack when it is needed and emits typed events. The extension exercise now uses reactions of the engine |
| 24 December 2026, [#14](https://github.com/jsvd/arcane/issues/14) | P1, P2, P3 | Replay of input frames is gone. A [recording](../simulation.md#recordings) keeps actions per tick, the start options, the revision and the tick rate. A replay refuses a tick past the end and reports the first field that differs. `createTicker` gives real-time games a logical tick, and breakout uses it with seeded draws |
| 24 December 2026, [#13](https://github.com/jsvd/arcane/issues/13) | A1 | Card battler and sokoban run on `step`. No demo creates a store. Sokoban undoes by keeping its old worlds |

| 24 December 2026, [#61](https://github.com/jsvd/arcane/issues/61) | — | The store history is gone. Its successor, the recorder, keeps [a bounded number of ticks](../simulation.md#how-long-a-recorder-keeps) and says what it dropped |
| 24 December 2026, [#50](https://github.com/jsvd/arcane/issues/50) | — | [`fork`](../simulation.md#seek-and-fork) refuses to go on beside native physics, as recommended below |

**24 December 2026, [#46](https://github.com/jsvd/arcane/issues/46).** The store, mutation primitives, rule system and `WorldSnapshot` were removed. The text below still describes `6409d4e`. Probes A1–A3, R1–R7, E1–E5, H1 and H2 are retired and the script lists why. `bench-state.mjs`, `bench-history.mjs` and `bench-transaction.mjs` measured only removed code and were deleted. Check out `3cf8fe9` to run any of them.

**24 December 2026, [#147](https://github.com/jsvd/arcane/issues/147).** The roguelike screen runs on `step`, so probes T1 and T2 are retired too. The trace below is how it was.

```sh
node scripts/audit-state.mjs                          # claims A, O, T, P
node --test demos/roguelike/damage-extension.test.ts  # extension exercise
```

**Not verified.** Hot reload was read from source, not run. `arcane dev` stops at startup on this machine's software GPU: the device is lost while creating the `radiance_merge` pipeline. No sound device was available.

## A hit, traced

The hero bumps an enemy in [roguelike-visual.ts](../../demos/roguelike/roguelike-visual.ts).

| Stage | Key press | Agent action |
| --- | --- | --- |
| Dispatch | `isKeyPressed` in the frame callback calls `movePlayer(state, dir)` | `executeAction` calls the same function on a copy, then copies the result |
| Damage | `enemy.hp - player.attack`, then `moveEnemies` retaliates | Same rule and same outcome [T1] |
| Commit | `state = …`, a module variable | `setState`, the same variable |
| Store, diff, history, observers | None | None |
| Event | A sentence pushed to `messages` | The same sentence |
| Render | The same callback reads `state` | The next frame, because requests are polled after drawing |

- **The store is bypassed entirely.** `createGame().state()` accepts only `get` and `set`, so a game built that way cannot offer a store to an agent. The protection added in #57 currently reaches no demo.
- **Equipment.** Only the [encounter fixture](../../demos/roguelike/encounter.ts) has it. It writes `attack` into the player after the turn, so a hit uses the previous turn's value. The [fixture's trace](../../demos/roguelike/README.md) pins this order. Nothing in the code declares it.
- **Derived state.** `movePlayer` recomputes the visible grid in place and shares it with the state it was given [T3]. A caller that keeps the old state for undo or comparison sees it change. The visible and explored grids are 24 of the 31 KB of JSON returned with each agent action.
- **Save.** The roguelike has none. `serialize` would turn its RNG into `{}` and report success [T4, fixed]. The inspector shows the RNG the same way [P4].
- **Replay.** It works when the caller replays `movePlayer` or `stepEncounter` through the [snapshot codec](../architecture.md#logical-snapshots). The live demo does not record its actions.

[Card battler](../../demos/card-battler/card-battler.ts) and [sokoban](../../demos/sokoban/sokoban.ts) do dispatch. Card battler has no window. Sokoban undoes with `replaceState` and its own stack, not with store history.

## Who owns what

**Required** must be captured to resume. **Reconstructible** can be rebuilt from required data and content. **Transient** can be dropped.

| Owner | Contents | Written by | Class | Survives reload |
| --- | --- | --- | --- | --- |
| Game variable or store | HP, positions, turn, log | Any code holding the reference, including through `getState()` [T1] | Required | No |
| RNG handles | xoshiro cursor | Every draw. The handle advances the state it sits in [P5] | Required | No |
| Rust physics world | Bodies, joints, sleep, contacts, step accumulator | Physics ops | Required if rules read it | No |
| Scene stack | Active scenes and their state | `pushScene`, `popScene` | Required | No |
| Tweens, transitions, hitstop | Progress and completion callbacks | `updateTweens`, `createGame` | Required if a callback changes rules | No |
| Save settings, migrations | Backend, version, migration list | Module setters. Since #15, `createSaveStore` | Reconstructible | No |
| Explored grid | What the hero has seen | `computeFOV` | Required | No |
| Visible grid, `attack`, component index | Derived values | Rules, store | Reconstructible | No |
| Texture, font, shader and sound IDs | Numeric handles and path caches | Load calls | Reconstructible from paths | File textures and ID counters only |
| Tilemaps | Tile data in Rust | `setTile` | Required if edited in play | Yes, with no owner |
| Camera, bounds, ambient light, GI, clear color | Last value set | Setters | Reconstructible | Yes |
| Playing sounds | Sinks on the audio thread | `playSound` | Transient | Yes. Reload never sends `StopAll` |
| Particles, shake, trails, floating text | Effects | Frame update | Transient | No |
| Sprite, light and geometry queues | Draw commands | Draw calls | Transient | No |

The script lists all 92 module bindings and the 40 of 63 host bridge fields that `reload_runtime` does not reset. Many of those 40 are refreshed each frame. The camera, bounds, clear color, lighting, GI, tilemaps and MSDF fonts are not [O1]. Solid textures get a new ID on each reload, and nothing frees the old one.

*24 December 2026, since [#81](https://github.com/jsvd/arcane/issues/81):* the camera, bounds, tilemaps, lights and font metrics are TypeScript state now, so a reload starts them over. The bridge resets as a whole and keeps only file textures, sounds and ID counters. Playing sounds still survive a reload [O1].

*Later that day, since [#51](https://github.com/jsvd/arcane/issues/51):* sounds stop, and solid textures, render targets and sound data of the old code are freed. The world of a game on `step` survives. See [Hot Reload](../testing-hot-reload.md).

**Clocks.** `getDeltaTime` is measured wall time, capped by the host at 0.25 s and by `maxDeltaTime` if set. Tweens, particles, transitions, animated tiles and autosave each accumulate their own copy. Physics steps at 1/60 s from a private accumulator. `Date.now` stamps history, saves, snapshots and sounds. No logical tick exists. [#14](https://github.com/jsvd/arcane/issues/14) should add one and pass it to rules.

**Random streams.** Game code uses seeded `Rng` handles. `Math.random` drives TypeScript particles, shake and pitch variation, plus rules in Breakout. `generateId` returns a random UUID.

**Identifiers.** Entity IDs are strings the game chooses, but store paths address array positions. Tween, node, animation, emitter and sound IDs come from module counters that restart at each reload. Texture and sound asset counters live in Rust and do not.

**Order within a frame.** Reload check, input sync, tweens, particles, transition, game callback, camera, sprite flush, asset uploads, audio, geometry, then inspector and MCP requests.

**Physics cannot be snapshotted.** There are no ops for it [A4]. Earlier ones were never registered, lost joints, sleep and rotation, and are gone. Refuse to fork a game whose rules use physics until this is built.

## Store against plain state

Each tick applies one update, then finds the wounded among N entities. Every candidate starts from the same data and has its result checked. Times are medians of seven samples on a shared two-core machine with load near 2.4. A second run differed by up to about 2×, so read orders of magnitude.

| One hit, then query | 100 | 1,000 | 10,000 |
| --- | ---: | ---: | ---: |
| Plain, in place | 1.6 µs | 12 µs | 75 µs |
| Plain, copy on write | 1.7 µs | 18 µs | 101 µs |
| Store, path mutation | 20 µs | 138 µs | 649 µs |
| Store, custom mutation | 473 µs | 4.7 ms | 27.1 ms |

| All entities move, then query | 100 | 1,000 | 10,000 |
| --- | ---: | ---: | ---: |
| Plain, in place | 1.4 µs | 15 µs | 124 µs |
| Plain, copy on write | 5.6 µs | 58 µs | 474 µs |
| Store, one `set` | 136 µs | 1.4 ms | 14.7 ms |
| Store, one mutation per entity | 506 µs | 6.1 ms | 215 ms |

- At demo scale every option fits a 16.7 ms frame. Speed alone does not justify removing the store.
- At 10,000 entities, moving everything through the store takes most of a frame or far more. The cost is copying and diffing.
- Custom mutations copy the whole state. Every store-backed agent action is one.

**The query needs no index.** A tick that includes scanning 10,000 plain entities takes 75 µs. The existing component index rebuilds on each hit, adding 6.5 ms at 10,000 entities keyed by ID. It repays that after 2 lookups per hit there and 17 at 1,000. At 100 a scan is as fast as a lookup. Keying by ID also raises the unindexed hit from under 1 ms to 13.8 ms, because each hit copies the record. No indexed or component-based alternative was prototyped because no measured problem calls for one.

## An extension that reacts to damage

[damage-extension.test.ts](../../demos/roguelike/damage-extension.test.ts) adds thorns to the fixture's real hit: whoever wounds the hero loses 1 HP. It passes in Node and in embedded V8.

**On store observers:**

| Problem | Evidence |
| --- | --- |
| Stale subscription | Installing again without unsubscribing doubles the damage |
| Hidden order | Thorns then finisher kills the skeleton. The other order leaves it at 1 HP |
| Split result | One action makes two commits, with no link from the reaction to its cause |
| Cycle | Two observers that answer each other overflow the stack, with every step already committed [E2] |
| Events out of order | After a nested dispatch, the second observer sees the newer change first [E1] |
| Paths instead of entities | A removal reads as damage [E3]. A spawn is missed [E4] |
| Stale derived value | `replaceState` notifies nobody, so rewind leaves cached attack wrong [E5] |
| Partial failure | A throwing observer escapes `dispatch` after the commit and silences the rest [R5] |

In `arcane dev`, a reload drops the isolate and its subscriptions with it. The stale case appears when the store outlives the extension: a scene change, a restored branch or a second install. Reload loses anything the extension kept in a closure or module.

**Implicit globals.** `__frameCallback` holds one callback, and a second `onFrame` replaces the first without a word. `__arcaneAgent` behaves the same way. Storage, scenes, tweens and audio are also one per isolate, so two sessions cannot run side by side.

### Proposed lifecycle

The same test sketches this in about 75 lines.

```ts
const thorns = {
  id: "thorns",
  after: ["armor"],               // optional, only when order matters
  onDamage(world, event) { … },   // edits the working copy, returns further events
};
```

1. **Load.** Check IDs and order. Duplicates and order cycles fail here. IDs break ties, so registration order has no effect.
2. **Start.** Create the extension's state under its own ID inside the game state. Saves, forks and rewind then include it.
3. **React.** Run inside `step`, on the working copy, before the commit. Each event names its cause. Past an event limit the whole step is rejected and the input is unchanged.
4. **Unload.** Leave the ID out of the next list. There is nothing to unsubscribe. Its saved state stays until a migration ([#15](https://github.com/jsvd/arcane/issues/15)) removes it.
5. **Host resources** belong to the presentation layer. Reload should reset the bridge as a whole and name what it keeps, instead of naming what it clears.

**Path for a simple game.** Keep `let state`. Call `state = step(state, action).state` where it called its rule before, with no extensions. The roguelike already has this shape. A demo that edits module variables in its frame loop can stay as it is until it wants replay. Sokoban and card battler need new controllers, not new rules.

**What the sketch leaves open.** It derives damage by comparing HP because `movePlayer` reports hits only as text. It handles one event type. It also copies the whole state on each step, which is part of the 27 ms above. A real step should copy on write.

## What the engine can guarantee

| Guarantee | Today | Can be enforced by |
| --- | --- | --- |
| A rejected action changes nothing | Yes, for data reached through the draft [R1] | A step that returns a new state |
| Rules do not edit their input | Discipline. Broken by the roguelike [T3] | Deep-freezing the input in tests and `arcane dev` |
| Rules draw only from the state | Discipline | RNG cursor stored as data [P5] |
| Rules read no clock, input or module state | Discipline | Partly, by replaying each trace twice and comparing |
| Reactions run in a declared order | No [E1] | Ordered extensions |
| State can be captured | Checked when captured, not when committed | Running the codec on test states |
| Paths name real fields | No. A misspelled leaf adds a field, and a bad array index commits with an empty diff [R6] | TypeScript, once string paths are gone |

## Proof obligations

These are obligations and counterexamples, not proofs. [#16](https://github.com/jsvd/arcane/issues/16) should register them as named invariants. [#18](https://github.com/jsvd/arcane/issues/18) was the pilot for a [checked proof](verified-transfer.md).

### A rejected mutation

**Claim.** If `dispatch` returns `valid: false`, then state, history, index and observers are as before.

**Obligations.** (1) No mutation writes to the current state. (2) Publication happens only after every mutation and the diff succeed. (3) History, index and notification follow publication.

**Assumptions.** State is plain acyclic data. Callbacks reach state only through their argument. No observer throws. Obligation 1 was the subject of [#11](https://github.com/jsvd/arcane/issues/11).

| Broken assumption | Result |
| --- | --- |
| Callback writes through a captured reference | The write stays after rejection [R2] |
| Callback draws from an RNG outside the state | The draw stays after rejection [R3] |
| Caller edits the object it passed to `createStore` or `set` | State and history change with no dispatch [R4] |
| Observer throws | The caller gets an exception for a change that did commit [R5] |
| `set` is given a cyclic value | It throws while building the mutation, outside the transaction [R7] |

### A deterministic replay

**Claim.** The same start state, actions, step durations and content revision give the same state at every tick.

**Obligations.** (1) `step` is a function of its arguments. (2) The recording holds every input. (3) Capture then restore loses nothing `step` reads. (4) The comparison covers all authoritative state. (5) Both hosts compute the same numbers.

[#12](https://github.com/jsvd/arcane/issues/12) covers obligation 3 for plain state and RNG handles. [#13](https://github.com/jsvd/arcane/issues/13) and [#14](https://github.com/jsvd/arcane/issues/14) own 1, 2 and 5. This audit did not test 5.

| Broken assumption | Result |
| --- | --- |
| Rule reads a module counter | The second replay differs [P3] |
| Frame has no `dt` | The rule receives `undefined`. `defaultDt` is recorded and never applied [P1] |
| Assertion names a frame past the end | It is skipped and the replay passes [P2] |
| Recorded mutations are replayed instead of actions | A captured RNG draws a different value [H2] |
| Rule reads physics | The world cannot be captured [A4] |
| Rules changed since recording | Nothing notices. Recordings carry no content revision |

## History retention (#61)

"Off" commits the same transaction without keeping a record. The store has no such option. Medians of five runs under load near 3.6. Heap is measured after collection.

| Workload | Recording | Entries | Heap | Per entry | Early / late latency | p99 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| One field, 100,000 dispatches | On | 100,000 | 64.2 MiB | 0.66 KiB | 1.2 / 1.2 µs | 3.5 µs |
| | Off | 0 | 0.0 MiB | — | 1.0 / 1.0 µs | 2.7 µs |
| Closure holding a new 64 KB array, 2,000 | On | 2,000 | 126.5 MiB | 64.75 KiB | 3.3 / 6.3 µs | 22 µs |
| | Off | 0 | 0.1 MiB | — | 3.1 / 2.5 µs | 14 µs |
| Roguelike turn as a custom mutation, 500 | On | 500 | 0.8 MiB | 1.55 KiB | 1.41 / 1.45 ms | 6.6 ms |
| | Off | 0 | 0.1 MiB | — | 1.51 / 1.40 ms | 3.8 ms |

- Retention is unbounded and linear. At 60 small dispatches a second, 0.66 KiB each is about 139 MiB an hour.
- A record keeps whatever its mutation captured, so the size of an entry has no limit.
- Median latency does not grow with history. The p99 differences are within the noise of this machine.
- A reader can erase history, because `getHistory` returns the live array [H1].
- History cannot support replay. It holds closures, which cannot be saved and may not reproduce their result [H2].

**For #61:** record actions as data, with the tick, and make that the durable replay input. If diagnostics need recent diffs, keep a bounded ring that reports the first tick it still holds. If the store is removed, #61 becomes a requirement on the action log.

## Recommendations

| Subsystem | Decision | Confidence | What would change it |
| --- | --- | --- | --- |
| `createStore`: observers, history, component index | **Remove.** Port sokoban and card battler to `step` | High | A shipped game that needs path observers and cannot use step events |
| `transaction` and mutation primitives | **Remove** with the store. Keep `computeDiff` for tools | Medium | [#18](https://github.com/jsvd/arcane/issues/18) needing named mutations as its proof target, or partial edits proving clearer than returned state |
| Game state and scheduler | **Replace** with one `step(state, action)` returning state and events. Player, agent and replay all call it (#13, #14) | High | A real-time game that cannot copy on write within its frame budget. Here 10,000 moving entities cost 0.5 ms |
| Extension point | **Replace** observers and the unused `system`/`rule`/`extend` API [A3] with ordered reactions | Medium | Two real extensions that need to change an event before it applies. The sketch only reacts |
| RNG | **Evolve.** Store `PRNGState` as data. Create a handle inside the step and return its cursor | High | Rules that become much harder to read in the ported roguelike |
| Snapshot codec | **Retain.** Drop its RNG handle case once cursors are data | High | State that needs a type the codec rejects |
| Save and load | **Evolve.** Write saves with the codec, so unsupported values fail loudly (#15). Done on 24 December 2026 | High | None expected. The loss is demonstrated |
| Replay and TAS | **Evolve.** Record actions and content revision, apply `defaultDt`, fail unreached assertions (#14) | High | — |
| `WorldSnapshot` and physics snapshot ops | **Remove** both. The ops cannot be called. The snapshot covers only what the caller collects by hand | Medium | A planned game that must fork during rigid-body play. Then build full physics capture and test it |
| Agent protocol | **Evolve.** Accept a game with `step`, drop the two adapters, return changes instead of whole state | High | A client that depends on the full state in each action result |
| Hot reload | **Evolve.** Reset the bridge as a whole, keep only path caches and ID counters, stop audio (#51). Done on 24 December 2026 | Medium | Running it on a working graphics host. This finding is from source |
| Module-level engine state | **Retain** for presentation. Rules must not read it. Move scene state into game state when #50 needs it | Medium | Two sessions in one isolate, which would force explicit contexts |

Host and renderer choices belong to [#44](https://github.com/jsvd/arcane/issues/44).

**Order of work.** RNG cursor as data and saves through the codec come first. They are small and fix silent loss. Then `step` on the roguelike, ordered reactions, and the store's removal once both demos are ported.

**Main risk.** Ordered reactions rest on one fixture and one kind of event. Port card battler before fixing the interface. It has phases, two sides and card effects, and will strain the design in ways the roguelike does not.

## Found nearby, not changed

- The roguelike's defeat label never appears. The view tests for phase `lost`, and the rules set `dead`. Fixed since [T2].
- `tsconfig.json` excludes `demos`, so `arcane dev` and `arcane test` report no type errors for them. A strict check of all demo entry files reports 23, including that one.
