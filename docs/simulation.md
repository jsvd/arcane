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
| The world can be saved | A new part of the state is checked when it is frozen. `NaN`, functions and class instances are refused with their path. A cycle is refused too |
| A refused action changes nothing | `available` has no random numbers and no way to emit. `run` is not called |
| A failed step changes nothing | `step` throws. The caller still holds the old world |
| Registration order has no effect | Systems and reactions sort by `after`, then by ID |
| Reaction loops end | More than `maxEvents` events, 1,000 by default, makes the step throw |

**Freezing is always on.** There is no switch, so a rule that works in tests works in the game. A frozen object is not visited again, so the cost follows what a rule changed. One step that moves 1,000 entities takes about 0.16 ms, against 0.02 ms for the bare rule. For 10,000 it takes about 1.6 ms, against 0.2 ms. Medians of 200 steps with Node 24 on a shared two-core machine.

**Not enforced.** TypeScript rejects an action name used twice in one `actions` object. If two objects are spread together, the later one wins without a word, so keep registrations in one place. A rule can still read a clock, `Math.random()` or a module variable, and a getter in the state is not refused until the world is saved. A frozen object that holds an unfrozen one is taken as checked. The [snapshot codec](architecture.md#logical-snapshots) refuses what slips through when the world is saved.

## One step

1. Each action in turn. Arguments are checked, then `available`, then `run`.
2. After each action, its events in the order they were emitted. For each event, every reaction in order. Events from reactions join the end of the queue.
3. Each system in order, settling its events in the same way.
4. `tick` goes up by one.

In a game with `turnBased: true`, a step in which no action applied returns the same world. Otherwise a refused move would still give the enemies a turn. A real-time game leaves it out, and time passes on every step.

An event's `cause` is `{ action, index }`, `{ system }` or `{ reaction, event }`. The numbers are positions in the step's `actions` and `events`, so a reader can follow a chain back to the action that started it.

## What a reaction cannot do

Card battler was ported to test this, and [effects.test.ts](../demos/card-battler/effects.test.ts) adds thorns, last stand and armor.

- **It cannot change an event before it applies.** The hit has already landed. Armor written as a reaction gives back HP after the fact, gets the wrong total when HP stopped at zero, and the event still reports the full hit. A modifier belongs in the function that applies the change, such as `hurt`.
- **It cannot place itself before a rule it does not own.** There is `after` but no `before`. "Last stand" works only once `defeat` declares that it comes later.
- **An undeclared order is still an order.** IDs decide it, so renaming a reaction can change a result. Declare `after` when two reactions to one event touch the same field.
- **It cannot add a required field to the state of a game it extends.** The original rules return the original type. An optional field works.

## Agents

`registerAgent({ game, world: () => world, commit })` gives an agent the game's actions, with their arguments, descriptions and refusals. An executed action is one `step`, then the `commit` that key presses use. A simulated action is a step whose world is dropped. A refused action returns its reason and does not call `commit`.

Demos that do not run on `step` register `getState` and `setState` instead. The [architecture notes](architecture.md#agent-protocol-runtimeagent) list what that adapter cannot guarantee.
