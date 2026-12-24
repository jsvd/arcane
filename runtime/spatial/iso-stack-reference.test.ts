import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/index.ts";
import { cutaway, drawOrder, pickSpots, spaceToPixels, tileParts, TILE_UNITS as T } from "./index.ts";
import type { Area, IsoView, Volume } from "./index.ts";

// The reference looks along the line behind a pixel in small steps and asks at each point which volume holds it.
// It compares no boxes and knows nothing about sorting, tiles or sides.
const SIZE = 3;
const MIDDLE = SIZE * T;

const inArea = (area: Area, x: number, y: number) => x >= area.x0 && x < area.x1 && y >= area.y0 && y < area.y1;
const holds = (v: Volume, x: number, y: number, z: number) =>
  z >= v.bottom && z < v.top && inArea(v.area, x, y) && !v.holes?.some((hole) => inArea(hole, x, y));

/** Everything on the line behind a pixel, nearest first. The pixel is given by a point of the line. */
function seenFrom(volumes: readonly Volume[], x: number, y: number, z: number, { tileH, tileZ }: IsoView): Volume[] {
  const found = new Set<Volume>();
  // No side of a volume is at such a fraction, so a point is never on an edge.
  for (let s = MIDDLE + 0.37; s > -MIDDLE; s--) {
    if (z + s * tileH / tileZ < 0) break;
    for (const volume of volumes) {
      if (holds(volume, x + s, y + s, z + s * tileH / tileZ)) found.add(volume);
    }
  }
  return [...found];
}

describe("drawing and picking against lines of sight", () => {
  it("agree in 80 random worlds", () => {
    const rng = createRng(32);
    const span = (step: number): [number, number] => {
      const from = rng.int(0, MIDDLE / step - 1);
      return [from * step, rng.int(from + 1, MIDDLE / step) * step];
    };
    const area = (step: number): Area => {
      const [x0, x1] = span(step);
      const [y0, y1] = span(step);
      return { x0, y0, x1, y1 };
    };
    const touches = (a: Volume, b: Volume) => Math.max(a.bottom, b.bottom) < Math.min(a.top, b.top) &&
      Math.max(a.area.x0, b.area.x0) < Math.min(a.area.x1, b.area.x1) && Math.max(a.area.y0, b.area.y0) < Math.min(a.area.y1, b.area.y1);
    const seen = { covered: 0, cut: 0, notHiding: 0, picked: 0 };

    for (let world = 0; world < 80; world++) {
      const view = { tileW: 64, tileH: 32, tileZ: rng.pick([32, 64, 20]) };
      const volumes: Volume[] = [];
      for (let i = 0; i < 14; i++) {
        const step = rng.pick([16, 32, 64]);
        const [bottom, top] = span(16);
        const holes = Array.from({ length: rng.int(0, 2) }, () => area(step));
        const next = { id: `v${i}`, area: area(step), bottom, top: rng.pick([bottom + 16, top]), holes };
        if (!volumes.some((other) => touches(next, other))) volumes.push(next);
      }
      const at = `world ${world}: ${JSON.stringify([view, volumes])}`;
      const hero = volumes[0];
      const parts = volumes.flatMap(tileParts);
      const order = new Map(drawOrder(parts, view).map((place, i) => [parts[i], place]));
      const heroParts = parts.filter(({ id }) => id === hero.id);
      const { solids, cut } = cutaway(volumes.slice(1), heroParts, view);
      const cutKeys = new Set(cut.map((part) => JSON.stringify(part)));

      for (let i = 0; i < 40; i++) {
        const [x, y, z] = [rng.int(0, MIDDLE - 1) + 0.25, rng.int(0, MIDDLE - 1) + 0.25, rng.int(0, MIDDLE - 1)];
        const line = seenFrom(parts, x, y, z, view);
        line.forEach((near, n) => line.slice(n + 1).forEach((far) => {
          seen.covered++;
          assert.ok(order.get(near)! > order.get(far)!, `${near.id} is drawn before ${far.id}, ${at}`);
        }));

        // Nothing is left in front of the hero, and only what was in front of it was taken out.
        const first = line.findIndex(({ id }) => id === hero.id);
        for (const part of first < 0 ? [] : line.slice(0, first)) {
          assert.ok(cutKeys.has(JSON.stringify(part)), `${part.id} still hides the hero, ${at}`);
          seen.cut++;
        }
        const open = seenFrom([hero, ...solids], x, y, z, view);
        if (first >= 0) assert.equal(open[0], hero, at);
        else seen.notHiding++;

        // Picking counts in whole units, so only lines that go well through each volume are compared.
        const pixel = spaceToPixels(x, y, z, view);
        const spots = pickSpots(volumes, pixel.x, pixel.y, view).map(({ surface }) => surface);
        const sure = [-3, 0, 3].flatMap((dx) => [-3, 0, 3].map((dy) => [dx, dy])).map(([dx, dy]) => seenFrom(volumes, x + dx, y + dy, z, view).map(({ id }) => id).join());
        const ids = seenFrom(volumes, x, y, z, view).map(({ id }) => id);
        if (sure.every((other) => other === ids.join())) {
          assert.deepEqual(spots, ids, `pickSpots ${pixel.x} ${pixel.y}, ${at}`);
          if (ids.length > 1) seen.picked++;
        }
      }
    }
    // Answers of every kind must occur, or agreeing on them would say nothing.
    assert.deepEqual(Object.entries(seen).filter(([, times]) => times < 100), []);
  });
});
