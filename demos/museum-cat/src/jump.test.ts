import { assert, describe, it } from "../../../runtime/testing/index.ts";
import type { Action } from "./controls.ts";
import { occupants, surfaceBelow } from "../../../runtime/spatial/index.ts";
import { createRng } from "../../../runtime/state/index.ts";
import { CAT, JUMP, T } from "./config.ts";
import { canStand, isFree, topAt } from "./footing.ts";
import { landingOf } from "./jump.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { playOn, withCat } from "./play.ts";
import { distance, startOf } from "./state.ts";
import type { Cat, State } from "./state.ts";

const EAST = { dx: 1, dy: 0 }, WEST = { dx: -1, dy: 0 }, NORTH = { dx: 0, dy: -1 }, SOUTH = { dx: 0, dy: 1 };
/** The room with the shelves, without its guard. */
const scene = (cat: Partial<Cat>): State => withCat({ ...startOf("shelves"), guards: [] }, cat);
const level = levelOf({ level: "shelves" });
const { stool, case: showcase, shelf, pillar } = level.things;
const middle = ({ area: { x0, y0, x1, y1 } }: { area: { x0: number; y0: number; x1: number; y1: number } }) => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
const jump = (): Action[] => [{ type: "jump" }];
const leap = (state: State) => playOn(state, 90, (_state, tick) => (tick === 0 ? jump() : []), ({ clock, cat }) => clock > state.clock && !cat.jump);

const beforeStool = { x: middle(stool.solid).x, y: stool.solid.area.y1 + 24, ...NORTH };
const onStool = { ...middle(stool.solid), z: 24, ...NORTH };
const onCase = { x: showcase.solid.area.x1 - 16, y: middle(showcase.solid).y, z: 72, ...EAST };
const onShelf = { x: shelf.solid.area.x0 + 16, y: middle(shelf.solid).y, z: 120, ...WEST };

describe("a jump", () => {
  it("goes from the floor to a stool, a case and a shelf, and down again", () => {
    assert.equal(leap(scene(beforeStool)).state.cat.z, 24);
    assert.equal(leap(scene(onStool)).state.cat.z, 72);
    assert.equal(leap(scene(onCase)).state.cat.z, 120);
    assert.equal(leap(scene(onShelf)).state.cat.z, 72);
    assert.equal(leap(scene({ ...onStool, ...SOUTH })).state.cat.z, 0);
  });

  it("does not go from the floor onto a case or a shelf", () => {
    for (const { area } of [showcase.solid, shelf.solid]) {
      const state = scene({ x: area.x0 + 60, y: area.y1 + 14, ...NORTH });
      assert.equal(landingOf(state), null);
      const { cat } = leap(state).state;
      assert.deepEqual([cat.x, cat.y, cat.z], [state.cat.x, state.cat.y, 0]);
    }
  });

  it("lands exactly where it was shown, from everywhere on every height", () => {
    let tried = 0, jumps = 0;
    const heights = new Set<string>();
    for (const [z, area] of [[0, { x0: T, y0: T, x1: 11 * T, y1: 9 * T }], ...[...level.tops].map((id) => [level.things[id].solid.top, level.things[id].solid.area] as const)] as const) {
      const wide = z === 0 ? 17 : 9;
      for (let x = area.x0 + 7; x < area.x1; x += wide) for (let y = area.y0 + 7; y < area.y1; y += wide) {
        const angle = tried++ * 2.4;
        const state = scene({ x, y, z, dx: Math.cos(angle), dy: Math.sin(angle) });
        if (!canStand(level, state.vases, x, y, z)) continue;
        const shown = landingOf(state);
        if (!shown) continue;
        jumps++;
        const { state: { cat }, events } = leap(state);
        assert.deepEqual([cat.x, cat.y, cat.z], [shown.x, shown.y, shown.z]);
        assert.ok(shown.z - z <= JUMP.climb && distance(state.cat, shown) <= JUMP.reach, "within its reach");
        assert.ok(canStand(level, state.vases, cat.x, cat.y, cat.z), "it can stand there");
        assert.equal(events.some(({ type }) => type === "noise"), shown.loud, "heard only if that was shown");
        heights.add(`${z}>${shown.z}`);
      }
    }
    assert.ok(jumps > 150, `only ${jumps} jumps from ${tried} places`);
    for (const way of ["0>24", "24>72", "72>120", "120>72", "72>24", "24>0", "120>0", "120>120"]) assert.ok(heights.has(way), `${way} is not among ${[...heights].join(" ")}`);
  });

  it("is heard only when it is deep", () => {
    const down = leap(scene({ x: shelf.solid.area.x0 + 60, y: shelf.solid.area.y1 - 10, z: 120, ...SOUTH }));
    assert.equal(down.state.cat.z, 0);
    assert.deepEqual(down.events.filter((event) => event.type === "noise").map(({ reach }) => reach), [JUMP.heard]);
    assert.ok(!leap(scene({ ...onStool, ...SOUTH })).events.some(({ type }) => type === "noise"));
  });

  it("cannot be turned around in the air, and no paw goes out there", () => {
    const flying = playOn(scene(beforeStool), 8, (_state, tick) => (tick === 0 ? jump() : [{ type: "walk", x: 0, y: 100, pace: "walk" }])).state;
    assert.ok(flying.cat.jump !== null && flying.cat.dy < 0);
    assert.equal(playOn(flying, 1, () => [{ type: "paw" }]).events.length, 0);
  });
});

describe("the quick questions about space", () => {
  it("have the answers of the engine, in 6000 places in every room", () => {
    const rng = createRng(4);
    const answers = new Set<string>();
    for (const id of LEVEL_IDS) {
      const room = levelOf({ level: id });
      for (let i = 0; i < 6000; i++) {
        // Often right on an edge, where a mistake would be. Below the top of the walls: they end there for the engine.
        const x = rng.int(T, 11 * T - 1), y = rng.int(T, 9 * T - 1), z = rng.pick([0, 0, 10, 24, 44, 72, 76, 97]), half = rng.pick([1, 4, CAT.half]);
        const body = { area: { x0: x - half, y0: y - half, x1: x + half, y1: y + half }, bottom: z, top: z + CAT.height };
        const free = occupants(room.space.solids, body).length === 0;
        assert.equal(isFree(room, x, y, z, half, CAT.height), free, `${id}: ${x}, ${y}, ${z}, ${half}`);
        assert.equal(topAt(room, x, y, z), surfaceBelow(room.space.solids, x, y, z)?.top, `${id}: under ${x}, ${y}, ${z}`);
        answers.add(`${free} ${topAt(room, x, y, z)}`);
      }
    }
    assert.ok(answers.size > 6);
  });
});

describe("up there", () => {
  it("the cat does not fall over an edge by accident", () => {
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]]) {
      const { cat } = playOn(scene(onCase), 120, () => [{ type: "walk", x: x * 100, y: y * 100, pace: "walk" }]).state;
      assert.equal(cat.z, 72);
      const { area } = showcase.solid;
      assert.ok(cat.x >= area.x0 + JUMP.edge && cat.x <= area.x1 - JUMP.edge && cat.y >= area.y0 + JUMP.edge && cat.y <= area.y1 - JUMP.edge);
    }
  });

  it("it walks from shelf to shelf", () => {
    assert.ok(playOn(scene({ ...onShelf, ...EAST }), 180, () => [{ type: "walk", x: 100, y: 0, pace: "walk" }]).state.cat.x > 8 * T);
  });

  it("it does not sleep, also not over its cushion", () => {
    const { cushion } = levelOf(startOf());
    assert.ok(!playOn(scene(onStool), 200).state.cat.asleep);
    assert.ok(cushion.x > 0);
  });
});

describe("a vase beside the cat", () => {
  const { area, top } = pillar.solid;
  const landed = { x: area.x0 + 13, y: middle(pillar.solid).y, z: top, ...EAST };
  const paw = (): Action[] => [{ type: "paw" }];

  it("is pushed along by holding the key, and falls on the far side", () => {
    const { state, events } = playOn(scene(landed), 400, paw, ({ vases }) => vases[1].phase === "broken");
    assert.equal(state.vases[1].phase, "broken");
    assert.ok(state.vases[1].x > area.x1 && state.vases[1].z === 0);
    assert.ok(events.filter(({ type }) => type === "patted").length > 5, "a wider stand takes longer");
    assert.ok(state.cat.x > landed.x + 10 && state.cat.x < area.x1, "the cat goes along and stays on top");
  });

  it("is in the way of the cat", () => {
    const { cat, vases } = playOn(scene(landed), 60, () => [{ type: "walk", x: 100, y: 0, pace: "sneak" }]).state;
    assert.ok(distance(cat, vases[1]) > 14);
  });

  it("does not go through a wall", () => {
    const at = { x: middle(pillar.solid).x, y: area.y1 - 7, z: top, ...NORTH };
    const { state } = playOn(scene(at), 900, paw);
    assert.equal(state.vases[1].phase, "stands");
    assert.ok(state.vases[1].y >= area.y0);
  });

  it("is not reached from the higher shelf", () => {
    assert.equal(playOn(scene({ x: 8.4 * T, y: landed.y, z: 120, ...EAST }), 1, paw).events.length, 0);
  });
});
