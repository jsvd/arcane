# What survives when physics leaves Rust

For [#148](https://github.com/jsvd/arcane/issues/148) and [ADR-040](../technical-decisions.md#adr-040-physics-is-part-of-the-state). 26 December 2026. It audits the proofs as they are on `2619f596`, against the solver in `runtime/bodies`.

**No proof survives.** Kani reads Rust, and nothing reads TypeScript in this way here. Of the nine claims that it proved, one is now checked for every number of the same range, five are tested on samples, and three no longer hold as they were written. [Below](#before-the-removal) is what has to be there before the Rust physics may go.

The proof of the [bank transfer](verified-transfer.md) is the only other one in the repository. It does not touch physics, and stays as it is.

## The proofs still hold today

[Model checking a collision test in Rust](rust-model-checking.md) describes them. Their [last run](https://github.com/jsvd/arcane/actions/runs/51685441221) was on `88b18d32`: 9 of 9 claims hold, each `cover` was reached, and each of the four planted mistakes broke its claim. `narrowphase.rs`, `types.rs` and `scripts/kani` have not changed since.

**Not repeated for this audit.** Kani needs a compiler from `static.rust-lang.org`, which this machine may not reach.

**What they never covered:** other pairs of shapes, the solver, joints, sleep, and anything in 64 bits. So they say nothing about the solver in TypeScript, also while both exist.

## Claim by claim

| Proved for Rust, in 32 bits | For which numbers | In TypeScript, in 64 bits |
| --- | --- | --- |
| `block_holds_a_ball_that_reaches_it` | Whole numbers from −128 to 127 | **Checked for all of them.** 146,580 balls, in both orders of the pair |
| `edge_point_is_on_the_edge` | The same | **Tested** on samples, up to ±1,000 |
| `edge_point_is_finite` | Every number up to ±10¹⁸ | **Tested** on samples of the same range, and [argued](#why-no-nan) |
| `triangle_overlap_is_finite`, `triangle_near_is_finite` | The same | **Tested** and argued. One function does both now |
| `octagon_contact_is_finite` | The same, any position and angle | **Tested** and argued. It rested on two replaced functions, and the test on none |
| `no_corners_no_contact`, `one_corner_no_contact`, `two_corners_no_contact` | Any bits, `NaN` too | **Changed**, see [fewer than three corners](#fewer-than-three-corners) |

The tests are in [narrow.test.ts](../../runtime/bodies/narrow.test.ts). Each sample is 20,000 cases for each of three ways to draw a number: spread evenly, whole numbers, and any bits. [Kani's study](rust-model-checking.md#four-mistakes-two-methods) found that each way misses mistakes which another finds.

**The four mistakes of Kani are planted in the port too**, and a named test notices each one:

```
$ node scripts/check-faults.mjs ball-on-an-edge-divides touching-ball-is-dropped edge-without-end short-edge-divides
4 of 4 faults caught for the expected reason
```

**You may no longer say "every"** about a contact between a ball and any polygon. You may say it about the block of 100 × 20 and whole numbers.

### Why no `NaN`

This is an argument by hand about `circleOnPolygon`, and no tool has checked it.

- `NaN` comes from 0 / 0 or from infinity.
- **No infinity.** With inputs up to 10¹⁸, no number on the way is above 10⁵⁰. 64 bits reach 10³⁰⁸. In 32 bits this was the hard part, because they end at 10³⁸.
- **No division by zero.** An edge is divided by its squared length only from 10⁻¹² on, and a direction by its length only above 10⁻⁸. The ray that asks "inside?" divides by the height of an edge only if its ends are on different sides of the ball.

A probe with corners of the triangle at the limit agrees. It gave real numbers up to 10¹⁵³. At 10¹⁵⁴ squares overflow, and contacts are lost. Rust got there between 10¹⁸ and 10²⁰.

### Fewer than three corners

Rust made no contact for them. The port has no such check in its geometry. `createKind()` refuses fewer than three points, and a test says so.

**The difference:** a kind is plain data. One that is written by hand, or comes from a save that somebody edited, is not checked again. With two corners it acts as a line, and a ball came to rest on it. With one it acts as a point. Neither gave `NaN`. The comparison with Rust did not show this, because none of its scenes has such a body.

## Wide tests in Rust

These are not proofs, but they cover many cases and [engine guarantees](engine-guarantees.md) rests on them.

| In Rust | Now |
| --- | --- |
| 103,212 balls on whole numbers have a contact if they reach the block | [narrow.test.ts](../../runtime/bodies/narrow.test.ts): the same balls. It is stricter: a contact exactly when the ball is near enough |
| 1,920 flights of three shapes at walls 2 units wide | [fast.test.ts](../../runtime/bodies/fast.test.ts): the same flights, and none gets through |
| 480 bounces keep the speed that the material says, within 1% | The same bounces, within 0.01%, and each has a contact |
| The same scene twice gives the same bits for 1,000 ticks | Stronger. A tick is a function of plain data, and [traces.ts](../../scripts/parity/traces.ts) compares hosts |
| `study.mjs exact`: the port has the bits of Rust in 64 bits, over 2.5 million numbers | **Ends with the Rust physics**, and nothing takes its place yet |

The last row is the strongest evidence there is that the port behaves like the old solver. It is also what lets someone make the port faster without changing a game.

## Behavior that no TypeScript test names

From the names of all 161 tests in [physics_tests.rs](../../core/tests/physics_tests.rs), compared with the tests here and with `behavior.test.ts` on `feat/148-only-typescript`. Only the code of the tests in this table was read. **All of these held** when a script tried them on the port. It is not kept, so they are examples of one day and no tests:

| What | Tried with |
| --- | --- |
| A stack falls asleep under weak and strong gravity | 5 to 980 units per second², three boxes |
| A body in the air never falls asleep | Gravity from 1 to 400, dropped and thrown up |
| A fixed body with a speed takes along what lies on it, like a belt | 19.95 of 20 units in 4 seconds |
| A box that sleeps on a beam goes down with it when the beam turns | 0.05, 0.3 and 10 radians per second |
| Moments of inertia | A circle and a square, worked out by hand |
| Where a contact is | A box on the ground, on a box and on a polygon |

Tests of ops, recycled IDs, the grid that finds pairs, and frames of uneven length went with what they tested. Bodies have names, and a tick has one length.

## Before the removal

1. **Time.** The playground takes at most 4 ms for a tick with 100 awake bodies on the maintainer's computer. If not, [RFC 2](../rfcs/0002-physics-in-the-world.md#if-this-is-wrong) says what then. **Measured on 26 December:** a median of 2.11 ms and 95% below 2.37 ms, with 115 awake bodies. [The slowest of 2,399 ticks](../rfcs/0002-physics-in-the-world.md#on-the-maintainers-computer) took 4.09 ms, so this holds for the usual tick and not for each one.
2. **The tests of this audit move with the solver**: `narrow.test.ts`, `fast.test.ts` and the four faults. They pass in Node and in embedded V8.
3. **The motion is frozen.** While Rust is still there and `study.mjs exact` passes, a test gets the hashes of its scenes. Later changes of the solver are then compared with those.
4. **The behavior in the table above has tests.**
5. **A pull request of its own** removes the Rust physics. With it go `scripts/kani`, its workflow, and its row in [What a check shows](../verification.md). It names the last revision with Rust, so that the proofs and the [study](../../scripts/physics/study.mjs) can still be run from there.

**`feat/148-only-typescript` is not that pull request yet.** It brings the new physics and removes the old one at once. It deletes the proofs without these tests: the 103,212 balls are gone, and of the 1,920 flights two are left. Its copy of engine guarantees still speaks of the Rust test.

## If a compiled solver comes back

The claims in `narrow.test.ts` are about answers, so they can ask any solver behind the same function. If its source is Rust, `scripts/kani` can come back with it from the last revision that had it. It would have to be changed to 64 bits first, which take Kani longer. That was not tried.

## Report

```
Revision:    8a33d94c with the changes of this audit, Node 24.24.0, Linux x64
Checks:      verify.mjs types versions guides node declarations promises faults v8: passed. 3,850 tests in Node, 3,703 in embedded V8
             study.mjs exact: 2,510,400 numbers, no bit differs
Control:     four planted mistakes, each caught by the test that names it
Assumptions: Kani's result of 24 December, read from its log. Nothing that it checked has changed since
Skipped:     Kani, because its compiler cannot be had here. rust, headless, build, parity, projects
```

`verify.mjs gpu windows` passed later the same day at `6cebd1ab`, on Linux with Mesa's software Vulkan.

### On a Mac

The maintainer ran the same two checks at `6cebd1ab` on an M1 Max with macOS 15.3.2, step by step, so that a failure did not hide the rest.

| | Result |
| --- | --- |
| `gpu` | 136 tests passed, on Metal |
| `smoke-demos`, `check-session`, `check-two-storey --window`, `check-browser --demos` | Passed. That is all 37 demos in a window |
| `check-agent-window`, `check-camera-window`, `check-stacked-floors`, `check-character`, `check-colors`, `check-reload`, `check-branches`, `check-browser --native` | **Failed, because the display has a scale of 2.** They read pixels at a scale of 1, as [CONTRIBUTING](../../CONTRIBUTING.md) says |

**Why the scale, and not Metal:** with `WINIT_X11_SCALE_FACTOR=2` all eight fail on Linux too. Six say exactly the same there. The other two, `check-agent-window` and `check-reload`, read the number of a tick from the picture. With each square twice as wide, tick 17 reads as 771 and tick 26 as 972, which is what the Mac reported.

**Not shown:** each of the eight stops at its first wrong pixel, so what it checks after that did not run on this Mac. The macOS runner of GitHub, with a scale of 1, passed all of `windows` for 0.27.0 at `a6e0827f`. Since then nothing changed in `core/src`, `runtime/rendering` and `runtime/host`.
