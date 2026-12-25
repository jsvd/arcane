/** Fairness: what the player sees of the lamp is what the guard sees. */
import { cos, sin } from "../../../runtime/sim/index.ts";
import { createRng } from "../../../runtime/state/index.ts";
import { pixelsToSpace, spaceToPixels } from "../../../runtime/spatial/index.ts";
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { CAT, GUARD, T, VIEW } from "./config.ts";
import { litPieces } from "./lamplight.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import type { Level } from "./level.ts";
import { sees } from "./sight.ts";
import { startOf } from "./state.ts";
import type { Guard } from "./state.ts";

const guardAt = (x: number, y: number, angle: number): Guard => ({ ...startOf().guards[0], x, y, dx: cos(angle), dy: sin(angle) });
const seesCat = (level: Level, guard: Guard, x: number, y: number): boolean => sees(level, guard, { x, y, z: CAT.middle });

/** Whether a point on the screen is inside a piece. All pieces are convex. */
function inside(piece: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < piece.length; i++) {
    const [ax, ay] = piece[i], [bx, by] = piece[(i + 1) % piece.length];
    const side = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    if (side !== 0 && sign !== 0 && side !== sign) return false;
    sign ||= side;
  }
  return true;
}
const drawnLit = (level: Level, guard: Guard, x: number, y: number): boolean => {
  const px = ((x - y) * VIEW.tileW) / 128, py = ((x + y) * VIEW.tileH) / 128 - VIEW.tileH / 2;
  return litPieces(level, guard).some((piece) => inside(piece, px, py));
};

describe("the light of a guard", () => {
  const level = levelOf(startOf());
  const free = (x: number, y: number, room: number): boolean =>
    x > T + room && y > T + room && x < 11 * T - room && y < 9 * T - room && !level.boxes.some(({ area: { x0, y0, x1, y1 } }) => x > x0 - room && x < x1 + room && y > y0 - room && y < y1 + room);

  it("uses the same place on the screen as the engine", () => {
    const px = ((300 - 200) * VIEW.tileW) / 128, py = ((300 + 200) * VIEW.tileH) / 128 - VIEW.tileH / 2;
    assert.deepEqual(pixelsToSpace(px, py, 0, VIEW), { x: 300, y: 200 });
  });

  it("is drawn exactly where he sees the cat, in 1500 places", () => {
    const rng = createRng(5);
    let lit = 0, tried = 0;
    while (tried < 1500) {
      const [gx, gy, cx, cy] = [rng.int(T, 11 * T), rng.int(T, 9 * T), rng.int(T, 11 * T), rng.int(T, 9 * T)];
      if (!free(gx, gy, 14) || !free(cx, cy, CAT.half)) continue;
      const guard = guardAt(gx, gy, rng.float() * 2 * Math.PI);
      const seen = seesCat(level, guard, cx, cy);
      // Right at an edge of the light, a pixel decides. A step aside has to agree with itself first.
      if ([[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dy]) => seesCat(level, guard, cx + dx, cy + dy) !== seen)) continue;
      tried++;
      if (seen) lit++;
      assert.equal(drawnLit(level, guard, cx, cy), seen, `guard at ${gx},${gy} looking ${guard.dx.toFixed(2)},${guard.dy.toFixed(2)}, cat at ${cx},${cy}`);
    }
    assert.ok(lit > 60, `only ${lit} of them were in the light`);
  });

  it("is drawn exactly where he sees a cat on top of a thing, in every room", () => {
    const rng = createRng(9);
    const lit = new Map<number, number>();
    for (const id of LEVEL_IDS) {
      const room = levelOf({ level: id });
      const things = [...room.tops].map((top) => room.things[top].solid);
      for (let tried = 0; tried < 700;) {
        const on = things[rng.int(0, things.length - 1)];
        const { x0, y0, x1, y1 } = on.area;
        const cx = x0 + 6 + rng.float() * (x1 - x0 - 12), cy = y0 + 6 + rng.float() * (y1 - y0 - 12);
        const away = rng.float() * 2 * Math.PI, far = 30 + rng.float() * 260;
        const gx = cx + cos(away) * far, gy = cy + sin(away) * far;
        const wide = room.data.map[0].length - 1, deep = room.data.map.length - 1;
        if (gx < T + 14 || gy < T + 14 || gx > wide * T - 14 || gy > deep * T - 14) continue;
        if (room.boxes.some(({ area }) => gx > area.x0 - 14 && gx < area.x1 + 14 && gy > area.y0 - 14 && gy < area.y1 + 14)) continue;
        const guard = guardAt(gx, gy, away + Math.PI + (rng.float() - 0.5) * 1.6);
        const seen = (x: number, y: number): boolean => sees(room, guard, { x, y, z: on.top + CAT.middle });
        const here = seen(cx, cy);
        if ([[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dy]) => seen(cx + dx, cy + dy) !== here)) continue;
        tried++;
        if (here) lit.set(on.top, (lit.get(on.top) ?? 0) + 1);
        const { x, y } = spaceToPixels(cx, cy, on.top, VIEW);
        assert.equal(litPieces(room, guard, on).some((piece) => inside(piece, x, y)), here, `${id}: guard at ${gx},${gy}, cat on ${on.id} at ${cx},${cy}`);
      }
    }
    assert.ok((lit.get(24) ?? 0) > 20 && (lit.get(72) ?? 0) > 20, JSON.stringify([...lit]));
  });

  it("is drawn exactly where he sees the cat when a part of the museum is dark", () => {
    const hall = levelOf({ level: "lights-out", lights: [false] });
    const rng = createRng(11);
    let lit = 0, dark = 0;
    for (let tried = 0; tried < 900;) {
      const [gx, gy, cx, cy] = [rng.int(4 * T, 10 * T), rng.int(T, 9 * T), rng.int(3 * T, 11 * T), rng.int(T, 9 * T)];
      if (hall.boxes.some(({ area: { x0, y0, x1, y1 } }) => [[gx, gy, 14], [cx, cy, CAT.half]].some(([x, y, room]) => x > x0 - room && x < x1 + room && y > y0 - room && y < y1 + room))) continue;
      const guard = guardAt(gx, gy, rng.float() * 2 * Math.PI);
      const seen = seesCat(hall, guard, cx, cy);
      if ([[4, 0], [-4, 0], [0, 4], [0, -4]].some(([dx, dy]) => seesCat(hall, guard, cx + dx, cy + dy) !== seen)) continue;
      tried++;
      if (seen) lit++;
      if (!seen && seesCat(levelOf({ level: "lights-out", lights: [true] }), guard, cx, cy)) dark++;
      assert.equal(drawnLit(hall, guard, cx, cy), seen, `guard at ${gx},${gy}, cat at ${cx},${cy}`);
    }
    assert.ok(lit > 20 && dark > 20, `${lit} lit, ${dark} hidden by the dark`);
  });

  it("ends at its distance and at its sides", () => {
    const guard = guardAt(1.5 * T, 6.5 * T, 0);
    assert.ok(seesCat(level, guard, 1.5 * T + GUARD.sight - 4, 6.5 * T));
    assert.ok(!seesCat(level, guard, 1.5 * T + GUARD.sight + 4, 6.5 * T));
    assert.ok(!seesCat(level, guard, 1.5 * T, 7.5 * T));
    assert.ok(!seesCat(level, guard, 1.1 * T, 6.5 * T), "behind him");
  });

  it("does not go through a high stone, and over a bench only from near", () => {
    assert.ok(!seesCat(level, guardAt(5.5 * T, 4.5 * T, 0), 7.5 * T, 4.5 * T), "behind the stone");
    // The bench stands on the row 5 and is 24 high. Its shadow is short, and longer when he is further away.
    assert.ok(!seesCat(level, guardAt(3 * T, 8.5 * T, -Math.PI / 2), 3 * T, 5.25 * T - 13));
    assert.ok(seesCat(level, guardAt(3 * T, 6.4 * T, -Math.PI / 2), 3 * T, 4.6 * T));
  });
});

describe("every level", () => {
  for (const id of LEVEL_IDS) {
    it(`${id} begins with nobody in the light`, () => {
      const state = startOf(id);
      for (const guard of state.guards) assert.ok(!seesCat(levelOf(state), guard, state.cat.x, state.cat.y));
    });
  }
});
