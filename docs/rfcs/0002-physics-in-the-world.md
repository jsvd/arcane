# RFC 2: physics inside the world of a game

For [#148](https://github.com/jsvd/arcane/issues/148). It builds on [RFC 1](0001-one-step.md): a game is data plus rules, and `step` applies them. The code behind every number is in [scripts/physics](https://github.com/jsvd/arcane/blob/022b1be6/scripts/physics/study.mjs).

**Status: Option B is accepted and done, 26 December 2026**, in [ADR-040](../technical-decisions.md#adr-040-physics-is-part-of-the-state). [What was decided](#what-was-decided) has the maintainer's answers, and [Physics](../../templates/default/docs/physics.md) is the guide. The rest of this page is as it was written while the engine still had the physics in Rust. The commands `exact`, `wasm`, `state`, `window` and `browser` of `study.mjs` need [the last revision that has it](https://github.com/jsvd/arcane/tree/022b1be6/).

## Proposal

The bodies of a game live in its state, as plain data. `stepPhysics` takes them and returns them one tick later. It is TypeScript and runs in every host. The physics in Rust goes away when the last game has moved.

```ts
import { addBody, applyImpulse, createKind, createPhysics, stepPhysics } from "@arcane/runtime/physics";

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
| Record, replay, seek, fork, reload | Yes, with a new snapshot | Yes, [shown](#the-prototype) | As B, with plain numbers in and out |
| Node tests | No. Physics throws there | Yes | Yes |
| Browser builds | No | Yes, played in Chromium | Yes |
| What a replay or an agent sees | One text. A replay says that it differs, but not where | Every field, such as `state.physics.bodies[3].vy` | As B |
| The same bits | One host, so nothing to compare. The sine is that of the operating system | [Node, embedded V8 and Chromium](#the-same-bits) | [In 64 bits those of B](#c-measured). In 32 bits not those of the engine |
| New in the build | Nothing | Nothing | The `wasm32` toolchain, a binary in the package, glue |
| Code | About 170 lines for the snapshot. All ops have to take one | 1,000 lines. 3,300 of Rust go, and 950 of ops and wrappers | The 3,300 of Rust stay, and 150 come for the way in and out |

C was measured last, on 26 December, and has [a section of its own](#c-measured).

### Time

One scene for all: stacks of boxes that can turn, ropes, a seesaw, bouncing balls, a new ball for the oldest one every 20 ticks, kicks and a cut rope. Nearly all bodies are awake. Milliseconds for one tick:

| Bodies | Rust today, alone | A, in embedded V8 | B, in Node | B, in embedded V8 | B with a recorder |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 0.06 | 0.08 | 0.07 | 0.08 | 0.09 |
| 100 | 1.1 | 1.2 | 1.5 | 1.5 | 1.7 |
| 500 | 7.4 | 8.2 | 9.5 | 9.5 | 10.8 |

- A is one call that reads the snapshot, plays a tick and writes the next one as text, and one that reads the positions. A snapshot of 500 bodies takes 0.1 ms to write and 0.1 ms to read. Text is needed because a state only takes plain data.
- B is a whole `step` of the game. Checking and freezing the new bodies is part of it.
- Sleep helps most. A yard of 100 bodies takes 0.4 ms when 80 of them sleep, and one of 500 takes 2.4 ms when 400 do.
- Going back to a tick between two checkpoints means playing. A checkpoint every 60 ticks gave 35 ms for 100 bodies and 220 ms for 500. One every 10 ticks gave 6 and 47 ms.

Measured on 26 December with nothing else running, on two shared cores of a Xeon at 2.1 GHz with Node 24, Rust as a release build. Each part of a run counts with the fastest of five runs. Rust and embedded V8 are CPU time, and Node is `performance.now()`.

**These numbers replace two earlier sets.** The first came from a machine under a load of 11. The second used `process.threadCpuUsage()` in Node, which on Linux moves in steps of 4 ms, so its column for Node was not reliable. Its other columns were sound, and came from another computer of the same kind. With 500 bodies they had 5.4 ms for Rust and 10.2 for B in embedded V8. So with 500 bodies B takes between 1.3 times and almost twice as long as Rust, depending on the computer. Between the first and the second set B also got about a fifth faster, by working out the sides of two polygons once and not up to three times, and every bit of its results stayed the same.

On [the maintainer's computer](#on-the-maintainers-computer) only the playground was measured.

### Recordings

Ten seconds of the yard, as text:

| Bodies | Actions and hashes only | A world every 60 ticks | Every 10 | Every tick | One world | One snapshot of A |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 18 KB | 46 KB | 157 KB | 1.3 MB | 2.2 KB | 2.2 KB |
| 100 | 18 KB | 332 KB | 1.8 MB | 17 MB | 29 KB | 22 KB |
| 500 | 18 KB | 1.7 MB | 9.4 MB | 92 MB | 153 KB | 116 KB |

Without worlds a tick costs 30 bytes, whatever the number of bodies, because it plays again exactly. With a world in every tick, 500 bodies hold 184 KB of memory for each tick. The numbers of A have 32 bits.

The pushes are one list and not one object for each pair, because objects took 2.3 ms instead of 1.5 ms to freeze and hash for 500 bodies. Keeping all motion as one list as well took 0.6 ms, but then a tool sees `motion[912]` instead of `bodies[3].vy`.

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

### C, measured

The question was whether to try WebAssembly before Rust goes. The engine's own sources were compiled for `wasm32-unknown-unknown` and played the same yard. **It works, gives the same bits, and is slower than `solve.ts`.** Milliseconds for one tick of the solver alone, so without the rest of `step` that the table under [Time](#time) has:

| Bodies | Host | `solve.ts` | C, a world that stays inside | C, plain numbers in and out |
| ---: | --- | ---: | ---: | ---: |
| 10 | Node | 0.06 | 0.10 | 0.12 |
| | Embedded V8 | 0.07 | 0.11 | 0.13 |
| | Chromium | 0.06 | 0.10 | 0.12 |
| 100 | Node | 1.4 | 1.9 | 2.1 |
| | Embedded V8 | 1.4 | 2.1 | 2.2 |
| | Chromium | 1.2 | 1.8 | 2.0 |
| 500 | Node | 9.4 | 12.3 | 12.3 |
| | Embedded V8 | 9.3 | 12.3 | 13.5 |
| | Chromium | 8.0 | 11.0 | 12.4 |

The same sources as a native program took 0.08, 1.6 and 10.1 ms in 64 bits, and 0.06, 1.1 and 7.2 ms in the 32 bits of the engine.

- **C takes about one and a half times as long** with 100 bodies, up to twice with 10, and 1.3 to 1.5 times with 500. That is so in all three hosts.
- **`solve.ts` wins mostly by its method.** It works out the sides of two polygons once, and Rust up to three times. The older `solve.ts`, which works like Rust, took 1.8 and 11.1 ms in Node, which is close to C. So the same change in Rust might bring C level or ahead. That was not tried.
- **A state of plain data is no obstacle.** Nothing is kept inside. Writing the whole state in and reading it back costs about 1 ms of the 12 with 500 bodies, and 0.2 ms of the 2 with 100.
- **32 bits do not save it:** 1.7 to 1.9 ms for 100 bodies and 10.1 to 11.6 for 500 with a world that stays inside.
- **Other flags did not help.** With SIMD, one codegen unit and link-time optimization, plain numbers took 2.2 and 13.6 ms in Node. After `wasm-opt -O4` they took 2.3 and 13.8.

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

### C, measured

The question was whether to try WebAssembly before Rust goes. The engine's own sources were compiled for `wasm32-unknown-unknown` and played the same yard. **It works, gives the same bits, and is slower than `solve.ts`.** Milliseconds for one tick of the solver alone, so without the rest of `step` that the table under [Time](#time) has:

| Bodies | Host | `solve.ts` | C, a world that stays inside | C, plain numbers in and out |
| ---: | --- | ---: | ---: | ---: |
| 10 | Node | 0.05 | 0.08 | 0.09 |
| | Embedded V8 | 0.06 | 0.09 | 0.10 |
| | Chromium | 0.05 | 0.08 | 0.10 |
| 100 | Node | 1.1 | 1.7 | 1.7 |
| | Embedded V8 | 1.1 | 1.7 | 1.9 |
| | Chromium | 1.1 | 1.7 | 1.6 |
| 500 | Node | 8.9 | 8.6 | 10.7 |
| | Embedded V8 | 8.8 | 9.0 | 10.2 |
| | Chromium | 6.5 | 8.8 | 9.7 |

The same sources as a native program took 0.07, 1.2 and 7.7 ms in 64 bits, and 0.05, 0.8 and 5.4 ms in the 32 bits of the engine.

- **Up to 100 bodies C takes about one and a half times as long.** With 500 a world that stays inside is level with `solve.ts` in Node and embedded V8, and slower in Chromium.
- **`solve.ts` wins by its method.** It works out the sides of two polygons once, and Rust up to three times. The older `solve.ts`, which works like Rust, took 1.5 and 9.9 ms in Node: about as long as C. So the same change in Rust might bring C level or ahead. That was not tried.
- **A state of plain data is no obstacle.** Nothing is kept inside, and writing the whole state in and reading it back costs 1 to 2 ms of the 10 with 500 bodies. With 100 it is lost in the noise.
- **32 bits do not save it:** 1.4 to 1.6 ms for 100 bodies and 8.1 to 9.3 for 500 with a world that stays inside.
- **Other flags did not help.** With SIMD, one codegen unit and link-time optimization, plain numbers took 1.9 and 10.7 ms in Node. After `wasm-opt -O4` they took 1.7 and 10.7.

| Compared | Result |
| --- | --- |
| The module with the native program, both in 64 bits: the yard, five random mixes and slow lifts | 2.5 million numbers, no bit differs |
| Plain numbers in and out with `solve.ts`. Each goes on from its own result: the yard with 10, 100 and 500 bodies, with new balls, kicks and a cut rope | 1.8 million numbers, no bit differs |
| The module with the native program, both in the 32 bits of the engine | **Differs**, from tick 4 on in the worst scene. The sine comes from another library there |

#### Do it again

```sh
rustup target add wasm32-unknown-unknown
node scripts/physics/study.mjs wasm                  # bits, then times in Node, embedded V8 and Chromium
node scripts/physics/study.mjs wasm Node             # times in one host only
node scripts/physics/study.mjs wasm old/solve.ts     # and the solve() of another file
```

| Part | Here |
| --- | --- |
| Compiler | rustc 1.97.1 for the module and for the native program |
| Flags | Cargo's release profile and nothing else: `opt-level=3`, 16 codegen units, no link-time optimization. For this target Rust turns on bulk memory and a few other features by itself, but not SIMD, and a panic aborts |
| Module | 355 KB, or 114 KB with gzip. After `wasm-opt -O4` 276 and 106 KB. It has the solver twice, in 32 and in 64 bits |
| Hosts | Node 24.24.0, the V8 of deno_core 0.385.0, Chromium 159 without a window |
| Computer | Two shared cores of a Xeon at 2.1 GHz, Ubuntu 24.04, with nothing else running |
| Time | CPU time of the thread in the native program and in embedded V8, and `performance.now()` in Node and Chromium. The first 200 ticks do not count. Then 3,000, 300 and 100 ticks, in ten parts, each with the fastest of five runs. Every run is a process of its own |

Where `static.rust-lang.org` cannot be reached, as here, Ubuntu 24.04 has the same library in a package:

```sh
apt-get install rustc-1.97 libstd-rust-1.97-dev-wasm32 lld
export RUSTC=rustc-1.97 CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_LINKER=wasm-ld
# The two variants. wasm-opt comes from `npm install binaryen`
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C target-feature=+simd128,+bulk-memory -C codegen-units=1 -C embed-bitcode=yes -C lto=fat" node scripts/physics/study.mjs wasm Node
WASM_OPT=node_modules/.bin/wasm-opt node scripts/physics/study.mjs wasm Node
```

#### What this does not show

- **It depends on the computer.** An earlier series, on another one of the same kind, had `solve.ts` and a world that stays inside level with 500 bodies in embedded V8, at 8.8 and 9.0 ms. With 100 bodies C took one and a half times as long there too. Between series on one computer the same thing differs by about a tenth.
- **No ARM, no phone, no Mac, no Windows, no Firefox and no Safari.** WebAssembly may do better or worse there.
- **Not a solver made for WebAssembly.** It is the Rust of today, with its maps and lists that are made anew in each sub-step, and Rust's standard allocator. It does not use SIMD by hand, so the flag alone had little to work on.
- **The module leaves out contacts and forces.** The game needs both, so the real thing would take a little longer.
- **The first call.** Compiling the module is not in the times. In Chromium it could be compiled at once on the main thread, without waiting.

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

**Its weakest point is time.** With 100 awake bodies a tick takes 1.2 to 1.3 times as long as option A. With 500 it takes 9 to 10 ms, and a tick has 16.7 ms for everything. That is on the machines used here, where Rust needs 5 to 7 ms, so ADR-015 does not meet its target with much room either. Both spend their time in the same way, so a better method helps more than a faster language: looking for contacts once instead of three times after the bodies moved saved about a quarter in one trial. It changes the motion, so it is left for later.

**It does not close the way to C.** The bodies are still plain data, and [C gave the same bits from them](#c-measured). If a game needs more bodies later, a compiled solver can take the place of `solve.ts`, and old recordings would still play. [The door](#the-door-for-a-compiled-solver) says what has to stay as it is for that.

**The ways not taken.** A is the smallest change and the fastest today, but rules with physics could then be neither tested in Node nor played in a browser. It would be enough for games that only need a reload in a window. C also keeps one solver for all hosts, and with plain numbers in and out tools can read the state too. Its price is a second toolchain and a binary in the package, and it was to be paid for speed that [the measurement](#c-measured) did not find.

### The door for a compiled solver

`stepPhysics()` calls `solve(physics, dt, forces)`, and nothing else in the engine does. A compiled solver takes its place there and nowhere else. It has to keep this:

| What | Why | Checked by |
| --- | --- | --- |
| Plain data in and out, and nothing kept between ticks | Saves, `seek`, `fork` and reloads | [physics.test.ts](../../runtime/physics/physics.test.ts): a copy that is saved and loaded after every tick |
| The bits of `solve.ts`, so 64 bits and the `sin` and `cos` of `runtime/sim` | Old recordings. With other bits a game needs a new `revision` | [Frozen motion](../../scripts/physics/motion.test.ts) |
| One module for all hosts, the window too | Two solvers would drift apart, as the 32 bits did here | [check-parity.mjs](../../scripts/check-parity.mjs) |
| Contacts with `push`, and forces | Games use them | The tests in [runtime/physics](../../runtime/physics/physics.test.ts) |
| A body that did not move stays the same object | Freezing and hashing skip it | The same |

**Nothing may enter the state that only `solve.ts` could make:** no handle, no function, no cache that is not written down.

**When to open it:** a real game misses its tick, and a better method in TypeScript did not help. The compiled solver then has to be clearly faster in the slowest host, by the same measurement. Up to now it is not.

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

1. **The maintainer decides.** Done: [ADR-040](../technical-decisions.md#adr-040-physics-is-part-of-the-state) supersedes ADR-015.
2. **Move the solver** to `runtime/physics` beside the old functions, with rays, area queries and steady forces. The comparison with Rust runs in CI for as long as Rust has physics. The 150 Rust tests are read one by one: what they say about behavior is ported, what they say about internals is not.
3. **Port the physics playground** to `defineGame`, and play it. This is the place to stop, see below.
4. **Make it faster**, with the recorded motion as a guard, or with a new `revision` where a change of motion is wanted. `study.mjs` goes on to report 10, 100 and 500 bodies.
5. **Remove** the Rust physics, its ops, `host.physics`, the collision registry, and the refusals in `seek`, `fork` and reloads, in a pull request of its own. [Before the removal](../audits/physics-guarantees.md#before-the-removal) lists what has to be there first.

## The experiment on a branch

On 25 December 2026 the maintainer asked for a trial. On the first branch the prototype was the module `runtime/bodies`, next to the physics in Rust, so that both could be compared. Two games use it:

- **[The playground](../../demos/physics-playground/playground.ts)** does all that it did on Rust, with a strip to go back in time.
- **[Pinball](../../demos/pinball/pinball.ts)** is new: 240 lines of rules with flippers, bumpers, slings, targets and lanes. B or a button goes five seconds back.

Both run in Node, in `arcane` and in a browser, and their tests run without a window. What was missing in the prototype and came with them: rays and searches for bodies, forces such as wind, and pins with a motor.

A game never waits for the solver here. Median time of a whole tick in Node, on the shared machine of the study with a load of 10: 0.1 ms for pinball, and 2 ms for the playground with 102 bodies that are awake.

### On the maintainer's computer

On 26 December, revision `6cebd1ab`, a MacBook Pro with an M1 Max, macOS 15.3.2 and Node 24.6.0. It plays the playground with 115 bodies that never fall asleep, because they are kicked all the time:

| | A whole tick, 2,399 of them |
| --- | ---: |
| Median | 2.11 ms |
| 95% are below | 2.37 ms |
| The slowest | 4.09 ms |

**The usual tick stays far below the 4 ms.** The slowest one was just above. The cloud computer above needs 2.4 to 3.0 ms for the median of the same run.

- `node scripts/physics/study.mjs playground` does it again, and also counts the ticks above 4 ms. The Mac ran the same scene in a script from before this mode. It took CPU time from `process.threadCpuUsage()`, which did not show the steps there that it has on Linux.
- **It is Node, and not the window.** With 100 bodies embedded V8 is as fast as Node in the table under [Time](#time). In a window the playground shows no time, because there is no clock. A build for the browser shows it.
- **The room got a ceiling and thicker walls afterwards.** The maintainer found 34 bodies "awake" that nobody could see. They had flown over the walls while gravity was off, and fell for ever. The run above has no body outside, and never switches gravity.
- **Ropes and balls come to rest now.** The maintainer found that both demos seem to feel as good as before, but that a rope never stops swinging. The Rust physics does the same: neither has air, so a swing lasts for minutes, and the last link of a kicked rope turned for ever. The playground now slows what hangs and what rolls, with forces. A kicked rope sleeps after 12 seconds. That costs about 0.15 ms of a tick, so the cloud computer needs 2.4 to 2.6 ms for the median of the run above.
- The game also draws right there: all 37 demos, and the [checks of the renderer](../audits/physics-guarantees.md#on-a-mac).

### The whole move

`runtime/bodies` took the place of `runtime/physics`. The Rust physics went with its operations, its tests, the comparison, the proofs about it, the collision registry, entities with a body, and every refusal in `seek`, `fork`, reloads and browser builds. First came [everything that the audit asked for](../audits/physics-guarantees.md#before-the-removal). The solver did not change on the way: its motion has the same hashes.

**A game has to bring its own air.** The solver has none, so each game with ropes has to give it as forces, as `slowing()` in the [playground](../../demos/physics-playground/playground.ts) does. A loss of speed that belongs to a kind would be shorter.

## If this is wrong

**Stop after step 3** if

- the playground with 100 awake bodies needs more than 4 ms for a tick on the maintainer's computer,
- it feels worse to play, and tuning does not help, or
- its rules are harder to read than the frame code of today.

Nothing is removed by then, and reverting two pull requests leaves the engine as it is now. The next thing to try is a better method in `solve.ts`, such as looking for contacts once. C as it is would be slower still with 100 bodies.

**After step 5** the Rust physics can come back with one revert, until other code builds on the new one. For RFC 1 that took some hours. Recordings and saves of games with physics in their state would be lost.

## What was decided

By the maintainer on 26 December 2026:

| Question | Answer |
| --- | --- |
| Is it right to give up the target of 500 moving bodies until a game needs it? | **Yes.** It is no requirement any more, and stays as a benchmark |
| B as recommended, or first a trial of C? | **B.** C was tried first, see [C, measured](#c-measured). A compiled solver must stay possible, see [the door](#the-door-for-a-compiled-solver) |
| May the old physics go in the same release that brings the new one? | **Not in the same pull request.** Whether it is the same release is open. Before it goes, the [proofs are audited](../audits/physics-guarantees.md), and the playground needs at most 4 ms for a tick with 100 awake bodies on his computer |
