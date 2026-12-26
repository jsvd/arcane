/**
 * What Kani proved about a ball against a polygon in the Rust physics, and what a Rust test said beside it, as tests of
 * the port. docs/audits/physics-guarantees.md says which of them still cover every case, and which only samples.
 */
import { createRng } from "../state/index.ts";
import type { Rng } from "../state/index.ts";
import { assert, describe, it } from "../testing/harness.ts";
import { createKind } from "./index.ts";
import type { Point, Shape } from "./index.ts";
import { hit, touch } from "./narrow.ts";
import type { Mover } from "./narrow.ts";
import { moverOf } from "./solve.ts";

/** What the solver passes for bodies at rest. */
const MARGIN = 5;
/** 100 wide and 20 high, around (0, 0). */
const BLOCK: readonly Point[] = [[-50, -10], [50, -10], [50, 10], [-50, 10]];
/** The range of the proofs. */
const LARGE = 1e18;

const at = (shape: Shape, x: number, y: number, angle = 0): Mover =>
  moverOf({ id: "", kind: createKind(shape), x, y, angle, vx: 0, vy: 0, spin: 0, still: 0, asleep: false });
const ball = (x: number, y: number, radius: number) => at({ type: "circle", radius }, x, y);
const polygon = (points: readonly Point[], x = 0, y = 0, angle = 0) => at({ type: "polygon", points }, x, y, angle);

/** A contact that the solver can use. `NaN` or infinity moves a body out of the world. */
const isFinite = () => {
  const { x, y, depth } = hit.spots[0];
  return hit.count === 1 && [hit.nx, hit.ny, x, y, depth].every(Number.isFinite);
};

type Draw = (rng: Rng, limit: number) => number;
const bits = new DataView(new ArrayBuffer(8));
/** Three ways to draw a number from -limit to limit. Each finds mistakes that the others miss. */
const DRAWS: Record<string, Draw> = {
  "spread evenly": (rng, limit) => (rng.float() * 2 - 1) * limit,
  // They meet edges, corners and exact distances often
  "whole numbers": (rng, limit) => rng.int(-Math.min(limit, 128), Math.min(limit, 128)),
  // Tiny numbers are as likely as large ones
  "any bits": (rng, limit) => {
    for (;;) {
      bits.setUint32(0, rng.int(0, 0xffffffff));
      bits.setUint32(4, rng.int(0, 0xffffffff));
      const value = bits.getFloat64(0);
      if (Math.abs(value) <= limit) return value;
    }
  },
};
const CASES = 20_000;

/** Try both orders of the pair with each way to draw. `next` returns the pair, and what to say about it. */
function holds(next: (draw: (limit: number) => number) => { circle: Mover; other: Mover; margin: number }, claim: (circle: Mover) => boolean): void {
  for (const [name, draw] of Object.entries(DRAWS)) {
    const rng = createRng(1);
    for (let i = 0; i < CASES; i++) {
      const { circle, other, margin } = next((limit) => draw(rng, limit));
      for (const [a, b] of [[circle, other], [other, circle]]) {
        if (touch(a, b, margin) && claim(circle)) continue;
        const { x, y, kind } = circle;
        throw new Error(`${name}, case ${i}: ${JSON.stringify({ x, y, kind, corners: [...other.world], hit })}`);
      }
    }
  }
}
/** Above 0, like every radius. */
const size = (value: number) => Math.abs(value) || 1;

describe("a ball against a polygon", () => {
  it("has a contact when it reaches a block, for every whole number up to 127", () => {
    // The whole range of the proof: a ball to the right of the block
    let cases = 0;
    const block = polygon(BLOCK);
    for (let radius = 1; radius <= 127; radius++) {
      for (let x = 50; x <= Math.min(50 + radius, 127); x++) {
        for (let y = -10; y <= 10; y++) {
          const circle = ball(x, y, radius);
          for (const [a, b] of [[circle, block], [block, circle]]) {
            assert.ok(touch(a, b, MARGIN) && isFinite(), `(${x}, ${y}) with radius ${radius} has no contact`);
          }
          cases++;
        }
      }
    }
    // Up to radius 77 there are radius + 1 places along x, and then 78. Each has 21 along y
    assert.equal(cases, (3003 + 77 + 50 * 78) * 21);
  });

  it("has a contact exactly when it is near enough, with a direction of length 1", () => {
    const block = polygon(BLOCK);
    for (let radius = 1; radius <= 12; radius++) {
      for (let x = -70; x <= 70; x++) {
        for (let y = -30; y <= 30; y++) {
          const [beside, above] = [Math.max(Math.abs(x) - 50, 0), Math.max(Math.abs(y) - 10, 0)];
          const distance = Math.sqrt(beside * beside + above * above);
          const circle = ball(x, y, radius);
          for (const [a, b] of [[circle, block], [block, circle]]) {
            const found = touch(a, b, MARGIN);
            const what = `(${x}, ${y}) with radius ${radius}`;
            assert.equal(found, distance <= radius + MARGIN, what);
            if (!found) continue;
            assert.ok(Math.abs(Math.sqrt(hit.nx * hit.nx + hit.ny * hit.ny) - 1) < 1e-12, what);
            assert.ok(Math.abs(hit.spots[0].depth) <= radius + 10, what);
          }
        }
      }
    }
  });

  it("gives real numbers for any triangle, also without area", () => {
    // Everything is near enough, so there is always an answer
    holds((draw) => {
      const corner = (): Point => [draw(LARGE), draw(LARGE)];
      return { circle: ball(draw(LARGE), draw(LARGE), size(draw(LARGE))), other: polygon([corner(), corner(), corner()]), margin: Infinity };
    }, isFinite);
  });

  it("gives real numbers for eight corners at any place and angle", () => {
    holds((draw) => {
      const points = Array.from({ length: 8 }, (): Point => [draw(LARGE), draw(LARGE)]);
      return { circle: ball(draw(LARGE), draw(LARGE), size(draw(LARGE))), other: polygon(points, draw(LARGE), draw(LARGE), draw(1e6)), margin: Infinity };
    }, isFinite);
  });

  it("meets an edge between its ends", () => {
    // All three sides of this triangle lie on one line
    let ends: readonly Point[] = [];
    const between = (v: number, a: number, b: number) => v >= Math.min(a, b) - 1e-3 && v <= Math.max(a, b) + 1e-3;
    holds((draw) => {
      ends = [[draw(1e3), draw(1e3)], [draw(1e3), draw(1e3)]];
      return { circle: ball(draw(1e3), draw(1e3), 1), other: polygon([ends[0], ends[1], ends[1]]), margin: Infinity };
    }, () => {
      const [[ax, ay], [bx, by]] = ends;
      const { x, y } = hit.spots[0];
      return between(x, ax, bx) && between(y, ay, by);
    });
  });
});
