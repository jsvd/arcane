import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/index.ts";
import { findSpacePath, legalSteps, spaceProblems, spotProblem, stepProblem, tileArea } from "./index.ts";
import type { Area, Connection, Mover, Space, Spot, Volume } from "./index.ts";

// The reference fills cubes of 16 units and pushes a body through them, one cube at a time. It tries every
// pair of places, searches in rings and uses no query, no sweep and no A* of the engine.
const CUBE = 16;
const TILES = 4;
const WIDE = TILES * 4;
const HIGH = 12;
type Place = { gx: number; gy: number; z: number };
const nameOf = ({ gx, gy, z }: Place) => `${gx},${gy} at ${z}`;
const counts: number[][] = [];
const upTo = (n: number) => counts[n] ??= Array.from({ length: n }, (_, i) => i);

function reference({ solids, connections }: Space, mover: Mover, obstacles: readonly Volume[]) {
  const covers = ({ x0, y0, x1, y1 }: Area, x: number, y: number) =>
    x0 <= x * CUBE && (x + 1) * CUBE <= x1 && y0 <= y * CUBE && (y + 1) * CUBE <= y1;
  const filled = (v: Volume, x: number, y: number) => covers(v.area, x, y) && !v.holes?.some((hole) => covers(hole, x, y));
  const cubes = upTo(WIDE).flatMap((x) => upTo(WIDE).map((y) => [x, y]));
  const full = upTo(2 * HIGH).map(() => upTo(WIDE).map(() => upTo(WIDE).map(() => false)));
  for (const v of [...solids, ...obstacles]) {
    for (const [x, y] of cubes) if (filled(v, x, y)) for (let z = v.bottom / CUBE; z < v.top / CUBE; z++) full[z][y][x] = true;
  }
  const wide = (mover.width ?? 64) / CUBE;
  const fits = (left: number, near: number, feet: number) => upTo(wide).every((x) => upTo(wide).every((y) =>
    upTo(mover.height / CUBE).every((z) => !full[feet + z][near + y][left + x])));
  const cubesOf = ({ gx, gy }: Place) => upTo(16).map((i) => [gx * 4 + (i >> 2), gy * 4 + (i & 3)]);
  const carries = (solid: Volume, place: Place) => solid.top === place.z && cubesOf(place).every(([x, y]) => filled(solid, x, y));

  /** Push the body from one place to the next: up, then across, or across, then down. */
  function pushed(from: Place, to: Place): boolean {
    const [low, high] = from.z < to.z ? [from, to] : [to, from];
    const corner = ({ gx, gy }: Place) => [gx * 4 + (4 - wide) / 2, gy * 4 + (4 - wide) / 2];
    const [x, y] = corner(low);
    const [dx, dy] = [high.gx - low.gx, high.gy - low.gy];
    for (let z = low.z / CUBE; z < high.z / CUBE; z++) if (!fits(x, y, z)) return false;
    return upTo(dx || dy ? 5 : 1).every((i) => fits(x + i * dx, y + i * dy, high.z / CUBE));
  }
  function allowed(from: Place, to: Place): boolean {
    const apart = Math.abs(from.gx - to.gx) + Math.abs(from.gy - to.gy);
    if (mover.flies) return apart === 1 ? from.z === to.z : apart === 0 && from.z !== to.z;
    if (apart !== 1) return false;
    const [up, down] = [to.z - from.z, from.z - to.z];
    if (Math.max(up, down) <= (mover.step ?? 0) || (down > 0 && down <= (mover.drop ?? 0))) return true;
    const isAt = ({ surface, area }: Connection["path"][number], place: Place) =>
      solids.find(({ id }) => id === surface)!.top === place.z && cubesOf(place).every(([x, y]) => covers(area, x, y));
    return connections.some(({ kind, path, oneWay }) => mover.uses?.includes(kind) && path.some((end, i) => {
      const next = path[i + 1];
      return next && ((isAt(end, from) && isAt(next, to)) || (!oneWay && isAt(end, to) && isAt(next, from)));
    }));
  }

  const inside = solids.flatMap(({ area }) => cubes.filter(([x, y]) => covers(area, x, y)));
  const [xs, ys] = [inside.map(([x]) => x), inside.map(([, y]) => y)];
  const places = upTo(TILES).flatMap((gx) => upTo(TILES).flatMap((gy) => upTo(HIGH + 1).map((z) => ({ gx, gy, z: z * CUBE }))))
    .filter((place) => pushed(place, place) && (mover.flies
      ? solids.some(({ top }) => top === place.z) && cubesOf(place).every(([x, y]) =>
        x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys))
      : solids.some((solid) => carries(solid, place))));
  const nextTo = new Map(places.map((from) => [nameOf(from), places.filter((to) => allowed(from, to) && pushed(from, to))]));

  /** Cheapest cost from a start to every place that can be reached. */
  function costs(start: Place, cost: (place: Place) => number): Map<string, number> {
    const best = new Map([[nameOf(start), 0]]);
    for (let changed = true; changed;) {
      changed = false;
      for (const from of places) for (const to of nextTo.get(nameOf(from))!) {
        const total = (best.get(nameOf(from)) ?? Infinity) + cost(to);
        if (total < (best.get(nameOf(to)) ?? Infinity)) {
          best.set(nameOf(to), total);
          changed = true;
        }
      }
    }
    return best;
  }
  return { places, costs, carries, legal: (from: Place, to: Place) => nextTo.get(nameOf(from))!.some((next) => nameOf(next) === nameOf(to)) };
}

type Rng = ReturnType<typeof createRng>;

/** Floors with holes, stairs between random neighbours, thin and thick walls, and two actors in the way. */
function randomLevel(rng: Rng) {
  const tile = () => tileArea(rng.int(0, TILES - 1), rng.int(0, TILES - 1));
  const names = [...rng.shuffle(["a", "b", "c", "d", "e", "f", "g", "B", "a.1", "a.10", "a.2"])];
  const solid = (area: Area, bottom: number, top: number, holes: Area[] = []): Volume =>
    ({ id: names.pop()!, area, bottom: bottom * CUBE, top: top * CUBE, holes });
  const holes = () => upTo(rng.int(0, 5)).map(tile);
  const upper = rng.int(3, 7);
  const solids = [
    solid(tileArea(0, 0, TILES, TILES), 0, 1, holes()),
    solid(tileArea(rng.int(0, 1), rng.int(0, 1), rng.int(2, 3), rng.int(2, 3)), upper - 1, upper, holes()),
    ...upTo(rng.int(0, 2)).map(() => solid(tile(), 1, rng.int(2, 5))),
    ...upTo(rng.int(0, 2)).map(() => {
      const area = tile();
      return solid(rng.int(0, 1) ? { ...area, x1: area.x0 + CUBE } : { ...area, y1: area.y0 + CUBE }, 1, rng.int(2, HIGH));
    }),
    ...upTo(rng.int(0, 1)).map(() => solid(tileArea(rng.int(0, 2), rng.int(0, 2), 2, 1), upper - 1, upper)),
  ];
  const mover: Mover = {
    height: rng.int(1, 4) * CUBE, width: rng.pick([64, 32]),
    ...(rng.int(0, 4) === 0 ? { flies: true }
      : { step: rng.pick([0, 0, CUBE, 3 * CUBE]), drop: rng.pick([0, 0, 2 * CUBE, 8 * CUBE]), uses: rng.pick([[], ["stairs"], ["stairs", "ladder"]]) }),
  };
  const obstacles = upTo(rng.int(0, 2)).map((i): Volume => {
    const bottom = rng.int(1, 8);
    return { id: `actor ${i}`, area: tile(), bottom: bottom * CUBE, top: (bottom + 3) * CUBE };
  });
  const onTop = ({ surface, gx, gy }: Spot) => ({ surface, area: tileArea(gx, gy) });
  const spots = solids.flatMap((s) => upTo(TILES).flatMap((gx) => upTo(TILES).map((gy) => ({ surface: s.id, gx, gy }))))
    .filter((spot) => spaceProblems({ solids, connections: [{ id: "x", kind: "x", path: [onTop(spot), onTop(spot)] }] }).length === 0);
  const connections = upTo(rng.int(0, 5)).flatMap((i): Connection[] => {
    const from = rng.pick(spots);
    const beside = spots.filter((to) => to.surface !== from.surface && Math.abs(to.gx - from.gx) + Math.abs(to.gy - from.gy) === 1);
    if (beside.length === 0) return [];
    return [{ id: `way ${i}`, kind: rng.pick(["stairs", "ladder"]), path: [from, rng.pick(beside)].map(onTop), oneWay: rng.int(0, 2) === 0 }];
  });
  return { space: { solids, connections } satisfies Space, mover, obstacles };
}

describe("movement against cubes", () => {
  it("agrees on every step, every reachable place and every cheapest path in 200 random levels", () => {
    const rng = createRng(30);
    // Each kind of step must be part of some path, or agreeing on it would say nothing.
    const seen: Record<string, number> = {};
    const count = (kind: string) => seen[kind] = (seen[kind] ?? 0) + 1;

    for (let level = 0; level < 200; level++) {
      const { space, mover, obstacles } = randomLevel(rng);
      const about = `level ${level}: ${JSON.stringify({ space, mover, obstacles })}`;
      const heightOf = (surface: string) => space.solids.find(({ id }) => id === surface)!.top;
      const placeOf = ({ surface, gx, gy }: Spot): Place => ({ gx, gy, z: heightOf(surface) });
      const truth = reference(space, mover, obstacles);
      const spotOf = (place: Place): Spot => {
        const level = space.solids.filter(({ top }) => top === place.z);
        const { id } = level.find((solid) => truth.carries(solid, place)) ?? level[0];
        return { surface: id, gx: place.gx, gy: place.gy };
      };
      if (truth.places.length === 0) continue;

      for (const from of truth.places) {
        const legal = truth.places.filter((to) => truth.legal(from, to)).map(nameOf).sort();
        assert.deepEqual(legalSteps(space, mover, spotOf(from), obstacles).map((to) => nameOf(placeOf(to))).sort(), legal,
          `steps from ${nameOf(from)}, ${about}`);
        for (const solid of mover.flies ? [] : space.solids.filter(({ top }) => top === from.z)) {
          const named = { ...spotOf(from), surface: solid.id };
          const carried = truth.carries(solid, from);
          assert.equal(spotProblem(space, mover, named, obstacles) === null, carried, `"${solid.id}" at ${nameOf(from)}, ${about}`);
          count(carried ? "right name" : "wrong name");
        }
        const to = rng.pick(truth.places);
        assert.equal(stepProblem(space, mover, spotOf(from), spotOf(to), obstacles) === null, truth.legal(from, to),
          `${nameOf(from)} to ${nameOf(to)}, ${about}`);
      }

      const start = rng.pick(truth.places);
      const weights = new Map(truth.places.map((place) => [nameOf(place), rng.int(1, 4)]));
      const weigh = rng.int(0, 1) ? (place: Place) => weights.get(nameOf(place))! : () => 1;
      const best = truth.costs(start, weigh);
      const mixed: Space = {
        solids: rng.shuffle(space.solids.map((solid) => ({ ...solid, holes: rng.shuffle(solid.holes!) }))),
        connections: rng.shuffle(space.connections),
      };
      for (const goal of truth.places) {
        const search = (in_: Space, actors: readonly Volume[]) => findSpacePath(in_, mover, spotOf(start), spotOf(goal),
          { obstacles: actors, cost: (spot) => weigh(placeOf(spot)) });
        const result = search(space, obstacles);
        const where = `${nameOf(start)} to ${nameOf(goal)}, ${about}`;
        assert.equal(result.found, best.has(nameOf(goal)), `found ${where}`);
        assert.equal(result.truncated, false);
        assert.equal(result.cost, best.get(nameOf(goal)) ?? 0, `cost ${where}`);
        assert.deepEqual(search(mixed, rng.shuffle(obstacles)), result, `another order of the data, ${where}`);
        count(result.found ? "found" : "not found");
        if (!result.found) continue;

        // Walk it with both sets of rules.
        const places = result.path.map(placeOf);
        assert.equal(nameOf(places[0]), nameOf(start));
        assert.equal(nameOf(places.at(-1)!), nameOf(goal));
        assert.equal(places.slice(1).reduce((sum, place) => sum + weigh(place), 0), result.cost, `sum ${where}`);
        for (let i = 1; i < places.length; i++) {
          assert.equal(stepProblem(space, mover, result.path[i - 1], result.path[i], obstacles), null, where);
          assert.ok(truth.legal(places[i - 1], places[i]), `step ${i}, ${where}`);
          const rise = places[i].z - places[i - 1].z;
          if (mover.flies) count(rise === 0 ? "flight" : "flight up or down");
          else if (rise !== 0) count(-rise > (mover.step ?? 0) && -rise <= mover.drop! ? "drop" : Math.abs(rise) <= mover.step! ? "step" : "connection");
        }
      }
    }
    for (const kind of ["found", "not found", "flight", "flight up or down", "drop", "step", "connection", "right name", "wrong name"]) {
      assert.ok(seen[kind] > 100, `only ${seen[kind]} of ${kind}`);
    }
  });
});
