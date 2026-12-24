import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/index.ts";
import { clearance, occupants, pickSurfaces, supports, surfaceBelow } from "./index.ts";
import type { Area, IsoView, Volume } from "./index.ts";

// The reference knows only unit cubes. It asks which cubes a volume fills and looks at them one by one.
// It has no intervals and cuts no rectangles, so it cannot share a mistake with the queries.
const SIZE = 6;
const steps = Array.from({ length: SIZE }, (_, i) => i);
const cells = steps.flatMap((y) => steps.map((x) => ({ x, y })));

const holds = (area: Area, x: number, y: number) => area.x0 <= x && x + 1 <= area.x1 && area.y0 <= y && y + 1 <= area.y1;
const cellsOf = (area: Area) => cells.filter(({ x, y }) => holds(area, x, y));
const fills = (v: Volume, x: number, y: number, z: number) =>
  holds(v.area, x, y) && !v.holes?.some((hole) => holds(hole, x, y)) && v.bottom <= z && z + 1 <= v.top;
const smallest = (volumes: Volume[]) => volumes.map(({ id }) => id).sort()[0];

function floorBelow(volumes: Volume[], x: number, y: number, z: number): string | null {
  for (let top = Math.floor(z); top > 0; top--) {
    const here = volumes.filter((v) => fills(v, x, y, top - 1) && !fills(v, x, y, top));
    if (here.length) return smallest(here);
  }
  return null;
}
function firstAbove(volumes: Volume[], area: Area, z: number): [string, number] | null {
  for (let at = z; at < SIZE; at++) {
    const here = volumes.filter((v) => cellsOf(area).some(({ x, y }) => fills(v, x, y, at)));
    if (here.length) return [smallest(here), at - z];
  }
  return null;
}
/** Which unit squares are drawn over a pixel, by integer arithmetic on the corners of each square. */
function drawnAt(volumes: Volume[], px: number, py: number, { tileW: w, tileH: h, tileZ }: IsoView): string[] {
  const found: string[] = [];
  for (let top = SIZE; top > 0; top--) {
    const right = 64 * px * h;
    const down = 64 * py * w + top * tileZ * w + 32 * w * h;
    const covers = (at: number, n: number) => at * w * h <= n && n < (at + 1) * w * h;
    const here = volumes.filter((v) => v.top === top &&
      cells.some(({ x, y }) => fills(v, x, y, top - 1) && covers(x, down + right) && covers(y, down - right)));
    found.push(...here.map(({ id }) => id).sort());
  }
  return found;
}

describe("spatial queries against unit cubes", () => {
  it("agree in 400 random worlds", () => {
    const rng = createRng(28);
    const span = (): [number, number] => {
      const from = rng.int(0, SIZE - 1);
      return [from, rng.int(from + 1, SIZE)];
    };
    const area = (): Area => {
      const [x0, x1] = span();
      const [y0, y1] = span();
      return { x0, y0, x1, y1 };
    };
    // Answers of every kind must occur, or agreeing on them would say nothing.
    const seen: Record<string, number> = {};
    const count = (kind: string, value: unknown) => {
      const key = `${kind} ${value ? "yes" : "no"}`;
      seen[key] = (seen[key] ?? 0) + 1;
    };

    for (let world = 0; world < 400; world++) {
      const names = rng.shuffle(["a", "b", "c", "d", "e", "B", "a.1", "a.10", "a.2"]);
      const volumes = Array.from({ length: rng.int(1, 7) }, (_, i): Volume => {
        const [bottom, top] = span();
        return { id: names[i], area: area(), bottom, top, holes: Array.from({ length: rng.int(0, 4) }, area) };
      });
      const at = `world ${world}: ${JSON.stringify(volumes)}`;

      for (const { x, y } of cells) {
        const z = rng.int(0, 2 * SIZE) / 2;
        const inCell = rng.pick([0, 0.5]);
        const floor = surfaceBelow(volumes, x + inCell, y + inCell, z)?.id ?? null;
        assert.equal(floor, floorBelow(volumes, x, y, z), `surfaceBelow ${x} ${y} ${z}, ${at}`);
        count("floor", floor);
      }
      for (let i = 0; i < 10; i++) {
        const [bottom, top] = span();
        const box = { area: area(), bottom, top };
        const query = `${JSON.stringify(box)}, ${at}`;

        const inside = occupants(volumes, box).map(({ id }) => id);
        const expected = volumes.filter((v) =>
          cellsOf(box.area).some(({ x, y }) => steps.some((z) => bottom <= z && z < top && fills(v, x, y, z))));
        assert.deepEqual(inside, expected.map(({ id }) => id).sort(), `occupants ${query}`);
        count("occupied", inside.length);

        const above = clearance(volumes, box.area, bottom);
        assert.deepEqual(above && [above.blocker.id, above.height], firstAbove(volumes, box.area, bottom), `clearance ${query}`);
        count("ceiling", above);
        count("stuck", above?.height === 0);

        for (const v of volumes) {
          const whole = supports(v, box.area);
          assert.equal(whole, cellsOf(box.area).every(({ x, y }) => fills(v, x, y, v.bottom)), `supports ${v.id} ${query}`);
          count("support", whole);
        }
      }
      // One unit is one pixel wide here and half a pixel high.
      const view = { tileW: 128, tileH: 64, tileZ: rng.pick([64, 48, 37]) };
      for (let i = 0; i < 20; i++) {
        const [px, py] = [rng.int(-SIZE, SIZE), rng.int(-36, -26)];
        const hits = pickSurfaces(volumes, px, py, view).map(({ surface }) => surface.id);
        assert.deepEqual(hits, drawnAt(volumes, px, py, view), `pickSurfaces ${px} ${py} ${JSON.stringify(view)}, ${at}`);
        count("several picked", hits.length > 1);
      }
    }
    const rare = Object.entries(seen).filter(([, times]) => times < 100);
    assert.deepEqual(rare, []);
    assert.equal(Object.keys(seen).length, 12);
  });
});
