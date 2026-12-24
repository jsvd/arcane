# Simulation

[`runtime/sim`](../runtime/sim/index.ts) is the engine's rule core. A game is data plus rules, and `step(game, world, actions)` applies them. Keys, agents, previews and tests call the same function. To write a game with it, read the [guide for game authors](../templates/default/docs/simulation.md). This page records what the engine promises and what it does not.

| Game | Shows |
| --- | --- |
| [Structured template](../templates/structured/src/game.ts) | Inventory, equipment, combat, an agent and tests |
| [Card battler](../demos/card-battler/card-battler.ts) | Phases, two sides, shuffles, a reaction. [More card effects](../demos/card-battler/effects.test.ts) as an exercise |
| [Roguelike encounter](../demos/roguelike/encounter.ts) | Existing rules wrapped as actions and ordered systems |
| [Sokoban](../demos/sokoban/sokoban.ts) | Undo by keeping old worlds. The level is a start option. [Goal search](../demos/sokoban/session.test.ts) finds the solution |
| [Breakout](../demos/breakout/breakout.ts) | A real-time game on [fixed ticks](#fixed-ticks) |

## Guarantees

| Guarantee | How |
| --- | --- |
| The given world never changes | Rules return new state. `step` freezes every state it sees, so an edit throws and names the rule |
| The world can be saved | A new part of the state is checked when it is frozen. `NaN`, functions and class instances are refused with their path. A cycle is refused too |
| A refused action changes nothing | `available` has no random numbers and no way to emit. `run` is not called |
| A failed step changes nothing | `step` throws. The caller still holds the old world |
| Registration order has no effect | Systems and reactions sort by `after`, then by ID |
| Invariants are checked where asked | `checked(game)` checks every live step, and `checkRandomPlay` checks random games. The plain game does not look at them |
| Reaction loops end | More than `maxEvents` events, 1,000 by default, makes the step throw |

**Freezing is always on.** There is no switch, so a rule that works in tests works in the game. A frozen object is not visited again, so the cost follows what a rule changed. One step that moves 1,000 entities takes about 0.16 ms, against 0.02 ms for the bare rule. For 10,000 it takes about 1.6 ms, against 0.2 ms. Medians of 200 steps with Node 24 on a shared two-core machine.

**Rules cannot reach outside.** Native physics, frame time, keys, the camera, the window size and texture loading throw when `setup`, `available` or a rule calls them, in every host. The message says what to do instead. See [what a recording cannot cover](#what-a-recording-cannot-cover).

**Not enforced.** TypeScript rejects an action name used twice in one `actions` object. If two objects are spread together, the later one wins without a word, so keep registrations in one place. A rule can still call `Date.now()` or `Math.random()`, or read a module variable. Replaying a recording right after it was made finds these. A frozen object that holds an unfrozen one is taken as checked. The [snapshot codec](architecture.md#logical-snapshots) refuses what slips through when the world is saved.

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
- **A recording fits one revision.** `replay` refuses another game, revision or tick rate. Raise `revision` when a rule change makes old recordings play differently. To compare two versions of the rules on purpose, change `revision` in a copy of the recording, which is plain data.

```
Tick 4: state.gold is 57, but the recording has 58. Actions of this tick: [{"type":"double"},{"type":"find"}]
```

`tick` is `world.tick` after the step. Tick 0 is the start, so a difference there comes from `setup`. The replay stops at the first difference. If the recording cannot check the tick before it, the message says that the cause may be earlier.

Worlds are equal when a rule that reads them would see the same values. `0` and `-0` differ. Key order, sharing and fields that are `undefined` do not count.

**Cost.** Hashing follows what a tick changed, like freezing. For breakout it adds about 5 µs per tick. When 1,000 entities all move it takes 1 to 2 ms, and for 10,000 at least 10 ms, so use `hashes: false` with a `checkpointEvery` of a second or more there. Ten minutes of breakout with an action in every tick take 2.9 MB, or 15.7 MB with a checkpoint at every tick. Measured with Node 24 on a busy two-core machine.

[`createTASSession`](../runtime/testing/tas.ts) plays a game tick by tick with named checkpoints, branches and a search for the shortest way to a goal. What it plays is a recording too.

## The same result in every host

Rules run in Node during tests and in embedded V8 in `arcane test` and `arcane dev`. One command plays 14 seeded runs in both and compares the state after every tick:

```sh
cargo build -p arcane-engine
node scripts/check-parity.mjs     # ARCANE_BIN names another binary
```

The [runs](../scripts/parity/traces.ts) cover the encounter, card battler, sokoban, the generated roguelike, breakout, a walker in the [two-storey ruin](spatial.md#the-two-storey-ruin) and a stress test for numbers. A control with one number changed in its last bit must be reported with its tick, field and actions. CI runs it in the V8 job.

### Numbers

| Operation | Across hosts |
| --- | --- |
| `+ - * / %`, `Math.sqrt`, rounding, comparison | Exact by the language standard. Numbers are 64-bit floats |
| Whole numbers | Exact up to 2^53. Beyond that they are rounded, the same way everywhere |
| Bit operations, `Math.imul`, `ctx.rng` | Exact, on 32-bit integers |
| **`Math.sin`, `Math.cos`** | **They differ.** About 3 in 100 results have another last digit in Node 24 (V8 13.6) than in embedded V8 14.5. Use `sin` and `cos` from `@arcane/runtime/sim`, which use only exact operations |
| `Math.tan`, `atan2`, `hypot`, `pow`, `**`, `exp`, `log` and the rest | The standard leaves the last digit open. 200,000 calls of each gave the same results in both hosts. Another engine or a later V8 may differ |
| `NaN`, `Infinity` | Refused in the state |
| `toLocaleString`, `localeCompare`, `Intl`, dates | Depend on the machine. Do not use them in rules |

The difference comes from how V8 is built. The embedded build uses another library for these two functions (`v8_use_libm_trig_functions` in its build files).

**Checked** on Linux x64 with Node 24.24 and the embedded V8. **Not checked:** other processors and systems, and browsers.

### What a recording cannot cover

| State | Why | What happens |
| --- | --- | --- |
| Native physics: bodies, joints, contacts | It lives in Rust, outside the world, and does not exist in Node or `arcane test` | A rule that calls it throws. Use `aabbOverlap` and `circleAABBResolve` on the state, as breakout does. Or run physics outside the game and pass its results in as an action |
| Camera, textures, lights, particles, sound | They belong to the screen and may differ between machines | Reading the camera, the window size or texture loading in a rule throws. Drawing should follow the world and the events |
| Frame time, keys, mouse, gamepad, touch | Different on every run | Reading them in a rule throws. Turn them into actions before the step |

## Invariants

An invariant is a promise with a stable `id`, a `revision` and a description. It looks at one state (`state`) or at what a step did (`step`), and `when` limits where it applies. Declare it in `defineGame`, beside the rules.

| Where | What happens when it breaks |
| --- | --- |
| `step` with `checked(game)` | The step throws and names the invariant, so nothing is committed. Agents get the same message |
| `checkRandomPlay(game, { seed })` | The report has the verdict `"failed"` and the shortest game that was found |
| `checkExample(game, { seed }, steps)` | The same, for one written-out game |
| `step` with the plain game | Nothing. The list is not read |

The engine adds two of its own to every check. `engine.rejection-is-atomic` compares each step that refused an action with a step that never got it. `engine.steps-complete` fails when a rule throws.

A checked step of card battler takes about 9 µs instead of 4 µs. Medians of 5,000 steps with Node 24 on a shared two-core machine.

**Random play** picks legal actions from the declared arguments. Lists and booleans need nothing else. An `"int"`, `"number"` or `"string"` argument needs `choices(state)` on the action. One action in five is one that `available` refuses, because refusals need testing too. A failing game is shortened until no single step or action can be left out. A quite different, shorter game may still exist.

### What a verdict means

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
| `proved` | It holds in every case, under the listed assumptions. Only the method `"proof"` can say this, and no engine tool does yet |
| `failed` | There is a counterexample |
| `not-applicable` | `when` was never true, so nothing was tested |
| `unknown` | A timeout, an action that cannot be generated, an error, or a tool without an answer |

The verdict is worked out in one place from the counts, so a tool cannot claim more. `assertPassed` accepts only the first two.

### Limits

- **Random play is a sample.** Look at `actions` in the report: an action that never ran was not tested.
- **The engine version is that of the last release.** Two builds between releases carry the same one.
- **A changed rule does not change a revision by itself.** Raise the game's or the invariant's.
- **A time limit is checked between steps.** It cannot stop a rule that never returns.
- **Invariants see the end of a step,** not the states between two reactions.

### Findings

These invariants do not hold in the demos. They are recorded as tests and the rules are unchanged.

| Game | Invariant | What happens |
| --- | --- | --- |
| Encounter | HP is never below zero | The last hit can leave the skeleton at -4 HP |
| Card battler | A `damage` or `healed` event says how much HP changed | It says what the card does. The last hit reports 6 when 5 HP were left, and healing at full HP reports 4 |

## What a reaction cannot do

Card battler was ported to test this, and [effects.test.ts](../demos/card-battler/effects.test.ts) adds thorns, last stand and armor.

- **It cannot change an event before it applies.** The hit has already landed. Armor written as a reaction gives back HP after the fact, gets the wrong total when HP stopped at zero, and the event still reports the full hit. A modifier belongs in the function that applies the change, such as `hurt`.
- **It cannot place itself before a rule it does not own.** There is `after` but no `before`. "Last stand" works only once `defeat` declares that it comes later.
- **An undeclared order is still an order.** IDs decide it, so renaming a reaction can change a result. Declare `after` when two reactions to one event touch the same field.
- **It cannot add a required field to the state of a game it extends.** The original rules return the original type. An optional field works.

## Agents

`registerAgent({ game, world: () => world, commit })` gives an agent the game's actions, with their arguments, descriptions and refusals. An executed action is one `step`, then the `commit` that key presses use. A simulated action is a step whose world is dropped. A refused action returns its reason and does not call `commit`.

Demos that do not run on `step` register `getState` and `setState` instead. The [architecture notes](architecture.md#agent-protocol-runtimeagent) list what that adapter cannot guarantee.
