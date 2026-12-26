# RFC 2: physics inside the world of a game

For [#148](https://github.com/jsvd/arcane/issues/148). It builds on [RFC 1](0001-one-step.md): a game is data plus rules, and `step` applies them. The code behind every number is in [scripts/physics](https://github.com/jsvd/arcane/blob/f13ebe9d/scripts/physics/study.mjs).

**Status: Proposed, and tried on a branch.** The maintainer decides, and [these are the questions](#what-to-decide). The branches `feat/148-physics-in-the-world` and `feat/148-only-typescript` have [what came of it](#the-experiment-on-a-branch).

## Proposal

The bodies of a game live in its state, as plain data. `stepPhysics` takes them and returns them one tick later. It is TypeScript and runs in every host. The physics in Rust goes away when the last game has moved.

```ts
import { addBody, applyImpulse, createKind, createPhysics, stepPhysics } from "@arcane/runtime/physics"; // Proposed

const ball = createKind({ type: "circle", radius: 9 }, { bounce: 0.6 });
const bumper = createKind({ type: "circle", radius: 30 }, { type: "fixed", bounce: 1 });

const pinball = defineGame({
  id: "pinball", revision: 1, tickRate: 60,
  events: { bumped: { push: "number" } },
  setup() {
    let physics = createPhysics({ gravity: { x: 0, y: 400 } });
    physics = addBody(physics, { id: "bumper", kind: bumper, x: 400, y: 500 });
    physics = addBody(physics, { id: "ball", kind: ball, x: 410, y: 100 });
    return { physics, score: 0 };
  },
  actions: {
    nudge: { description: "Push the ball up", run: (s) => ({ ...s, physics: applyImpulse(s.physics, "ball", 0, -300) }) },
  },
  systems: [{
    id: "physics",
    run(s, ctx) {
      const { physics, contacts } = stepPhysics(s.physics, 1 / 60);
      for (const { a, push } of contacts) if (a === "bumper" && push > 50) ctx.emit("bumped", { push });
      return { ...s, physics };
    },
  }],
  reactions: [{ id: "score", on: "bumped", run: (s) => ({ ...s, score: s.score + 100 }) }],
});
```

Drawing reads `world.state.physics.bodies`. Nothing is created or destroyed beside the state, and there is no second clock.

- **Names.** The game names its bodies and joints. Today an ID can come to mean another body after a removal.
- **Kinds.** What a body is made of is one object that all its ticks share. The state holds it, so an old recording keeps its old balls when the code changes.
- **Pushes.** `physics.pushes` says how hard each pair pushed in the last tick, as one list of numbers. Piles need it to stay still, and a world without it would play on differently.
- **Sleep.** A body that sleeps stays the same object. Freezing, hashing and checkpoints then skip it.
- **No accumulator.** A tick of the game is a tick of the physics. The [ticker](../simulation.md#fixed-ticks) decides when it runs.

## Why

Rules may not call the physics in Rust, because it is outside the world. Recordings miss the bodies. `seek`, `fork` and reloads refuse while a physics world exists. In Node every physics function throws, and a browser build stops.

[ADR-015](../technical-decisions.md#adr-015-homebrew-rust-physics-engine-not-rapier) chose Rust for speed, with a target of 500 bodies at 60 ticks per second. It has no measurement.

## Options

| | A. Rust world, and its snapshot in every tick | B. Solver in TypeScript | C. The Rust solver as WebAssembly |
| --- | --- | --- | --- |
| Record, replay, seek, fork, reload | Yes, with a new snapshot | Yes, [shown](#the-prototype) | As A |
| Node tests | No. Physics throws there | Yes | Yes |
| Browser builds | No | Yes, played in Chromium | Yes |
| What a replay or an agent sees | One text. A replay says that it differs, but not where | Every field, such as `state.physics.bodies[3].vy` | As A |
| The same bits | One host, so nothing to compare. The sine is that of the operating system | [Node, embedded V8 and Chromium](#the-same-bits) | Not tried |
| New in the build | Nothing | Nothing | The `wasm32` toolchain, a binary in the package, glue |
| Code | About 170 lines for the snapshot. All ops have to take one | 1,000 lines. 3,300 of Rust go, and 950 of ops and wrappers | As A, plus glue |

**C was not measured.** Its standard library comes from `static.rust-lang.org`, which this machine may not reach, as for [ADR-030](../technical-decisions.md#adr-030-a-typescript-host-on-webgpu-for-browsers). A tiny WebAssembly module does run inside a test in Node and in embedded V8. C has to copy the snapshot in and out like A, so expect the time of A or more.

### Time

One scene for all: stacks of boxes that can turn, ropes, a seesaw, bouncing balls, a new ball for the oldest one every 20 ticks, kicks and a cut rope. Nearly all bodies are awake. Milliseconds of CPU time for one tick:

| Bodies | Rust today, alone | A, in embedded V8 | B, in Node | B, in embedded V8 | B with a recorder |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 0.05 | 0.07 | 0.06 | 0.07 | 0.09 |
| 100 | 1.0 | 1.0 | 1.3 | 1.3 | 1.5 |
| 500 | 5.4 | 6.3 | 8.6 | 10.2 | 9.6 |

- A is one call that reads the snapshot, plays a tick and writes the next one as text, and one that reads the positions. A snapshot of 500 bodies takes 0.13 ms to write and 0.16 ms to read. Text is needed because a state only takes plain data.
- B is a whole `step` of the game. Checking and freezing the new bodies is part of it.
- Sleep helps most. A yard of 100 bodies takes 1 ms when 80 of them sleep, and one of 500 takes 4 ms when 400 do.
- Going back to a tick between two checkpoints means playing. A checkpoint every 60 ticks gave 70 ms for 100 bodies and 430 ms for 500. One every 10 ticks gave 13 and 56 ms.

Measured again on 26 December with nothing else running, on a shared two-core machine (Xeon, 2.1 GHz) with Node 24, Rust as a release build. Each part of a run counts with the fastest of five runs, or of three for 500 bodies. The first numbers came from the same machine under a load of 11. They were 1.3 against 2.2 for 100 bodies, and 9.7 against 12.6 for 500, which made the difference for many bodies look smaller than it is. Since then B also got about a fifth faster, by working out the sides of two polygons once and not up to three times. Every bit of its results stayed the same. There is no measurement on a normal computer.

### Recordings

Ten seconds of the yard, as text:

| Bodies | Actions and hashes only | A world every 60 ticks | Every 10 | Every tick | One world | One snapshot of A |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 18 KB | 46 KB | 157 KB | 1.3 MB | 2.2 KB | 2.2 KB |
| 100 | 18 KB | 332 KB | 1.8 MB | 17 MB | 29 KB | 22 KB |
| 500 | 18 KB | 1.7 MB | 9.4 MB | 92 MB | 153 KB | 116 KB |

Without worlds a tick costs 30 bytes, whatever the number of bodies, because it plays again exactly. With a world in every tick, 500 bodies hold 184 KB of memory for each tick. The numbers of A have 32 bits.

The pushes are one list and not one object for each pair, because objects took 4.2 ms instead of 2.0 ms to freeze and hash for 500 bodies. Keeping all motion as one list as well took 1.1 ms, but then a tool sees `motion[912]` instead of `bodies[3].vy`.

### The same bits

The solver in TypeScript is a port, with every sum in the same order. That makes it checkable: a copy of the Rust sources in 64 bits has to give the same bits.

| Compared | Result |
| --- | --- |
| TypeScript in Node with Rust in 64 bits. The yard with 10, 100 and 500 bodies, and five random mixes of all shapes and joints | 2.3 million numbers, no bit differs |
| The yard in Node, embedded V8 and Chromium, 300 ticks with 19 actions | Every world is the same |
| Rust in a debug and in a release build, the engine's own and the one in 64 bits, up to 100 bodies | The same |
| The engine's own, thrown away and restored from its snapshot after every tick | The same as without |
| The engine's own with and without the fused operations of newer processors | The same, with glibc 2.39 |

The copy has four changes, which `rust/build.rs` makes and checks: 64 bits, `sin` and `cos` of `runtime/sim`, no ID is used twice, and a joint applies its impulse directly. The last one is a [defect](#found-on-the-way).

**Controls.** One flipped bit in the last tick is reported. With `Math.sin` in place of `sin`, the parity check names tick 74 and `state.physics.pushes[23]`.

**Option A has a risk here.** `f32::sin` comes from the operating system. In glibc, 1.3% of 8 million sines and cosines are not the nearest number. A library that rounds better, or in another way, gives other bits. Only Linux was tried.

**Not compared:** ARM, Windows, macOS, Firefox and Safari. JavaScript defines `+ - * /` and `Math.sqrt` to the last bit, and the solver uses nothing that is looser, so no difference is expected.

## The prototype

[yard.ts](../../scripts/physics/yard.ts) is a game with stacks, a rope, a seesaw and balls. It uses `defineGame`, `createRecorder`, `seek`, `fork` and `registerAgent` as they are. None of them had to change.

| Shown | How |
| --- | --- |
| Records and replays | 240 ticks with new balls, kicks and a cut rope play again from their text, with every hash the same |
| Seeks | Eight ticks, at checkpoints and between them, equal the first run |
| Forks | Two futures from tick 100. The parent does not change |
| Survives a reload | Through `registerAgent`: the next 110 ticks are those of a run without a reload. And in a real window whose rules were edited while it ran: same tick, same hash |
| Nothing is hidden | A copy that is saved and loaded after every tick goes on the same. With the pushes in a module variable, six tests fail |
| Says why | `explainChange` names the kick and then the physics for a crate's speed |
| Runs in a browser | A build plays in Chromium, and its world at tick 65 is the one of Node |

```sh
node --test scripts/physics/*.test.ts                # Node. `arcane test` runs the same files
node scripts/physics/study.mjs exact                 # against Rust, and debug against release
arcane dev scripts/physics/yard-visual.ts            # Left goes back in time, F forks there
```

**Not shown:** a game that is fun, tuned by hand, or larger than one screen. Rays, area queries, steady forces and changing layers of a living body are not ported. Bodies that move by themselves, such as a lift, run only in the comparison with Rust. Nobody but its author has used the API.

### Found on the way

- **The solver was the slow part, not the language.** It looks for the exact contacts of every pair 16 times in a tick.
- **Rust could lose a ball.** A circle whose center was exactly on the right edge of a polygon got the position `NaN`. The port keeps the ball, and Rust does since.
- **Rigid joints add up their impulses for as long as they exist,** and apply the difference of two sums. In 32 bits that gets coarser over time. How much it matters was not measured.
- **Friction anchors do nothing.** Contacts are made new in every sub-step, so the anchor is always where the contact is.
- **`getContacts()` also lists pairs that do not touch yet.** The prototype lists pairs that pushed, and how hard.

## Recommendation

**B, the solver in TypeScript.** It is the only measured way in which the same rules run in a window, a test and a browser, and it needs nothing new in the build. Tools see bodies as fields and not as one text.

**Its weakest point is time.** With 100 awake bodies a tick takes 1.3 times as long as option A. With 500 it takes 9 to 10 ms, and a tick has 16.7 ms for everything. That is on the machine used here, where Rust needs 5 ms, so ADR-015 does not meet its target with much room either. Both spend their time in the same way, so a better method helps more than a faster language: looking for contacts once instead of three times after the bodies moved saved about a quarter in one trial. It changes the motion, so it is left for later.

**It does not close the way to C.** The bodies would still be plain data, and Rust already gives the same bits. If a game needs more bodies later, a compiled solver can take the place of `solve.ts`, and old recordings would still play.

**The ways not taken.** A is the smallest change and the fastest today, but rules with physics could then be neither tested in Node nor played in a browser. It would be enough for games that only need a reload in a window. C keeps one solver for all hosts, for the price of a second toolchain and a state that no tool can read.

## What breaks

One demo, the physics playground, uses rigid bodies. Breakout, the platformer and the knight use only `aabbOverlap` and its relatives, which stay.

| Now | Then |
| --- | --- |
| `createPhysicsWorld({ gravityY })`, `destroyPhysicsWorld()` | `createPhysics({ gravity })` in `setup`. Nothing to destroy |
| `stepPhysics(dt)` in a frame | `stepPhysics(s.physics, 1 / tickRate)` in a system |
| `const id = createBody({ type: "dynamic", … })` | `addBody(physics, { id: "ball", kind, x, y })` |
| `getBodyState(id)` | `getBody(physics, "ball")`, or read `physics.bodies` |
| `setBodyVelocity`, `setBodyPosition`, `setBodyAngularVelocity` | `setBody(physics, "ball", { vx, vy })` |
| `createRevoluteJoint`, `createDistanceJoint` | `addPin`, `addJoint` |
| `getContacts()`, `onBodyCollision` and the collision registry | `contacts` of `stepPhysics`, and events of the game |
| `createEntity(…, { body })`, `drawBody(id)` | Draw from the world |

**Games play differently**, because the numbers have 64 bits instead of 32. In a yard with 100 bodies, some are 6 units apart after one second and 100 after five. Both runs are plausible. Values that were tuned by hand need another look.

## Order of work

1. **The maintainer decides.** The decision becomes ADR-034 and supersedes ADR-015.
2. **Move the solver** to `runtime/physics` beside the old functions, with rays, area queries and steady forces. The comparison with Rust runs in CI for as long as Rust has physics. The 150 Rust tests are read one by one: what they say about behavior is ported, what they say about internals is not.
3. **Port the physics playground** to `defineGame`, and play it. This is the place to stop, see below.
4. **Make it faster**, with the recorded motion as a guard, or with a new `revision` where a change of motion is wanted.
5. **Remove** the Rust physics, its ops, `host.physics`, the collision registry, and the refusals in `seek`, `fork` and reloads, in a pull request of its own.

## The experiment on a branch

On 25 December 2026 the maintainer asked for a trial. On the first branch the prototype is the module `runtime/bodies`, next to the physics in Rust, so that both can be compared. Two games use it:

- **[The playground](../../demos/physics-playground/playground.ts)** does all that it did on Rust, with a strip to go back in time.
- **[Pinball](../../demos/pinball/pinball.ts)** is new: 240 lines of rules with flippers, bumpers, slings, targets and lanes. B or a button goes five seconds back.

Both run in Node, in `arcane` and in a browser, and their tests run without a window. What was missing in the prototype and came with them: rays and searches for bodies, forces such as wind, and pins with a motor.

A game never waits for the solver here. Median time of a whole tick in Node, on the shared machine of the study with a load of 10: 0.1 ms for pinball, and 2 ms for the playground with 102 bodies that are awake. On a normal computer it has not been measured, which is what the playground shows at its top.

**The whole move** is on a second branch, `feat/148-only-typescript`, so that its size can be seen. The module took the place of `runtime/physics`, and the Rust physics is gone with its operations, its tests, the comparison and the proofs about it, the collision registry, entities with a body, and every refusal in `seek`, `fork`, reloads and browser builds. The solver was compared with Rust bit by bit one last time before. The Rust tests were read, and what they said about behavior and no test said yet is in [behavior.test.ts](../../runtime/physics/behavior.test.ts): momentum, slopes, crowds, sleep, ropes and a seesaw. All of it held without a change of the solver.

## If this is wrong

**Stop after step 3** if

- the playground with 100 awake bodies needs more than 4 ms for a tick on the maintainer's computer,
- it feels worse to play, and tuning does not help, or
- its rules are harder to read than the frame code of today.

Nothing is removed by then, and reverting two pull requests leaves the engine as it is now. The next thing to try would be C, on a machine that can get `wasm32`.

**After step 5** the Rust physics can come back with one revert, until other code builds on the new one. For RFC 1 that took some hours. Recordings and saves of games with physics in their state would be lost.

## What to decide

1. Is it right to give up the target of 500 moving bodies until a game needs it?
2. B as recommended, or first a trial of C where `wasm32` can be had?
3. May the old physics go in the same release that brings the new one, without a time with both?
