import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/index.ts";
import type { Rng } from "../state/index.ts";
import { checkLine, pixelsToSpace, spaceToPixels, traceSegment, TRACE_LIMIT } from "./index.ts";
import type { Area, Point3, Volume } from "./index.ts";

// The reference knows only one question: is this point in this volume? It asks it at every place where the
// line crosses a face, and once between each two of them, with whole numbers of any size. It clips nothing
// and has no rule about which end of a stretch counts, so it cannot share a mistake with traceSegment.
type Hit = { id: string; t: number; at: Point3; exit: Point3; normal: Point3 | null };
type Triple = readonly [bigint, bigint, bigint];

const triple = ({ x, y, z }: Point3): Triple => [BigInt(x), BigInt(y), BigInt(z)];
const point = ([x, y, z]: readonly number[]): Point3 => ({ x, y, z });

/** The double nearest to n / d. The reduced parts are small enough for one exact division. */
function ratio(n: bigint, d: bigint): number {
  let [a, b] = [n < 0n ? -n : n, d];
  while (b) [a, b] = [b, a % b];
  const [top, bottom] = [Number(n / a), Number(d / a)];
  if (!Number.isSafeInteger(top) || !Number.isSafeInteger(bottom)) throw new Error("the reference would round twice");
  return top / bottom;
}

function reference(volumes: readonly Volume[], from: Point3, to: Point3): Hit[] {
  const [a, b] = [triple(from), triple(to)];
  const move = a.map((start, axis) => b[axis] - start);
  // The line is cut into `parts` equal steps, so that every face lies on an even step.
  const parts = move.reduce((product, d) => d ? product * (d < 0n ? -d : d) : product, 2n);
  const place = (k: bigint) => a.map((start, axis) => start * parts + move[axis] * k);

  return volumes.flatMap(({ id, area, bottom, top, holes = [] }) => {
    const inArea = ([x, y]: readonly bigint[], { x0, y0, x1, y1 }: Area) =>
      x >= BigInt(x0) * parts && x < BigInt(x1) * parts && y >= BigInt(y0) * parts && y < BigInt(y1) * parts;
    const holds = (p: readonly bigint[]) => p[2] >= BigInt(bottom) * parts && p[2] < BigInt(top) * parts &&
      inArea(p, area) && !holes.some((hole) => inArea(p, hole));

    const faces = [
      [area, ...holes].flatMap(({ x0, x1 }) => [x0, x1]), [area, ...holes].flatMap(({ y0, y1 }) => [y0, y1]), [bottom, top],
    ];
    const crossings = faces.flatMap((list, axis) =>
      move[axis] ? list.map((face) => (BigInt(face) - a[axis]) * parts / move[axis]) : []);
    const steps = [...new Set([0n, ...crossings, parts])].filter((k) => k >= 0n && k <= parts)
      .sort((k, l) => k < l ? -1 : 1)
      .flatMap((k, i, all) => i + 1 < all.length ? [k, (k + all[i + 1]) / 2n] : [k]);
    const inside = steps.map((k) => holds(place(k)));

    /** The one axis that decides, after trying every mix of the coordinates before and after going in. */
    const normal = (k: bigint, closed: boolean): Point3 | null => {
      if (k === 0n && closed) return null;
      const [before, after] = [place(k - 1n), place(closed ? k : k + 1n)];
      const mixes = Array.from({ length: 8 }, (_, mix) => [0, 1, 2].map((axis) => mix >> axis & 1));
      const decides = [0, 1, 2].filter((axis) => mixes.every((mix) =>
        holds(mix.map((swap, i) => swap ? after[i] : before[i])) === (mix[axis] === 1)));
      return decides.length === 1 ? point([0, 1, 2].map((axis) => axis !== decides[0] ? 0 : move[axis] > 0n ? -1 : 1)) : null;
    };
    const at = (k: bigint) => point(place(k).map((value) => ratio(value, parts)));

    const hits: (Hit & { k: bigint })[] = [];
    for (let i = 0; i < steps.length; i++) {
      if (!inside[i] || inside[i - 1]) continue;
      let last = i;
      while (inside[last + 1]) last++;
      // Faces are at even positions of the list. A stretch that starts between two begins right after the first.
      const start = steps[i - i % 2];
      hits.push({ k: start, id, t: ratio(start, parts), at: at(start), exit: at(steps[last + last % 2]), normal: normal(start, i % 2 === 0) });
    }
    return hits;
  })
    .sort((g, h) => g.k < h.k ? -1 : g.k > h.k ? 1 : g.id < h.id ? -1 : 1)
    .map(({ k: _, ...hit }) => hit);
}

const NAMES = ["a", "b", "c", "d", "e", "B", "a.1", "a.10", "a.2"];
const SIZE = 6;

function smallWorld(rng: Rng): Volume[] {
  const span = (longest = SIZE): [number, number] => {
    const start = rng.int(0, SIZE - 1);
    return [start, rng.int(start + 1, Math.min(SIZE, start + longest))];
  };
  const area = (longest?: number): Area => {
    const [[x0, x1], [y0, y1]] = [span(longest), span(longest)];
    return { x0, y0, x1, y1 };
  };
  const whole: Area = { x0: 0, y0: 0, x1: SIZE, y1: SIZE };
  const ids = rng.shuffle(NAMES);
  return Array.from({ length: rng.int(1, 7) }, (_, i): Volume => {
    const [bottom, top] = span();
    // Either any box with any holes, or a whole floor with small ones.
    const floor = rng.int(0, 1) === 1;
    const holes = Array.from({ length: rng.int(0, 4) }, () => area(floor ? 2 : SIZE));
    const passes = rng.pick([[], ["sight"], ["projectile"], ["sight", "projectile"]]);
    return { id: ids[i], area: floor ? whole : area(), bottom, top, holes, passes };
  });
}

const found = (volumes: readonly Volume[], from: Point3, to: Point3): Hit[] =>
  traceSegment(volumes, from, to).map(({ volume, ...hit }) => ({ id: volume.id, ...hit }));

describe("traced segments against single points", () => {
  it("agree in 500 random worlds, aimed through random cameras", () => {
    const rng = createRng(31);
    // Every special case must occur often, or agreeing on it would say nothing.
    const seen: Record<string, number> = {};
    const count = (kind: string, value: boolean) => { seen[kind] = (seen[kind] ?? 0) + Number(value); };

    for (let world = 0; world < 500; world++) {
      const volumes = smallWorld(rng);
      const view = { tileW: 128, tileH: 64, tileZ: rng.pick([64, 32, 16]) };
      const camera = { x: rng.int(-500, 500), y: rng.int(-500, 500), zoom: rng.pick([0.5, 1, 2, 4]) };
      for (let i = 0; i < 12; i++) {
        const spot = () => point([0, 0, 0].map(() => rng.int(-1, SIZE + 1)));
        const from = spot();
        const target = rng.pick([spot(), spot(), spot(), { ...from, z: rng.int(-1, SIZE + 1) }, { ...spot(), z: from.z }, from]);
        // Aim with the mouse: from the target to the screen, and back at its height.
        const drawn = spaceToPixels(target.x, target.y, target.z, view);
        const screen = { x: (drawn.x - camera.x) * camera.zoom, y: (drawn.y - camera.y) * camera.zoom };
        const mouse = { x: camera.x + screen.x / camera.zoom, y: camera.y + screen.y / camera.zoom };
        const to = { ...pixelsToSpace(mouse.x, mouse.y, target.z, view), z: target.z };
        assert.deepEqual(to, target);

        const query = `${JSON.stringify([from, to])}, world ${world}: ${JSON.stringify(volumes)}`;
        const expected = reference(volumes, from, to);
        assert.deepEqual(found(volumes, from, to), expected, query);

        for (const kind of ["sight", "projectile"]) {
          const stop = expected.find(({ id }) => !volumes.find((v) => v.id === id)!.passes!.includes(kind));
          const line = checkLine(volumes, from, to, kind);
          assert.deepEqual(line.blocker && [line.blocker.id, line.blocker.at], stop ? [stop.id, stop.at] : null, `${kind} ${query}`);
          assert.equal(line.passed.length, stop ? expected.indexOf(stop) : expected.length, `${kind} ${query}`);
          count("clear", !stop);
          count("blocked", !!stop);
          count("blocked after passing", !!stop && stop !== expected[0]);
        }
        const same = (p: Point3, q: Point3) => p.x === q.x && p.y === q.y && p.z === q.z;
        count("a point", same(from, to));
        count("touch at one point", expected.some(({ at, exit }) => same(at, exit) && !same(from, to)));
        count("start inside", expected.some(({ t, normal }) => t === 0 && !normal));
        count("edge or corner", expected.some(({ t, normal }) => t > 0 && !normal));
        count("equal distance", expected.some(({ t }, n) => n > 0 && t === expected[n - 1].t));
        count("twice through one volume", new Set(expected.map(({ id }) => id)).size < expected.length);
        count("between whole units", expected.some(({ at }) => !Number.isInteger(at.x + at.y / 8 + at.z / 64)));
      }
    }
    assert.deepEqual(Object.entries(seen).filter(([, times]) => times < 100), []);
  });

  it("agree at the largest coordinates, where the faces are crossed almost together", () => {
    const rng = createRng(32);
    const far = () => rng.pick([-1, 1]) * (TRACE_LIMIT - rng.int(0, 3));
    let close = 0;
    for (let world = 0; world < 500; world++) {
      const from = point([far(), far(), far()]);
      const to = point([far(), far(), far()]);
      // Boxes with a corner within a unit or two of the line.
      const near = (a: number, b: number, t: number) => Math.round(a + (b - a) * t) + rng.int(-1, 1);
      const t = rng.pick([rng.float(), rng.int(1, 3) / 4, 1 - rng.int(1, 9) / TRACE_LIMIT]);
      const volumes = NAMES.slice(0, 6).map((id): Volume => {
        const [x, y, z] = [near(from.x, to.x, t), near(from.y, to.y, t), near(from.z, to.z, t)];
        const box = (reach: number): Area => ({
          x0: x - rng.pick([0, reach]), x1: x + rng.pick([1, reach]), y0: y - rng.pick([0, reach]), y1: y + rng.pick([1, reach]),
        });
        const wide = 4 * TRACE_LIMIT;
        return { id, area: box(wide), bottom: z - rng.pick([0, wide]), top: z + rng.pick([1, wide]), holes: [box(2), box(wide)] };
      });
      const expected = reference(volumes, from, to);
      assert.deepEqual(found(volumes, from, to), expected, `${JSON.stringify([from, to])}, world ${world}: ${JSON.stringify(volumes)}`);
      close += Number(expected.some(({ t }, i) => i > 0 && t !== expected[i - 1].t && t - expected[i - 1].t < 1e-6));
    }
    assert.ok(close >= 100, `${close} worlds with two almost equal distances`);
  });
});
