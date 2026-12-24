# Simulation

[`runtime/sim`](../runtime/sim/index.ts) is the engine's rule core. A game is data plus rules, and `step(game, world, actions)` applies them. Keys, agents, previews and tests call the same function. To write a game with it, read the [guide for game authors](../templates/default/docs/simulation.md). This page records what the engine promises and what it does not.

| Game | Shows |
| --- | --- |
| [Structured template](../templates/structured/src/game.ts) | Inventory, equipment, combat, an agent and tests |
| [Card battler](../demos/card-battler/card-battler.ts) | Phases, two sides, shuffles, a reaction. [More card effects](../demos/card-battler/effects.test.ts) as an exercise |
| [Roguelike encounter](../demos/roguelike/encounter.ts) | Existing rules wrapped as actions and ordered systems |
| [Sokoban](../demos/sokoban/sokoban.ts) | Undo by keeping old worlds |

## Guarantees

| Guarantee | How |
| --- | --- |
| The given world never changes | Rules return new state. `step` freezes every state it sees, so an edit throws and names the rule |
| The world can be saved | A new part of the state is checked when it is frozen. `NaN`, functions and class instances are refused with their path |
| A refused action changes nothing | `available` has no random numbers and no way to emit. `run` is not called |
| A failed step changes nothing | `step` throws. The caller still holds the old world |
| Registration order has no effect | Systems and reactions sort by `after`, then by ID |
| Invariants are checked where asked | `checked(game)` checks every live step, and `checkRandomPlay` checks random games. The plain game does not look at them |
| Reaction loops end | More than `maxEvents` events, 1,000 by default, makes the step throw |

**Freezing is always on.** There is no switch, so a rule that works in tests works in the game. A frozen object is not visited again, so the cost follows what a rule changed. One step that moves 1,000 entities takes about 0.16 ms, against 0.02 ms for the bare rule. For 10,000 it takes about 1.6 ms, against 0.2 ms. Medians of 200 steps with Node 24 on a shared two-core machine.

**Not enforced.** TypeScript rejects an action name used twice in one `actions` object. If two objects are spread together, the later one wins without a word, so keep registrations in one place. A rule can still read a clock, `Math.random()` or a module variable. A frozen object that holds an unfrozen one is taken as checked. The [snapshot codec](architecture.md#logical-snapshots) refuses what slips through when the world is saved.

## One step

1. Each action in turn. Arguments are checked, then `available`, then `run`.
2. After each action, its events in the order they were emitted. For each event, every reaction in order. Events from reactions join the end of the queue.
3. Each system in order, settling its events in the same way.
4. `tick` goes up by one.

In a game with `turnBased: true`, a step in which no action applied returns the same world. Otherwise a refused move would still give the enemies a turn. A real-time game leaves it out, and time passes on every step.

An event's `cause` is `{ action, index }`, `{ system }` or `{ reaction, event }`. The numbers are positions in the step's `actions` and `events`, so a reader can follow a chain back to the action that started it.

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
