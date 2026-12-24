# RFC 1: one step for every game rule

For [#46](https://github.com/jsvd/arcane/issues/46). Evidence: the [state ownership audit](../audits/state-ownership.md) (#45), the [host boundary audit](../audits/host-boundaries.md) (#44) and the [engine guarantees](../audits/engine-guarantees.md) (#62).

**Status: accepted.** Decided on 24 December 2026 while the maintainer was away, and reviewed by him later that day. He asked about extensibility: separate modules could not change a hit before it lands, and games could not be put together from parts. [#122](https://github.com/jsvd/arcane/issues/122) [added both](#modules). [Reversing the decision](#if-this-is-wrong) says what to undo.

## Decision

A game is data plus rules. One function, `step`, applies them. Player input, agents, previews, tests and replays all call it. `createStore`, the mutation primitives and the unused rule system go away. This is a breaking release with no compatibility layer.

```ts
import { defineGame, createWorld, step } from "@arcane/runtime/sim";

const skirmish = defineGame({
  id: "skirmish",
  revision: 1,
  turnBased: true,
  events: { damage: { target: ["hero", "goblin"], amount: "int" } },
  setup: () => ({ hero: { hp: 10, thorns: 1 }, goblin: { hp: 6 } }),

  actions: {
    hit: {
      description: "Attack the goblin",
      available: (s) => s.goblin.hp > 0 || "The goblin is already dead",
      run(s, _args, ctx) {
        const damage = ctx.rng.int(1, 3);
        ctx.emit("damage", { target: "goblin", amount: damage });
        return { ...s, goblin: { hp: s.goblin.hp - damage } };
      },
    },
  },

  systems: [],     // run once per tick, after the actions
  reactions: [],   // run on events, inside the step
});

let world = createWorld(skirmish, { seed: 7 });
const result = step(skirmish, world, [{ type: "hit" }]);
world = result.world;
result.events;            // [{ type: "damage", target: "goblin", amount: 2, cause: … }]
```

**The world** is `{ tick, rng, state }`. It is plain data. The random cursor is stored as numbers, so a save, fork or rewind cannot lose it. `ctx.rng` is a handle that exists only during the step.

**A step** is one logical tick. It applies the given actions in order, then runs the systems, then adds one to `tick`. A real-time game steps at a fixed rate. A turn-based game steps once per action, and with `turnBased` a step where no action applies changes nothing, so walking into a wall does not give the enemies a turn. Rules never read the clock.

**Rules** take a state and return the next one. They do not edit their input. The step freezes every new part of the state, which catches a rule that tries, and refuses values that a save could not keep.

**A rejected action** changes nothing, spends no random draws and carries a reason. The other actions in the tick still run. If a rule throws, `step` throws an error that names the rule. Nothing is committed, because the caller still holds the old world.

**Events** are how rules speak to each other and to the screen. Events are declared with their fields, which gives them types and lets tools list them. Reactions handle them inside the step. `after` fixes the order of reactions and systems, and IDs decide the rest. Each event names its cause. A step that passes the event limit throws. Sound, particles and UI read `result.events` after the step and cannot change the outcome.

**A recording** is the seed, the start options, the game's revision and the actions of each tick. A preview is a step whose result is thrown away.

## Decisions by subsystem

| Subsystem | Decision | Why | Main alternative | Confidence |
| --- | --- | --- | --- | --- |
| State store | **Remove** | Two of 31 demos use it. Its observers depend on registration order, run after the commit and mistake removals for damage | Fix observers. The order and atomicity problems remain, because they come from reacting after the commit | High |
| Scheduler | **Replace** with `step` | No logical tick exists. Tweens, particles, transitions, animated tiles, autosave and physics each keep their own clock | Keep frame callbacks and record `dt`. Replays then depend on frame rate | High |
| Serialization | **Retain** the snapshot codec | It already refuses what it cannot restore. Saves use it since #15 | Structured clone. It silently drops the RNG handle | High |
| Random numbers | **Evolve** | A handle inside state is the one value the codec needs a special case for | Keep handles in state | High |
| Agent protocol | **Evolve** | One adapter replaces two. Results return events and changes instead of 31 KB of state | Keep `getState` and `setState`. Agents can then bypass the rules | High |
| Extension points | **Replace** observers and `system`/`rule`/`extend` with ordered reactions | The old rule API has no users | Priorities as numbers. They hide why the order matters | Medium |
| Replay and TAS | **Evolve** to actions per tick | Recorded mutations are closures, which cannot be saved | Record input frames. They were removed with #14, because nothing used them to test input | High |
| `WorldSnapshot` and physics snapshots | **Remove** | The operations cannot be called, and their format loses joints, sleep and rotation | Finish them. No game needs it yet | Medium |
| Host | **Retain** Rust with embedded V8, behind one `Host` interface | An idle roguelike frame spends 11 µs crossing into Rust, so speed gives no reason to change. But 20 modules guess their host, and headless physics silently does nothing | Replace V8 with Node or a browser shell. That rewrites the window, input and renderer to save 11 µs a frame | High |
| Renderer interface | **Replace** direct operations with one submitted frame: ordered passes of packed draws | Draw order between tilemaps and sprites is lost today, and #26 has nowhere to start or stop a mask | Move the renderer to TypeScript and WebGPU. That is 9,600 lines before there is a browser build to compare with | High on the split, medium on its shape |

A component-based design (ECS) was considered and not chosen. Updating and querying 10,000 plain entities takes about 0.1 ms, so there is no measured problem for it to solve.

## The host

Headless runs become a host of their own instead of a set of missing operations. That host keeps the camera, tiles and IDs, and it records frames for tests. Calling physics where there is none is an error. The [host audit](../audits/host-boundaries.md#recommendation) has the interface and the order of work. In its prototype, 13 unmodified demos gave identical frames on the Rust host and on a 49-line host without Rust.

Input and time reach a game as data. Rules get them only through the actions passed to `step`.

## Changing enemy behavior under this design

Take the change in #53: skeletons notice the hero from closer by.

1. **Find it.** The agent lists the game's systems and sees `enemies.turn`, with its source location (#47).
2. **Change it.** It edits one function that takes a state and returns the next one.
3. **Restore a moment.** It loads the recording and steps to the tick before detection. That world is a value, so keeping it is the branch.
4. **Compare.** It steps both versions with the same actions and reports the first tick and field that differ (#52).
5. **Check.** Registered invariants run on every step of both branches (#16). The minimum-threat rule from #53 rejects a skeleton that stopped being dangerous.

**Still unknown:** how reactions feel in a game with many card effects, and whether real-time games with thousands of moving parts can afford to return new state each tick. The audit measured 0.5 ms for 10,000 entities, on one simple case.

## Migration

No old project is supported. Every demo is ported or already independent of the removed parts.

| Before | After |
| --- | --- |
| `createStore(state)` and `store.dispatch([update("hp", f)])` | An action whose `run` returns the new state |
| `store.observe("hp", f)` for a rule | A reaction to an event |
| `store.observe("hp", f)` for sound or UI | Read `result.events` after the step |
| `store.replaceState(old)` for undo | Keep the old `world` and assign it back |
| `registerAgent({ getState, setState, actions })` | `registerAgent({ game, world: () => world, commit })` |

A small demo that only animates things keeps its frame callback and does not need `step`.

**Step 3, 24 December 2026.** The store, mutation primitives, rule system and `WorldSnapshot` are gone. `registerAgent` still took `getState` and `setState` for demos that change variables from a frame callback, because porting them meant rewriting each one. So there were two adapters, not one. They went later the same day, with [ADR-033](../technical-decisions.md#adr-033-one-way-for-agents-to-act). [Architecture](../architecture.md#agent-protocol-runtimeagent) says what demos without rules have instead. The physics snapshot ops went separately.

**Every PR must pass:** Node and embedded V8 tests, strict types over runtime and demos, the fault check, the GPU suite, the demo smoke run, and the #43 encounter with the same turns and outcomes.

**Order**

1. `runtime/sim` with `defineGame` and `step`, and the #43 encounter ported to it (#13).
2. Card battler and sokoban ported. Card battler has phases, two sides and card effects, so it tests the reaction design hardest. Change the interface here if it does not fit.
3. The store, mutation primitives and rule system removed.
4. Fixed ticks, recordings as actions, and Node and V8 parity (#14).
5. Invariants (#16) and the manifest (#47), both read from `defineGame`.

## What the first ports showed

[#13](https://github.com/jsvd/arcane/issues/13) built `step` and ported the encounter, card battler and sokoban. Old and new rules gave identical states on 240,000 random inputs. Card battler went from 344 lines to 227, sokoban from 250 to 232, and the encounter from 74 to 154, because its order and events are now declared.

Five details changed from the first draft and are included above: a broken rule throws instead of returning a failed result, `turnBased`, declared events, ordered systems, and freezing that is always on.

**The stop condition below was close.** A reaction cannot change a hit before it lands, so armor belongs in the function that applies damage. That works while a game owns its rules. It would not work for extensions written by someone else, which is why [modifiers](#modules) came later. Other open points: there is no `before`, renaming a reaction can change a result when no order is declared (#47 should report that), and `setup` took no options, which #14 added for sokoban's levels.

**[#14](https://github.com/jsvd/arcane/issues/14)** added fixed ticks, recordings and the parity check. It found that `Math.sin` and `Math.cos` differ between Node and embedded V8, so [rules have their own](../simulation.md#numbers). Agents and keys now share one recorder, because each step result lists the actions that ran.

**[#47](https://github.com/jsvd/arcane/issues/47)** reads a [manifest](../simulation.md#manifest) from `defineGame`. It reports two reactions that share a field without a declared order. Which fields a rule uses is not declared anywhere, so it is observed by playing recordings and never complete.

**[#61](https://github.com/jsvd/arcane/issues/61) and [#50](https://github.com/jsvd/arcane/issues/50)** put a [bound on recorders](../simulation.md#how-long-a-recorder-keeps) and added [`seek` and `fork`](../simulation.md#seek-and-fork). Because worlds are values, a branch is only another recorder. Rules can no longer start sounds, particles or saves, so nothing has to be muted while a run is played again.

## Modules

**[#122](https://github.com/jsvd/arcane/issues/122)** closes the two gaps. `step` keeps its meaning and gains one thing, `ctx.modify`, with which a rule offers a value to ordered, pure modifiers before it uses it. `combine` adds modules to a game and returns an ordinary game. A module writes only its own part of the state, and asks for everything else with an event.

Armor and poison joined the encounter without edits to who hits when. The shared combat rules got one parameter, which says how much of a hit lands, and the encounter got two events with a reaction each. A step takes 25.4 µs with both modules and 23.5 µs without. Two other shapes were built and rejected, one of them with today's reactions only. See [ADR-028](../technical-decisions.md#adr-028-modules-own-their-part-and-ask-for-the-rest) and [Modules](../simulation.md#modules).

Still open: how this feels with many modules. Two were tried, in a turn-based game, by the author of the design.

## If this is wrong

Stop after step 2 if porting card battler needs rules that edit state in place, needs reactions that change an event before it applies, or makes the rules clearly harder to read. Nothing has been removed by then. Reverting the two ports leaves v0.26 behavior.

After step 3, the store can return from `git revert` of one PR.

*That was true for some hours. On 24 December 2026 at `29f86e4`, reverting [#88](https://github.com/jsvd/arcane/pull/88) already gives 16 conflicts, because saved failures, traces, branches and agents build on `step`. The old store is still in v0.26.1.*

## Effect on the roadmap

| Proceed | Revise | Defer |
| --- | --- | --- |
| #13, #14, #16, #22, #24, #47, #48, #50, #52 | #61: bound the action log instead of store history. #23: one adapter. #18: prove a rule that returns state, not a mutation | Physics capture, until a game needs to fork during physics |

The host interface is [#81](https://github.com/jsvd/arcane/issues/81). It comes before #25, #26, #32 and #36, and can run beside M3, because rules made with `step` never call the host. Camera and tilemaps move to TypeScript first, then the interface with an adapter over today's operations, then a headless host for tests. *Done on 24 December 2026, see [Hosts](../architecture.md#hosts-runtimehost).*

## Objections

- **"This throws away the work in #11 and #57."** Partly. Their tests carry over: a rejected action must change nothing, and an agent action must look like a player's. The code they fixed goes.
- **"Returning new state is verbose."** It is, for deep updates. The demos already write rules this way. If ports show it hurts, add one small helper for nested updates instead of bringing back string paths.
- **"Reactions rest on one fixture."** True, and it is the weakest part. That is why card battler comes before the removal.
