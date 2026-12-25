# Simulation

[`runtime/sim`](../runtime/sim/index.ts) is the engine's rule core. A game is data plus rules, and `step(game, world, actions)` applies them. Keys, agents, previews and tests call the same function. To write a game with it, read the [guide for game authors](../templates/default/docs/simulation.md). This page records what the engine promises and what it does not.

| Game | Shows |
| --- | --- |
| [Structured template](../templates/structured/src/game.ts) | Inventory, equipment, combat, an agent and tests |
| [Card battler](../demos/card-battler/card-battler.ts) | Phases, two sides, shuffles, a reaction. [More card effects](../demos/card-battler/effects.test.ts) as an exercise |
| [Roguelike encounter](../demos/roguelike/encounter.ts) | Existing rules wrapped as actions and ordered systems. [Armor and poison](../demos/roguelike/modules) join it as [modules](#modules) |
| [Sokoban](../demos/sokoban/sokoban.ts) | Undo by keeping old worlds. The level is a start option. [Goal search](../demos/sokoban/session.test.ts) finds the solution |
| [Hunt](../demos/two-storey-ruin/hunt.ts) | Walking, flying and pathfinding over two floors that can break |
| [Two-storey encounter](../demos/two-storey-encounter/README.md) | A whole small game that is changed again and again, with the saves and recordings of every old revision |
| [Key puzzle](../demos/key-puzzle/key-puzzle.ts) | A dead end that only a [search of every state](#every-reachable-state) finds, and the level that fixes it |
| [Breakout](../demos/breakout/breakout.ts) | A real-time game on [fixed ticks](#fixed-ticks) |
| [Asteroids](../demos/asteroids/rules.ts) | Particles and screen effects stay out of the rules and follow from events |
| [Isometric dungeon](../demos/isometric-dungeon/rules.ts) | Drawing between two ticks by asking a rule for a part of one |
| [Menu flow](../demos/menu-flow/targets.ts) | A game between menus, with pause and saves |
| [Verified transfer](../demos/verified-transfer/bank.ts) | A rule written as data, with a [proof](audits/verified-transfer.md) of its promises. An experiment, not a pattern to copy |

## Guarantees

| Guarantee | How |
| --- | --- |
| The given world never changes | Rules return new state. `step` freezes every state it sees, so an edit throws and names the rule |
| The world can be saved | A new part of the state is checked when it is frozen. `NaN`, functions and class instances are refused with their path. A cycle is refused too |
| A refused action changes nothing | `available` has no random numbers and no way to emit. `run` is not called |
| A failed step changes nothing | `step` throws. The caller still holds the old world |
| Registration order has no effect | Systems, reactions and modifiers sort by `after`, then by ID. So do modules, by ID |
| Invariants are checked where asked | `checked(game)` checks every live step, and `checkRandomPlay` checks random games. The plain game does not look at them |
| Reaction loops end | More than `maxEvents` events, 1,000 by default, makes the step throw |

**Freezing is always on.** There is no switch, so a rule that works in tests works in the game. A frozen object is not visited again, so the cost follows what a rule changed. One step that moves 1,000 entities takes about 0.16 ms, against 0.02 ms for the bare rule. For 10,000 it takes about 1.6 ms, against 0.2 ms. Medians of 200 steps with Node 24 on a shared two-core machine.

**Rules cannot reach outside.** Sounds, particles, tweens, screen effects, saves, native physics, frame time, keys, the camera, the window size and texture loading throw when `setup`, `available` or a rule calls them, in every host. The message says what to do instead. See [what a recording cannot cover](#what-a-recording-cannot-cover).

**Not enforced.** TypeScript rejects an action name used twice in one `actions` object. If two objects are spread together, the later one wins without a word. [`combine`](#modules) refuses that. A rule can still call `Date.now()` or `Math.random()`, or read a module variable. Replaying a recording right after it was made finds these. A frozen object that holds an unfrozen one is taken as checked. The [snapshot codec](architecture.md#logical-snapshots) refuses what slips through when the world is saved.

## One step

1. Each action in turn. Arguments are checked, then `available`, then `run`.
2. After each action, its events in the order they were emitted. For each event, every reaction in order. Events from reactions join the end of the queue.
3. Each system in order, settling its events in the same way.
4. `tick` goes up by one.

In a game with `turnBased: true`, a step in which no action applied returns the same world. Otherwise a refused move would still give the enemies a turn. A real-time game leaves it out, and time passes on every step.

An event's `cause` is `{ action, index }`, `{ system }` or `{ reaction, event }`. The numbers are positions in the step's `actions` and `events`, so a reader can follow a chain back to the action that started it.

## Fixed ticks

A real-time game declares `tickRate`. [`createTicker`](../runtime/sim/ticker.ts) takes the measured time of each frame and runs the ticks that are due.

| Situation | What happens |
| --- | --- |
| Frames shorter than a tick | Some frames run no tick. `fraction` says how far to draw between the last two worlds |
| A slow frame | Several ticks run, 5 at most by default. The rest of the time is dropped, so the game slows down |
| A key press | `queue` gives it to exactly one tick, also when the frame runs none or several. Held keys are read again for each tick |
| `pause()` | No tick runs, not even the remaining ones of the same frame. `resume()` does not make up the time |

The ticker does not hold the world or call `step`. It decides only *when* a tick runs. The outcome depends on the actions of each tick, so the same actions give the same worlds at 30, 60 or 240 frames per second, with stalls and with pauses. [ticker.test.ts](../runtime/sim/ticker.test.ts) checks this, and [breakout.test.ts](../demos/breakout/breakout.test.ts) does so for a whole game.

The step length is `1 / tickRate` and part of the rules. Changing the rate needs a new `revision`.

## Recordings

A [recording](../runtime/sim/recording.ts) is plain data: the game's ID and revision, the tick rate, the start, and the actions of each tick. The start is a seed with [options](../templates/default/docs/simulation.md#start-options), or a whole world, such as a loaded save.

- **Refused actions are left out.** They change nothing and spend no draws. So a replay in which the rules refuse a recorded action has left the recording, and says so.
- **Checks are optional.** By default the recorder keeps a hash of each world. A hash tells which tick differs. With `checkpointEvery: 1` the recording has every world, and the replay names the field and both values.
- **A recording fits one revision,** which is 1 if the game does not say. `replay` refuses another game, revision or tick rate. Raise `revision` when a rule change makes old recordings play differently. To compare two versions of the rules on purpose, change `revision` in a copy of the recording, which is plain data.

```
Tick 4: state.gold is 57, but the recording has 58. Actions of this tick: [{"type":"double"},{"type":"find"}]
```

`tick` is `world.tick` after the step. Tick 0 is the start, so a difference there comes from `setup`. The replay stops at the first difference. If the recording cannot check the tick before it, the message says that the cause may be earlier.

Worlds are equal when a rule that reads them would see the same values. `0` and `-0` differ. Key order, sharing and fields that are `undefined` do not count.

### How long a recorder keeps

`createRecorder(game, start, { keep })` bounds the action log, the hashes and the checkpoints together. Nothing of a dropped tick stays behind.

| | |
| --- | --- |
| Default | The last 36,000 ticks, which is ten minutes at 60 per second |
| `keep: 600` | At least the last 600. Ticks go in blocks of a tenth, or of `checkpointEvery` if that is more, so up to one block more are held |
| `keep: "all"` | A full recording. It has to be asked for. Sessions and `checkRandomPlay` do so, because what they report must start at the beginning |
| `clear()` | Drops everything up to the latest world |
| `first` | The tick where a recording made now would start |

A recording needs a world to start from, so a bounded recorder keeps one per block. After ticks were dropped, `start` is such a world and `missing: { from, to }` names the ticks that are gone. The rest is in order and replays with every tick checked. A complete recording has no `missing`. Asking for a dropped tick is an error that says so, and a [manifest](#manifest) made from such a run lists the gap under `unknown`.

Dropping changes no result. A recording that was returned earlier keeps its ticks. A world that someone kept can still be gone back to with `rewind`, but the recording then starts at the last tick that is left before it.

One simulated hour at 60 ticks per second, with an action in every tick, and a game that replaces a list of 8,192 numbers in each of 8,000 ticks:

| Game | Recorder | Ticks held | Heap after collection | Step early / late | p99 |
| --- | --- | ---: | ---: | ---: | ---: |
| One number changes | None | 0 | 1.2 MiB | 1.2 / 1.4 µs | 6 µs |
| | Default | 36,000 | 8.9 MiB | 4.0 / 4.3 µs | 21 µs |
| | `keep: "all"` | 216,000 | 44.7 MiB | 6.8 / 5.5 µs | 31 µs |
| Breakout | None | 0 | 0.6 MiB | 6.6 / 6.7 µs | 27 µs |
| | Default | 36,000 | 8.2 MiB | 19 / 33 µs | 108 µs |
| | `keep: 600` | 600 | 1.7 MiB | 20 / 20 µs | 109 µs |
| | `keep: "all"` | 216,000 | 44.0 MiB | 19 / 20 µs | 112 µs |
| A new list each tick | None | 0 | 0.4 MiB | 620 / 622 µs | 5 ms |
| | `keep: "all"` | 8,000 | 2.0 MiB | 1,075 / 1,053 µs | 9 ms |
| | `keep: "all", checkpointEvery: 60` | 8,000 | 27.0 MiB | 1,094 / 1,071 µs | 9 ms |

- A tick costs about 210 bytes whatever the size of the state, because only checkpoints hold worlds. A full recording grows by 44 MiB an hour.
- A step does not get slower as the recording grows. Differences between rows of one game are noise of a busy machine. The extra time of a recorder is hashing.
- A step that drops a block takes 15 to 33 µs with the default bound.
- The bound counts ticks, not bytes. A game with large checkpoints or long texts in its actions needs a smaller `keep`.

`node scripts/bench-recording.mjs keep`, medians of three runs with Node 24 on a shared two-core machine with a load of 12.8.

**What else grows.** Looked for with this change:

| Holds | Bound |
| --- | --- |
| Ticker | Key presses since the last tick, and part of a tick |
| Agent on `step` | The first world, for `rewind` |
| Positions of sounds | The latest 256 and every loop. It used to be every sound of the game, sent to the host on each frame |
| Frames in tests | The last one. `recordFrame()` and `playFrame()` return a copy |
| Named worlds of a session, probes of a debug session | None. They live as long as the session |
| One texture for each color given to `drawSprite` or `drawRect` | **None.** A color that changes on every frame makes a new texture each time. Use `tint` or `opacity` for fades |

**Cost.** Hashing follows what a tick changed, like freezing. For breakout it adds about 5 µs per tick. When 1,000 entities all move it takes 1 to 2 ms, and for 10,000 at least 10 ms, so use `hashes: false` with a `checkpointEvery` of a second or more there. As text, ten minutes of breakout with an action in every tick take 2.9 MB, or 15.7 MB with a checkpoint at every tick. Measured with Node 24 on a busy two-core machine.

[`createTASSession`](../runtime/testing/tas.ts) plays a game tick by tick with named checkpoints, branches and a search for the shortest way to a goal. What it plays is a recording too.

## Seek and fork

[`seek(game, recording, tick)`](../runtime/sim/seek.ts) returns the world at a tick, played from the nearest checkpoint before it. `fork(game, recording, tick, name)` returns the start of a branch there, for `createRecorder` or `createTASSession`. The [guide](../templates/default/docs/recordings.md#go-back-and-try-something-else) has the pattern for a live game.

There is no branch manager. A recording is plain data and a world never changes, so the parent cannot be affected. Switching is using another recorder, and deleting a branch is dropping it. A branch has its own copy of the start, so it outlives its parent.

```
main    0 ── 1 ── 2 ── 3 ── 4 ── 5 ── 6      a checkpoint every 2 ticks
                  │         └ fork "b": tick 3 is played from 2
                  └ fork "a"                 start.lineage: [{ name: "a", tick: 2, world: hash }]
```

`lineage` lists the forks, the oldest first, with the hash of the world at each. A parent recorded with hashes has the same hash for that tick. A recorder keeps the lineage when it drops ticks.

[fork.test.ts](../demos/roguelike/fork.test.ts) pauses the encounter before the skeleton notices the hero, plays two futures and returns to the first. In the [viewer](../demos/roguelike/README.md#run-from-the-repository-root), F forks and B switches.

To compare rules from a shared tick, see [Two sets of rules from one tick](#two-sets-of-rules-from-one-tick).

### What goes back

| Subsystem | Captured | On seek and fork |
| --- | --- | --- |
| State, random cursor, tick | Yes | Exactly restored |
| Events | None wait between steps | `seek` returns none. To see those of a tick, `step` the world before it with `recording.ticks` |
| Sounds, particles, camera shake, flashes, transitions, floating text, tweens, saves | No | They cannot happen. A rule that starts one throws. What already plays goes on |
| Camera, lights, textures | No | Unchanged. Draw them from the world |
| Ticker | No | Its queued presses and its fraction stay with the game that owns it. Give a branch its own |
| Module variables and closures outside the state | No | Not seen. The hash shows it if a rule used one |
| Native physics | No | Refused while a physics world exists. `replay` still works, for looking only |

Everything is checked before a world is returned, and nothing is changed by an error:

| Refused | Message starts with |
| --- | --- |
| Another game, revision or tick rate | `This recording is from "mine" revision 2, but the game is at revision 3` |
| The same revision, but another result at that tick | `Cannot go to tick 6: these rules no longer play the recording the same. Tick 5: …` |
| Outside the recording, or dropped | `Cannot go to tick 3. This recording covers ticks 4 to 7. Ticks 1 to 4 were dropped` |
| Native physics | `Cannot go to tick 0: native physics is running` |

A recording without hashes cannot show a changed result.

### Choosing an interval

| Game | Checkpoint every | Heap | As text | Seek, median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Encounter, 100 ticks | — | 0.3 MiB | < 0.1 MiB | 1.9 ms | 13 ms |
| | 10 | 0.3 MiB | < 0.1 MiB | 0.2 ms | 7 ms |
| | 1 | 0.6 MiB | 0.2 MiB | 0.01 ms | 0.02 ms |
| Generated roguelike, 286 ticks | — | 0.5 MiB | < 0.1 MiB | 182 ms | 320 ms |
| | 60 | 0.6 MiB | 0.2 MiB | 36 ms | 75 ms |
| | 10 | 1.6 MiB | 0.8 MiB | 6.5 ms | 19 ms |
| | 1 | 12.0 MiB | 7.1 MiB | 0.01 ms | 0.03 ms |
| Breakout, 36,000 ticks | — | 7.7 MiB | 2.7 MiB | 471 ms | 780 ms |
| | 600 | 7.9 MiB | 3.0 MiB | 6.9 ms | 24 ms |
| | 60 | 8.6 MiB | 3.6 MiB | 0.3 ms | 8 ms |
| | 10 | 11.3 MiB | 6.6 MiB | 0.1 ms | 2 ms |
| | 1 | 38.9 MiB | 39.8 MiB | 0.5 ms | 8 ms |

`node scripts/bench-recording.mjs seek`, random ticks, medians of three runs, on the same busy machine with a load of 9.7. A seek steps at most `checkpointEvery - 1` times, so multiply the time of a step. The default is no checkpoint. Use 60 for a real-time game and about 10 for a turn-based one with a large state.

A checkpoint shares everything that did not change with its neighbours. So the price is what a game changes per interval: little for breakout, and two grids of visible tiles for the roguelike. Checkpoints leave together with their ticks.

## The same result in every host

Rules run in Node during tests and in embedded V8 in `arcane test` and `arcane dev`. One command plays the same seeded runs in both and compares the state after every tick:

```sh
cargo build -p arcane-engine
node scripts/check-parity.mjs     # ARCANE_BIN names another binary
```

The [runs](../scripts/parity/traces.ts) cover the encounter, card battler, sokoban, the generated roguelike, breakout, a walker, the hunt, the two-storey encounter, tower defense, random lines of sight in the [two-storey ruin](spatial.md#the-two-storey-ruin), paths, distance fields and views on random maps, and a stress test for numbers. A control with one number changed in its last bit must be reported with its tick, field and actions. CI runs it in the V8 job.

### Numbers

| Operation | Across hosts |
| --- | --- |
| `+ - * / %`, `Math.sqrt`, rounding, comparison | Exact by the language standard. Numbers are 64-bit floats |
| Whole numbers | Exact up to 2^53. Beyond that they are rounded, the same way everywhere |
| Bit operations, `Math.imul`, `ctx.rng` | Exact, on 32-bit integers |
| **`Math.sin`, `Math.cos`** | **They differ.** About 3 in 100 results have another last digit in Node 24 (V8 13.6) than in embedded V8 14.5, on every system. Use `sin` and `cos` from `@arcane/runtime/sim`, which use only exact operations |
| **`Math.tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `log`, `log2`, `log10`, `cbrt`, `sinh`, `cosh`, `tanh`** | **They differ in browsers and on Apple silicon.** On Linux x64, 200,000 calls of each gave the same results in Node and embedded V8, and on Windows x64 20,000 did. On macOS up to 1.3% (`asin`) differ between the two, and most differ from Linux. In Chromium 159, from 0.2% (`log2`) to 26% (`sinh`) of the results differ from Node 24. Do not use them in rules |
| `Math.hypot`, `pow`, `**` | The standard leaves the last digit open. On Linux 200,000 calls of each gave the same results in all three. On macOS and Windows some results of `pow` and `**` are others than on Linux, and on Windows 6 of 10,000 differ between Node and embedded V8. In rules write `x * x` and `Math.sqrt(x)` |
| `NaN`, `Infinity` | Refused in the state |
| `toLocaleString`, `localeCompare`, `Intl`, dates | Depend on the machine. Do not use them in rules |

The difference comes from how V8 is built. The embedded build uses another library for these two functions (`v8_use_libm_trig_functions` in its build files).

**Checked** with Node 24.24, the embedded V8 and Chromium 159, where [`check-browser.mjs`](browser.md#what-was-checked) replays the same runs. This was done on Linux x64, macOS on Apple silicon and Windows x64. The recordings of the 38 runs are the same on the three systems, byte for byte. `check-parity.mjs` prints a hash of them, to compare with another system. **Not checked:** other processors, systems and browsers.

### What a recording cannot cover

| State | Why | What happens |
| --- | --- | --- |
| Native physics: bodies, joints, contacts | It lives in Rust, outside the world, and does not exist in Node or `arcane test` | A rule that calls it throws. Use `aabbOverlap` and `circleAABBResolve` on the state, as breakout does, and `traceSegment` instead of `raycast`. Or run physics outside the game and pass its results in as an action |
| Camera, textures, lights, particles, sound | They belong to the screen and may differ between machines | Reading the camera, the window size or texture loading in a rule throws, and so does starting a sound, an effect or a save. Drawing should follow the world and the events |
| Frame time, keys, mouse, gamepad, touch | Different on every run | Reading them in a rule throws. Turn them into actions before the step |

## Invariants

An invariant is a promise with a stable `id`, a description and, if results are kept in files, a `revision`. It looks at one state (`state`) or at what a step did (`step`), and `when` limits where it applies. Declare it in `defineGame`, beside the rules.

| Where | What happens when it breaks |
| --- | --- |
| `step` with `checked(game)` | The step throws and names the invariant, so nothing is committed. Agents get the same message |
| `checkRandomPlay(game, { seed })` | The report has the verdict `"failed"` and the shortest game that was found |
| `checkExample(game, { seed }, steps)` | The same, for one written-out game |
| `checkReachableStates(game, { seed })` | The same, for [every state](#every-reachable-state) the game can get to. The game is a shortest one |
| `replayFailure(game, failure)` | A [saved failure](#saved-failures) is played again |
| `assertState(game, state)` | It throws. Only `state` promises are checked. Use it as the `validate` of a [save store](save-migrations.md) |
| `step` with the plain game | Nothing. The list is not read |

An invariant returns `true`, or the reason why it does not hold. When the reason has values in it, return `{ code, reason }`. The code names the kind of failure, such as `"player-below-zero"`. A shortened game keeps it, and so does a [saved failure](#saved-failures).

The engine adds two of its own to every check. `engine.rejection-is-atomic` compares each step that refused an action with a step that never got it. `engine.steps-complete` fails when a rule throws.

A checked step of card battler takes about 9 µs instead of 4 µs. Medians of 5,000 steps with Node 24 on a shared two-core machine.

**Random play** picks legal actions from the declared arguments. Lists and booleans need nothing else. An `"int"`, `"number"` or `"string"` argument needs `choices(state)` on the action. One action in five is one that `available` refuses, because refusals need testing too. A failing game is shortened until no single step or action can be left out. A quite different, shorter game may still exist.

### Every reachable state

[`checkReachableStates`](../runtime/testing/explore.ts) starts at one world and tries every action in every state it finds, nearest first. It checks the invariants on each step. With a `goal` it also answers two different questions:

| Property | Question |
| --- | --- |
| `engine.goal-reachable` | Is there a way to the goal? `witness` is a recording of a shortest one |
| `engine.goal-stays-reachable` | Is there still a way from every state? The counterexample is a shortest game into a dead end |

In the [key puzzle](../demos/key-puzzle/key-puzzle.ts) the first holds and the second fails. The one key also fits the chest:

```
Limits: seed 1, maxStates 10000. Explored: states 41, steps 246, depth 10, frontier 0.
passed within these bounds: engine.goal-reachable (revision 1, 1 of 41 cases). The goal can be reached
  A shortest game that does it has 9 steps.
FAILED: engine.goal-stays-reachable (revision 1, 41 of 41 cases). the goal cannot be reached any more. This is so in 8 of 41 states
  From seed 1, 5 steps:
  …
  5. open lock="chest"
```

**Two states are the same** when their [snapshots](architecture.md#logical-snapshots) are, random cursor included. That is all a rule can read.

- `world.tick` is left out. Rules and invariants cannot see it, and it would make every state new. A turn counter in the state does count.
- Key order and shared objects count, because a rule can notice both. So equal states may be visited twice, but different ones are never merged.

**`frontier`** is the number of states in which not everything was tried. At 0 the search has seen all there is.

| The search | Invariants without a counterexample | Goal not found | No dead end found |
| --- | --- | --- | --- |
| Finished, `frontier` 0 | `passed-within-bounds` | `failed` | `passed-within-bounds` |
| Reached `maxSteps`, which you asked for | `passed-within-bounds`, for games of that length | `unknown` | `unknown` |
| Reached `maxStates` or `timeLimitMs`, or an action could not be generated | `unknown` | `unknown` | `unknown` |

What was found counts in a cut search too: a broken invariant, a way to the goal, and a dead end if everything that can follow it was tried. Such a dead end has `minimal: false`, because a nearer one may be among the states that were not tried.

**It is still not a proof about the game.** It covers one start, the dice of one seed and one action per step. A real-time game may also do nothing in a step. Two keys held together need `moves`. Each `choices` must list everything that matters, or a way may be missed.

**A defeat is a dead end** unless `goal` accepts it. To ask whether every game can end, use `goal: ({ phase }) => phase !== "playing"`.

`session.findActions` runs on the same [search](../runtime/testing/search.ts). Use it to get one solution, from any point of a session.

**To save a dead end** as a [failure](#saved-failures), write it as an invariant, because a file cannot hold a goal. The [way-out policy](../demos/key-puzzle/way-out-policy.ts) searches from each state, and [the saved file](../demos/key-puzzle/failures/chest-takes-the-key.json) plays the five steps again.

**What is practical.** Memory is the number of states times the size of an encoded state. All of these were stopped by `maxStates`:

| Game, seed 1 | Encoded state | 10,000 states | 100,000 states |
| --- | ---: | --- | --- |
| Card battler | 2.5 KB | 33 MB, 5 s, every game of up to 11 steps | 340 MB, 28 s, up to 14 steps |
| Roguelike encounter | 2.2 KB | 42 MB, 15 s, up to 6 steps | 410 MB, 108 s, up to 9 steps |
| [Sokoban](../demos/sokoban/session.test.ts), a 5 × 3 level | 0.75 KB | 10 MB, 3 s | — |
| The same without its move counter | 0.75 KB | Finished with 183 states in 0.3 s | — |

Memory is what the search keeps. The process grew to 260–670 MB and 610–910 MB. Node 24 on a shared two-core machine with a load near 5, so read the times as rough.

A finished search needs a game that comes back to old states. Turn counters, logs and dice prevent that. The battler has all three and the encounter the first two. Search such a game with `maxSteps`, or leave a counter that no rule reads out of a copy:

```ts
const uncounted = defineGame({ ...sokoban, systems: [{ id: "forget-moves", run: (s) => ({ ...s, moves: 0 }) }] });
```

### What a verdict means

[What a check shows](verification.md) compares these with other evidence, such as tests, scripted players and pictures.

A [report](../runtime/testing/report.ts) is plain data with a `format` and a `version`. It names the game and its revision, the engine version, the method, the tool, the assumptions, the limits and what was explored. Each result has the property's ID and revision, the number of cases, how many applied, and a counterexample if there is one. `reportText(report)` gives the short version.

A counterexample is a [recording](#recordings) of the game up to the step that breaks the property, and the `actions` of that step. The last step is apart because it may have been refused or have thrown, which a recording cannot hold. It keeps the game as it was found too.

```ts
const { recording, actions } = counterexample;
const { world } = replay(game, recording);   // the moment before it breaks
step(checked(game), world, actions);         // throws and names the invariant
```

| Verdict | Meaning |
| --- | --- |
| `passed-within-bounds` | It held in every case looked at. Others may break it |
| `proved` | It holds in every case, under the listed assumptions. Only the method `"proof"` can say this. No engine tool does. One example, a [money transfer](audits/verified-transfer.md), uses a solver |
| `failed` | There is a counterexample |
| `not-applicable` | `when` was never true, so nothing was tested |
| `unknown` | A timeout, a limit, an action that cannot be generated, an error, or a tool without an answer |

The verdict is worked out in one place from the counts, so a tool cannot claim more. `assertPassed` accepts only the first two.

### Limits

- **A counterexample from `checkReachableStates` has the fewest steps.** One from random play is only shortened.
- **Random play is a sample.** Look at `actions` in the report: an action that never ran was not tested.
- **The engine version is that of the last release.** Two builds between releases carry the same one.
- **A changed rule does not change a revision by itself.** Raise the game's or the invariant's. In this repository, [CI lists changed promises](reviewing-promises.md) for the reviewer.
- **A time limit is checked between steps.** It cannot stop a rule that never returns.
- **Invariants see the end of a step,** not the states between two reactions.

### Findings

These invariants do not hold in the demos. They are recorded as tests and the rules are unchanged.

| Game | Invariant | What happens |
| --- | --- | --- |
| Encounter | HP is never below zero | The last hit can leave the skeleton at -4 HP |
| Card battler | A `damage` or `healed` event says how much HP changed | It says what the card does. The last hit reports 6 when 5 HP were left, and healing at full HP reports 4 |

## Comparing versions of a game

[`playCorpus(game, plan)`](../runtime/testing/corpus.ts) lets scripted players, called policies, play many seeds through `step`. Do it before and after a rule change, and [`compareCorpora`](../runtime/testing/corpus-summary.ts) says what changed on the same seeds.

```ts
const plan = balancePlan(seedsFrom(1, 40));             // seeds, policies, step budget, when a game is won
const before = playCorpus(generatedRoguelike, plan);    // revision 2
const after = playCorpus(sharperDagger, plan);          // revision 3: the hero hits for 6 instead of 5
console.log(comparisonText(compareCorpora(before, after)));
```

A policy is a function with an `id` and a `version`. It gets a random stream of its own, and what it remembers belongs to one game. `randomLegal` works for every game. The [roguelike](../demos/roguelike/balance.ts) adds one that heads for the stairs and a cautious one.

| Outcome | Meaning |
| --- | --- |
| `won`, `lost` | What the plan's `ended` said |
| `stuck` | The policy had no move, threw, or in a turn-based game had every action refused |
| `unreachable` | The plan's `unreachable` showed that the start cannot be won. Nobody played it |
| `crash` | A rule threw. With `checked(game)`, also a broken invariant |
| `out-of-budget` | Still going after `maxSteps`. A policy that walks in circles ends here too |

**The report** is plain data: the game's ID and revision, the engine version, the policies with their versions, the budget, how each seed started, and one row per game. A row has the outcome, the reason, the steps, a hash of the last world and the numbers that the plan's `measure` returned.

**The order of play does not matter.** Rows are sorted, and no game can see another. So the seeds can be split, played on several workers and joined with `mergeCorpora`. The result equals that of one call. There is no time limit, because a slower machine would then give other results.

### How sure the numbers are

| Number | 95% interval |
| --- | --- |
| Completion rate | Wilson score interval. Every game counts, blocked levels and crashes too |
| Mean, such as damage or steps to win | Percentile bootstrap: 10,000 resamples of the games, with a fixed seed |
| Change between versions | The same bootstrap over the difference of each pair, one pair per seed |

Each number comes with its sample size. A mean has no interval with fewer than ten cases or when all are the same. With fewer than about 20 cases the bootstrap is rather too narrow.

- **It is about seeds.** The interval says what other seeds of this generator could have given, with these policies. It covers nothing else.
- **A policy is not a player.** A rate says how a script fares. It does not measure whether the game is fun, fair or hard for people. Ask people.
- **Many numbers, some misses.** About one interval in 20 misses the true value, and there is one for each number and policy. Decide which one matters before you look, and confirm on seeds that you have not used.
- **Steps to win** compares only the seeds won in both versions. More wins can come with more steps, because harder levels join the wins.

`compareCorpora` refuses corpora with other seeds, starts, policy versions or budgets.

### Looking at one game

A comparison names the seed that changed most. `recordGame(game, plan, policy, seed)` plays it again as a [recording](#recordings), once for each version. After a crash, `crashedOn` has the actions of the last step. Give them to `checkExample` with the recorded ticks, and save the result as a [failure](#saved-failures).

### Blocked levels

[`regenerate(seed, { attempts, generate, problem })`](../runtime/procgen/regenerate.ts) makes a level, and again with other seeds for as long as `problem` gives a reason. The original seed decides all of them. The result lists each level that was thrown away, the original first, with its reason. After `attempts` levels it gives up and `found` is null.

The roguelike's own dungeons are never blocked, so [`collapsedRoguelike`](../demos/roguelike/balance.ts) closes some corridor tiles. A flood fill shows whether the stairs can still be reached. The start option `insteadOf` keeps the replaced levels, so reports and recordings have them.

### The two corpora

```sh
node scripts/compare-policies.mjs --seeds 12 --check               # CI
node scripts/compare-policies.mjs --seeds 400 --out /tmp/corpus     # the larger run
node scripts/compare-policies.mjs --replay /tmp/corpus/<file>.json  # play a recorded outlier again
```

`--check` also compares one worker with several. With `--out` the script writes both reports, the comparison, and the game whose damage changed most as two recordings. Seeds 1 to 400 gave:

| Policy | Won, attack 5 | Won, attack 6 | Change, 400 pairs | Change in damage |
| --- | --- | --- | --- | --- |
| `stairs-first` v1 | 14% (10.9 to 17.7) | 34.5% (30 to 39.3) | +20.5 points (16.5 to 24.5) | −2.0 (−2.4 to −1.7) |
| `cautious` v1 | 9.5% (7 to 12.8) | 39.5% (34.8 to 44.4) | +30 points (25.5 to 34.5) | −3.1 (−3.5 to −2.7) |
| `random-legal` v1 | 0% (0 to 1) | 0% (0 to 1) | 0 | −1.9 (−2.4 to −1.4) |

Nothing crashed or got stuck. Random play ran out of its 400 steps in 214 and 258 games. Of the collapsed dungeons, 172 of 400 were blocked. With up to four levels per seed, 155 were replaced and 17 stayed blocked.

These 2,400 games with 360,113 steps took 56 s on two workers, with Node 24 on a shared two-core machine. Most of a step is spent on the dungeon's view, which is computed and frozen again each turn.

## Two sets of rules from one tick

A corpus says what a rule change does on average. [`compareBranches(parent, recording, plan)`](../runtime/testing/branches.ts) shows where one game first goes another way, and why. Both branches start in the same world, with the same random cursor.

```typescript
const { first, explanations, branches, changedActions, control } = compareBranches(encounter, recording, {
  tick: 2,
  branches: [{ name: "usual", game: encounter }, { name: "retreat", game: encounterWith({ retreatBelow: 3 }), options: { retreatBelow: 3 } }],
  play: { inputs: recording.ticks.slice(2), refused: "stop" },   // or { policy: fighter }
  field: "state.game.player.hp",
});
first;               // { tick: 6, fields: [{ path: "state.game.messages[1]", … }, { path: "state.game.player.hp", values: [16, 20] }, …], ended: null }
explanations[0];     // as from explainChange(): 20 to 16, by "system:enemies"
```

**Fixed inputs or a policy.** The result says which one it was, in `play.kind`.

| `play` | Both branches | A difference comes from |
| --- | --- | --- |
| `{ inputs, refused }` | Get the same actions, whatever happens | The rules |
| `{ policy }` | Have a [player](#comparing-versions-of-a-game) that looks at its own branch | The rules, and then also the other choices. `changedActions` lists them |

After a difference, an input can be illegal in one branch. The branch lists it in `refused`, with the tick, the reason and what happened then: `"stop"` ends it before that tick, `"skip"` leaves the action out, and a policy plays on from there. With `"stop"` the branches can have different lengths. If one ends before anything differs, `first.ended` names it.

**Contracts.** `branches[i].contracts` is a [report](#invariants) of every invariant over the steps of that branch. It covers this one game.

**Control.** The first branch is played twice. If `control` is not null, the same rules did not play the same, and nothing in the comparison can be put down to the rules. For a full control, compare rules with themselves: `first` is null and all hashes are equal.

**Other rules need another `id` or `revision`.** A recording names the rules that made it. [encounter-rules.ts](../demos/roguelike/encounter-rules.ts) puts its options in the ID.

**In another process.** `branchManifests(comparison)` gives two plain objects, each with the options of its rules, how it was played, its recording with a hash for every tick, and the place where the two part. `replayBranches(make, manifests)` makes the rules again from the options, plays both, and throws if a tick or that place differs. The code of the rules is not in the files.

```sh
node scripts/compare-branches.mjs --rules retreat --options '{"retreatBelow":4}' --out /tmp/branches   # writes both and prints the next line
node scripts/compare-branches.mjs --replay /tmp/branches/usual.json /tmp/branches/retreat.json
```

`resumeBranch(game, recording, tick)` gives a recorder that goes on from there. To do that in a running game, see [Agent tooling](agent-tooling.md#comparing-rules-in-a-running-game).

What it cannot tell: `first` is the first tick whose worlds differ, not the first rule that ran differently. Where a rule did *not* write, there is no writer to show, only "no rule changed it", so read the explanation of the other branch. Events that leave no trace in the state are not compared. Native physics is refused, as for `seek`.

## Saved failures

A failed check can be kept as a file and played again, on a clean checkout with Node 24 and nothing installed:

```sh
node scripts/replay-failure.mjs demos/roguelike/failures/generated-hero-hp.json
```

```
demos/roguelike/failures/generated-hero-hp.json: Reproduced: "hp-in-range" breaks after 12 steps (12 before shortening): Hero has -1 HP
```

[`createFailure(game, result, source)`](../runtime/testing/failure.ts) takes a failed result of `checkRandomPlay`, `checkExample` or `checkReachableStates`. `encodeFailure` writes it as JSON.

| Field | Holds |
| --- | --- |
| `expect` | `"fails"` for a known defect, `"passes"` for a fixed one that must not come back |
| `game` | `module` and `export` say where the game is. `id`, `revision` and `tickRate` say which rules |
| `engine` | The engine version that saved it |
| `invariant` | `id`, `revision`, and the `code` if it gives one |
| `start` | The seed and start options, or a whole world |
| `original`, `shortened` | The actions of each step, the reason, and a hash of each world |

`module` is a path from the repository root to a `.ts` file, with no `..` and no leading `/`. The script refuses a link that leads outside. Loading a module runs it, so read a file from someone else as you would read their code.

**What counts as the same failure.** With `"fails"`, both traces must break the invariant after their last step and not earlier. The code must be the saved one. Without a code the reason must be the saved text. So a failure whose reason changes while it is shortened cannot be saved without a code. A rule that throws counts only for `engine.steps-complete`, with the same message.

With `"passes"`, both traces must play to the end and the invariant must hold everywhere, and apply at least once.

| Message | Meaning |
| --- | --- |
| `Damaged failure file` | Not JSON, or a field is missing or does not fit |
| `Changed content` | Another game, `revision` or `tickRate` |
| `Changed invariant`, `Missing invariant` | The promise is not the one that was saved |
| `Missing action`, `Refused action` | The inputs can no longer be played |
| `Stale checkpoint` | A world differs, so `setup` or a rule changed without a new revision |
| `Mismatch` | A known defect did not happen, or happened for another reason |
| `Another failure` | A rule threw instead |
| `Regression` | A fixed defect is back |
| `Not tested` | The invariant never applied, so nothing was shown |

### After a fix

A fixed defect makes its file fail: with `Changed content` if you raised the revision, and with `Mismatch` if not. Turn it into a regression test on purpose:

```sh
node scripts/replay-failure.mjs --update passes <file>
```

This plays the same inputs on the current rules and writes the new revisions and hashes. It writes nothing unless the invariant holds. `--update fails` does the same for a defect that is still there after a deliberate rule change. If an input is refused now, the trace no longer describes the game: save a new failure or delete the file.

### Files in the test suite

[demos/roguelike/failures/](../demos/roguelike/failures) is played by [failures.test.ts](../demos/roguelike/failures.test.ts), in Node and in `arcane test`. Embedded V8 cannot list a folder, so the test imports each file by name. In Node it fails if a file is not in the list.

The HP files use a policy, "HP is never below zero", that the games [do not promise](../demos/roguelike/hp-policy.ts). They test the tool.

**Limits.** The engine version is that of the last release, so it does not name a commit. A file holds no code: replaying it needs the module at its path. The script only loads modules of this repository. In your own project, call `replayFailure` in a test.

## Manifest

[`describeGame(game, { runs, views })`](../runtime/sim/manifest.ts) says what a game consists of and who uses which field. The result is plain data with a `format` and a `version`. `parseManifest` reads it from JSON and refuses one that does not fit. The [encounter's manifest](../demos/roguelike/encounter.manifest.json) is an example, made by [encounter-manifest.ts](../demos/roguelike/encounter-manifest.ts).

| Part | Comes from |
| --- | --- |
| `game`, `revision`, `actions` with arguments and guards, `systems`, `reactions` and `modifiers` in the order they run, `events` and `modifiable` values with fields, `invariants` | The registration. Nothing is listed twice, so a new effect appears once it is registered |
| `source`, `at` | [Error stacks](#source-lines) |
| `calls`, and entries with the basis `observed` | Playing the recordings in `runs` |
| Emitters and askers with the basis `inferred` | The text of a rule that says `emit("damage"` or `modify("damage"`. It may never happen |
| Readers with the basis `declared` | Paths that someone wrote down for a view |
| `problems` | [Checks](#problems) on all of this |
| `unknown` | What it cannot tell. It is never empty |

The same registrations in another order give the same text, and so do Node and embedded V8. Rules, guards, views and invariants are named by what they are and their ID, such as `system:enemies`. Paths start with `state`, as in a replay's `difference`. `[*]` is any entry of a list.

An entry, without two of its readers:

```json
{
  "path": "state.game.entities[*].hp",
  "readers": [
    { "by": "action:move", "basis": "observed", "at": "demos/roguelike/roguelike.ts:195", "runs": ["damage", "escape"] },
    { "by": "view:status", "basis": "observed", "at": "demos/roguelike/encounter.ts:228", "runs": ["damage", "escape"] }
  ],
  "writers": [{ "by": "action:move", "basis": "observed", "runs": ["damage"] }]
}
```

Agents and the command line can [ask questions](agent-tooling.md#questions-about-the-rules) instead of reading this. To find what changes a field, take its `writers`. To find what may influence the change, look for the paths that this writer reads. Here `action:move` also reads `state.equipment` in `attackOf`, and `action:equip` writes that. The writer's `runs` lead to the `test` of each run. Two fields used by one rule are not proof that one affects the other.

### Observed means seen, not complete

- **Only the listed runs count.** On the two routes of the encounter the hero never dies, so `system:enemies` is not listed as a writer of `state.game.phase`. It can write it.
- **A rule that never ran is unknown.** Its `calls` are empty and it is in `unknown`.
- **A read is followed by running the rule a second time** on stand-ins for the state's objects. If the second result differs, the reads are dropped and the rule is in `unknown`. The usual reason is a counter or another variable outside the state.
- **`whole: true`** marks an object that was copied, listed or passed on, as by `{ ...state }`. Any field in it may matter. This is an open question, not a list of reads.
- **Writes are changes.** Writing the same value again is not seen. There is no line for a write, only the rule's own `source`.
- **`at` is the first line that read the field.** There may be more.
- **A module variable is invisible**, unless it makes the second result differ.
- **Keys of a record are fields.** With units stored by ID, `state.units.goblin_1.hp` is a path of its own.

Without `runs`, nothing is played and `paths` has only declared entries. No world is made and no renderer is loaded.

### Views

Drawing code is not part of the game. Give a function that it calls, such as one that makes the text of the status panel, and its reads are observed like a rule's. The manifest cannot check that the screen really calls it. Where there is no such function, list the paths. They are marked `declared`, and one that no state has is a problem.

### Source lines

JavaScript does not say where a function is. So each rule is called once with an input that throws on first use, and the stack gives the line. No state exists at that moment. The line is the first one that uses an input, often the first line of the body and not the name of the rule. A rule that uses no input has `source: null`. A rule must not have effects outside the state anyway. One that has them before it looks at its input would cause them here too.

Files are named from the project folder, the one that holds `runtime/`. If the game lies elsewhere, they are named from the folder of the file that calls `defineGame`. Embedded V8 maps lines back to the TypeScript file. The errors of `defineGame` name lines in the same way.

### Problems

| Kind | Meaning |
| --- | --- |
| `undeclared-order` | Two systems, or two reactions to one event, use the same field, at least one writes it, and no `after` orders them. Objects taken whole are not counted. Two modifiers of one value always count, whether anything was played or not |
| `event-cycle` | Reactions can lead from an event back to it. That is fine if a charge runs out or a condition ends it |
| `unresolved-path` | A view declares a path that no state in the runs has |

An empty list proves nothing about rules that were not seen. Duplicate IDs, unknown names in `after` and `on`, and cycles in `after` never get this far: `defineGame` refuses them, with the lines of the rules.

**Cost.** Nothing in a normal game is watched. Describing 1,500 ticks of breakout takes about a second with Node 24 on a shared two-core machine.

## Why a field changed

[`createTracer(game, { fields, keep })`](../runtime/sim/trace.ts) steps a game and remembers which rule changed what. `explainChange(game, recording, field, tick)` answers the same question for a [recording](#recordings), so a live game does not have to be traced in advance. Tracing is off unless one of them is used.

A foe strikes for 7. The hero has 2 armor, a bandage gives back 1, and healing at the end of the tick gives 3. This is the example of [trace.test.ts](../runtime/sim/trace.test.ts):

```
state.hero.hp at tick 1: 10 → 9, complete
10 → 5   reaction:wound     action:strike { amount: 7 } → attack { amount: 7 } → reaction:wound
5 → 6    reaction:bandage   action:strike { amount: 7 } → attack { amount: 7 } → reaction:wound → wounded { lost: 5 } → reaction:bandage
6 → 9    system:heal        system:heal
```

The result is plain data, an `Explanation`. Rules are named and located as in the [manifest](#manifest). Each entry of `causes` has the arguments of the action or the values of the event.

**Armor is not a rule here,** but part of the function that applies the damage. So the event says 7 and the write says 5. As a [modifier](#modifiers) it would be listed by name, under `modified`, with the value before and after. `reads` says what the writer looked at, here `state.hero.armor` with the value 2 and the line that read it. Only `explainChange` finds this out, by running each rule a second time as the manifest does. A read is not proof that the field made a difference.

### What it does not know, it says

| Situation | `attribution` | `writes` |
| --- | --- | --- |
| Every change was seen during a rule | `complete` | One entry per change. None if the field did not change |
| The world was edited between steps, or came from a step that was not traced | `unknown`, or `incomplete` if rules changed the field too | An entry with `by: null` for the edit |
| An unfrozen object inside a frozen one was edited in place, also by `available` | The same | The same |
| The tick was dropped, not played, or came before a rewind | `unknown` | Empty |
| The field is not traced, or does not exist at that tick | `unknown` | Empty |
| The recording has no hash and no world for the tick | `incomplete` | What these rules do now |

`unknown` has the reason in words. A refused action never appears, and a step that throws leaves nothing. These are errors instead: a recording from another game or revision, or one that these rules play differently.

**Writes are changes.** A rule that writes the value that was there is not listed. An entry of a list is a position, so removing the first unit changes `state.units[0]`.

**After a rewind the trace starts over.** So does loading another save. A tracer follows one line of play. For anything older, use the recording, which keeps branches apart.

### After a reload

An explanation that was kept, for example as JSON, can point at lines that no longer fit. `staleRules(game, explanation)` lists the rules in it that `moved`, `changed` or are `gone`, with the line then and now. It compares the text of each rule, so it does not see a changed helper function or constant. Those show when the recording is played, if the result differs. Node and embedded V8 keep the text differently, so compare within one host.

### What it costs

| Game | Tracing | Step | Heap after an hour |
| --- | --- | ---: | ---: |
| Encounter, the route with the hit | Off | 28 µs | |
| | One field | 48 µs | |
| | Whole state | 92 µs | |
| Breakout, 216,000 ticks | Off | 26 µs | 0.5 MiB |
| | One field | 32 µs | 2.0 MiB |
| | Whole state | 83 µs | 19.6 MiB |

- **Off costs nothing that could be measured.** Before tracing existed, the same steps took 26 and 28 µs. The difference is noise in both directions.
- `keep` bounds writes, modified values and events together, 10,000 by default. Whole ticks are dropped, the oldest first. If one tick has more than that, it is dropped too. Ticks that did not change a traced field take no space.
- The bound counts entries, not bytes. Each one holds the old and new value of the traced fields. For the whole state that is every part a rule replaced, so name the fields in a long session.
- The encounter includes the first look at the state for every six steps.

`node scripts/bench-trace.mjs`, medians of seven runs with Node 24 on a shared two-core machine with a load of 10.9. Single runs were up to 1.7 times slower.

### From the tick to the screen

An explanation of these functions ends at the world. The agent's [`explain`](agent-tooling.md#questions-about-the-rules) adds the frames that ended with the tick. Which sound or picture came from an event is still not joined. The key for it is there: `event.index` is the position in the step's `events`.

## What a reaction cannot do

Card battler was ported to test this, and [effects.test.ts](../demos/card-battler/effects.test.ts) adds thorns, last stand and armor.

- **It cannot change an event before it applies.** The hit has already landed. Armor written as a reaction gives back HP after the fact, gets the wrong total when HP stopped at zero, and the event still reports the full hit. Use a [modifier](#modifiers), or put it in the function that applies the change, such as `hurt`.
- **It cannot place itself before a rule it does not own.** There is `after` but no `before`. "Last stand" works only once `defeat` declares that it comes later.
- **An undeclared order is still an order.** IDs decide it, so renaming a reaction can change a result. Declare `after` when two reactions to one event touch the same field. The [manifest](#problems) reports pairs that do not.
- **It cannot add a required field to the state of a game it extends.** The original rules return the original type. A [module](#modules) can.

## Modifiers

A rule can let others change a value before it uses it. The game declares the value in `modifiable`, and the rule asks with `ctx.modify`:

```ts
modifiable: { damage: { value: "int", about: { target: ["hero", "skeleton"] } } },
// in a rule
const lost = ctx.modify("damage", 4, { target: "hero" });
// anywhere in the game or its modules
modifiers: [{ id: "absorb", of: "damage", run: (state, amount, { target }) => target === "hero" ? Math.max(0, amount - 2) : amount }],
```

- **They are pure.** A modifier gets no random numbers and cannot emit. It returns the value and nothing else. It sees the state from before the rule that asks.
- **They are ordered** by `after`, then by ID, among the modifiers of one value. The [manifest](#problems) reports every pair without a declared order, because armor before a doubled hit is not the same as after it.
- **They are checked.** The value must fit its field when the rule asks and after each modifier. The error names the modifier, and nothing is committed.
- **They are explained.** `explainChange` lists each one that the writer asked, with the value before and after, also those that changed nothing. `arcane impact` goes from what a modifier reads to the rules that ask for its value.
- **The rule keeps control.** It decides when to ask, and what to do with a result such as a negative number. `available` cannot ask.

A value is one number, text or boolean. To let others change two things, declare two values.

## Modules

A module is a feature written apart from the game, with its own part of the state, actions, events, systems, reactions, modifiers and invariants. [`combine`](../runtime/sim/modules.ts) adds modules to a game and returns an ordinary game. `step` and every tool on this page know nothing of modules. The [encounter with armor and poison](../demos/roguelike/modules) is the example. Neither module imports the other:

```ts
export const armor = defineModule(encounter, {
  id: "armor",                          // its part of the state is `state.armor`
  revision: 1,
  setup: () => ({ points: 4 }),
}, {
  modifiers: [{
    id: "absorb",
    of: "damage",
    run: ({ armor }, amount, { target }) => target === "hero" && armor.points > 0 ? Math.max(0, amount - 2) : amount,
  }],
  reactions: [{
    id: "wear",
    on: "damage",
    run: ({ armor }, { target }) => target === "hero" && armor.points > 0 ? { points: armor.points - 1 } : armor,
  }],
});

export const hardEncounter = combine(encounter, [armor, poison], { after: { frail: ["absorb"] } });
```

The first object says what the module is, the second what it does. `defineModule` takes them apart so that TypeScript knows the first when it reads the second. The game is only there for its types.

### What a module may read and write

| | |
| --- | --- |
| Reads | Its own part, and what it lists under `reads`, such as `playing: ({ game }) => game.phase === "playing"`. Nothing else is there, not even at run time. Events and the `about` of a modifiable value are given to it |
| Writes | Its own part. Every rule returns that part, so a module cannot change a field of the game or of another module |
| Asks for | A change of a `modifiable` value, or anything that the game does in answer to an event. Poison emits `hurt`, and a reaction of the encounter takes the HP and decides whether the hero is dead |

So every change of the game's own state is made by the game's own rules. The price is that a game has to offer something first. The encounter offers `damage`, `hurt` and `waited`. A module that needs more has to ask the owner of the game, or the owner adds the reaction where the game is combined: `combine(defineGame({ ...game, reactions: [...] }), modules)`.

A module that needs another one is defined on a game that has it: `defineModule(combine(duel, [curse]), { … })`. Then it can read its part and react to its events.

### Order between modules

The list has no order. Modules are sorted by ID, and their rules sort like all others. Inside a module, `after` can name rules of the game. Between two modules that do not know each other, whoever combines them decides, with `after` in `combine`. An ID that no rule has is an error.

### Names

Two actions, events or modules with one name are refused by `combine`, and so are two rules with one ID. All of them are in one message, with the modules and lines. A module named like a field of the game's state is refused when a world is created, because only then is the state known.

### Saves, recordings and reloads

The combined game has an ID such as `roguelike-encounter+armor@1+poison@1`. Raise the `revision` of a module when its rules change, as for a game.

| A module is | Save or world of before | Recording |
| --- | --- | --- |
| Added | Lacks its part. Raise the save version and [add the part in a migration](save-migrations.md#modules). Without it, the first rule of the module that runs throws and says so | Refused by `replay`, `seek` and `fork`. Play it with the game that made it |
| Removed | Still has its part. The other rules carry it along and nothing reads it. A migration can drop it | Refused |
| Changed, same shape | Loads | Refused once its `revision` is raised. Before that, `replay` shows the first difference |
| Changed, other shape | Needs a migration of its part | Refused, as above |

A [reload](testing-hot-reload.md) follows the same rules as a save. Editing a module goes on at the same tick. Adding one needs the migration, and the reload is refused until it is there.

### Findings

Three shapes were tried on armor and poison. They gave the same HP on every turn of the test fight. [ADR-028](technical-decisions.md#adr-028-modules-own-their-part-and-ask-for-the-rest) says why this one was chosen.

- **A promise can assume that no modules exist.** "The dead do not hit" was checked as "HP does not fall once the skeleton is dead". Poison breaks that. A [written-out game](../demos/roguelike/modules/poison.test.ts) shows it, and random play with seed 1 does not get that far. The invariant now leaves out HP that `hurt` asked for, in revision 2.
- **An action has to take the turn itself.** The encounter counts turns in its own rules. So drinking the antidote emits `waited`, which lets the hero wait.

| Encounter | Lines | A step |
| --- | ---: | ---: |
| Before | 209 | 23.2 µs |
| With `damage`, `hurt` and `waited`, no modules | 237 | 23.5 µs |
| With armor and poison | 237 + 86 in three files | 25.4 µs |

`node scripts/bench-modules.mjs <checkout of before>`, 9 processes each, Node 24 on a shared two-core machine with a load of 1.5. Single processes differed by up to 0.9 µs. Another 8 lines changed in the shared combat rules, where a hit asks how much of it lands. A step of breakout, which asks for nothing, takes 2.7 µs before and after. Recordings of 21 runs made with the engine from before are the same text now, world by world.

### Limits

- **`setup` of a module gets no seed and no start options.** Use fixed values, or draw in its first rule.
- **A value given to a function that makes a module is not in the recording.** If you make one armor with 4 points and one with 8, give them different revisions.
- **One save version covers the game and all modules.** The game's owner writes the migrations.
- **A rule of the game that returns a new state without `...state` drops the parts of modules.** The next rule of the module says so, but not which rule did it. [`explainChange`](#why-a-field-changed) on `state.armor` does.
- **An event is trusted.** A module can emit an event of the game that did not happen.
- Drawing code, saves on disk and native physics are outside of all this, as for any game.

## Agents

`registerAgent({ game, world: () => world, commit })` gives an agent the game's actions, with their arguments, descriptions and refusals. An executed action is one `step`, then the `commit` that key presses use. A simulated action is a step whose world is dropped. A refused action returns its reason and does not call `commit`. `listActions()` asks the same check, so it lists what a player could do now and why the rest is refused. For `"int"`, `"number"` and `"string"` arguments it tries the action's `choices`.

`arcane dev` keeps the world of such a game over an edit of its code. `saves` and `restore` say how, see [Hot Reload](testing-hot-reload.md).

An agent can say which `tick` an action was decided for. If the game has moved on, the action is refused as stale. See [Agent tooling](agent-tooling.md#ticks-and-stale-actions) for this, for observations and for played frames.

A demo that only draws registers a name and `probes`. An agent can look at it and play its keys. The [architecture notes](architecture.md#agent-protocol-runtimeagent) compare the two.
