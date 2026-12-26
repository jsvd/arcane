# Model checking a collision test in Rust

**The Rust physics that this is about is gone.** The links go to the last revision that had it.

For [#19](https://github.com/jsvd/arcane/issues/19). 24 December 2026, with Kani 0.69.0.

**Physics moved to TypeScript** ([ADR-040](../technical-decisions.md#adr-040-physics-is-part-of-the-state)), which Kani cannot read. The claims below held for the Rust code, and [what survives](physics-guarantees.md) goes through them one by one.

**Recommendation: defer.** Kani works here, and would have found the bug of [#155](https://github.com/jsvd/arcane/pull/155). Random tests find the same mistakes in under a millisecond if they draw the right numbers. Keep the [optional workflow](https://github.com/jsvd/arcane/blob/022b1be6/.github/workflows/kani.yml) for this one file. Do not write more claims, and do not require it. The [reasons](#recommendation) are below.

## What was checked

A ball against a polygon in [narrowphase.rs](https://github.com/jsvd/arcane/blob/022b1be6/core/src/physics/narrowphase.rs): `circle_vs_polygon_manifold` for an overlap, `circle_vs_polygon_speculative` for a near contact, and `closest_point_on_segment` below them. Before `24071c9a`, a ball whose center was on an edge divided 0 by 0 and left the world.

[scripts/kani](https://github.com/jsvd/arcane/blob/022b1be6/scripts/kani/src/lib.rs) compiles the engine's own file, not a copy, and calls these functions. A normal build never sees it.

| Claim, for the current code | Numbers | Time |
| --- | --- | ---: |
| 0, 1 or 2 corners: no contact and no panic | Any bits, with `NaN` and infinity | 1 s each |
| Three corners in the world, also without area: no `NaN`, and a contact is finite | Every 32-bit float up to ±10¹⁸, radius above 0 | 276 s overlap, 134 s near |
| Eight corners, any position and angle: the same | The same. Uses the next claim, see below | 162 s |
| The closest point of an edge is finite | The same | 5 s |
| The closest point is between the ends, up to 0.0001 | Whole numbers from −128 to 127 | 25 s |
| A ball beside a block of 100 × 20 that overlaps it, or only just touches it, has a contact | The same, radius above 0 | 110 s |

The times are from one run on a GitHub runner, with four checks at once. The whole workflow takes 8 minutes, 20 s of them to install Kani.

**The last two claims end only for coarse numbers.** In steps of 1/16 up to ±2048 each took 9 to 10 minutes, the second only with an exact square root in place of Kani's. For every float up to ±1000 neither ended in 20 minutes, the second not even for balls on the middle line of the block. "The normal has length 1" did not end either, and took 16 minutes for whole numbers.

**Large numbers.** At 10²⁰ Kani finds infinity divided by infinity in 2 s, because squares overflow. So 10¹⁸ is close to the limit of the code.

## What the claims rest on

- **Rounding is exact.** Kani computes 32-bit floats bit by bit, to the nearest. Its `sin` and `cos` are approximate: a probe showed only that they stay between −1 and 1. "No `NaN`" needs no more than that.
- **Corners are given in the world.** `get_world_vertices` is replaced, so nothing is shown about its own arithmetic.
- **Loops have a fixed length:** 0 to 4 or 8 corners. Nothing is shown for other numbers.
- **For eight corners** the closest point is any point up to 3 × 10¹⁸, and the test for "inside" gives any answer. The claim about the edge shows that the first is enough.
- **Order and position.** The claims about three corners and the block have the ball first and the polygon at (0, 0) without rotation. That matters only for the direction of the normal and the anchors. Eight corners cover the rest.
- **Not covered:** other shapes, the solver of the contacts, and other processors.

**Two false alarms.** Each took time to understand:

- Kani loses the content of a `Vec` inside `Shape` and then reads any number. The same `Vec` alone, or in an enum with another layout, is fine. With the engine's own `Vec` the check ran out of 16 GB. This is why the corners are replaced. It was not reported to Kani.
- Its square root can give two results for one tiny number (seen at 10⁻⁴⁵). Kani then reported a lost contact at a distance of 3 × 10⁻²¹. The real code keeps it.

`cargo kani -p arcane-core --no-default-features` also works, V8 included, and builds in 47 s. The small crate builds in 1 s.

## Four mistakes, two methods

Each [mistake](https://github.com/jsvd/arcane/blob/022b1be6/scripts/kani/mistakes) is a patch. Kani has to break its claim, or [check.sh](https://github.com/jsvd/arcane/blob/022b1be6/scripts/kani/check.sh) fails. The [random tests](https://github.com/jsvd/arcane/blob/022b1be6/scripts/kani/src/narrowphase/random.rs) check the same claims with three ways to draw a number. Counts are the median of nine seeds, or of three for the even spread, in a release build on a shared machine with two cores. In the first row Kani and any bits use a triangle, the others the block.

| Mistake | Kani | Even spread | Whole numbers | Any bits |
| --- | --- | --- | --- | --- |
| The code before #155 | 119 s | 415 million cases, 73 s | 187 cases, 0.03 ms | 14 cases, 0.01 ms |
| `<=` for `<`: a ball that only touches has no contact | 51 s | 64 million cases, 2 s. One seed: not in 2 billion | 861 cases, 0.02 ms | Not in 100 million |
| The closest point can lie past the end of the edge | 2 s | 2 cases | 3 cases | 7 cases |
| The guard for short edges compares corners, not lengths | 2 s | Not in 20 million | Not in 20 million | 179 cases, 0.02 ms |

- **An even spread, the usual choice, is the weak one.** It almost never meets an edge exactly. Whole numbers and any bits together find all four.
- **What random tests cannot give** is the word "every". They would miss a mistake at a value that no way of drawing favors. None was found here.
- **The last mistake needs corners 10⁻²³ apart.** No game has them. Many of Kani's examples are like that.

Two of Kani's counterexamples are now an ordinary test, `a_ball_that_reaches_a_polygon_has_a_contact_with_real_numbers` in [physics_tests.rs](https://github.com/jsvd/arcane/blob/022b1be6/core/tests/physics_tests.rs), together with 103,000 balls on whole numbers. It fails for the first three mistakes, and needs no Kani.

## Recommendation

**Defer.** That no ball and no triangle up to 10¹⁸ give `NaN` is a real result, and cheap to run. But it took a workaround for a `Vec`, and claims about accuracy end only for coarse numbers. For a function like this, a loop over whole numbers gives most of the value in half a second.

**Do instead:** test geometry on whole numbers and on random bits, not only on an even spread.

**Reconsider when one of these is true:**

- A bug in Rust gets past such tests.
- The engine gets Rust code where a rare number does harm: `unsafe`, offsets into a buffer, a parser of files. There Kani needs no floats, which are what makes it slow.
- [RFC 2](../rfcs/0002-physics-in-the-world.md) is decided for physics in Rust. If physics moves to TypeScript, Kani cannot check it and this folder should go.

**Cost of keeping it:** 8 minutes on a runner when `narrowphase.rs` or `types.rs` changes, and four patches that have to be adapted when their lines change. If that gets in the way, delete `scripts/kani` and the workflow. The ordinary test stays.
