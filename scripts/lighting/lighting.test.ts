import { spaceToPixels, traceSegment } from "../../runtime/spatial/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { RUIN_VIEW } from "../../demos/two-storey-ruin/ruin.ts";
import { balcony, play, solidsOf, VARIANTS, volumesOf } from "./balcony.ts";
import type { Balcony } from "./balcony.ts";
import { directionOf, SplitCascades } from "./cascades.ts";
import { engineGi, flatCascades } from "./engine-gi.ts";
import { engine, floors, shadowRays, TORCH } from "./methods.ts";
import { noise } from "./reference.ts";
import { hit, blocked, nearest, NORMALS, packBoxes } from "./trace.ts";
import { CORNER, surfacesOf, toPicture } from "./view.ts";
import type { Surfaces } from "./view.ts";

const SETTINGS = { radius: 140, intensity: 0.5, ambient: 0.01, gi: 1 };
const start = (variant: Balcony["variant"]) => play(variant)[0].state;

/** A few pixels are enough for most questions, and quick. */
function every(surfaces: Surfaces, step: number): Surfaces {
  const keep = <T extends { filter(f: (value: number, i: number) => boolean): T }>(list: T, width = 1): T =>
    list.filter((_, i) => Math.floor(i / width) % step === 0);
  const { boxes, pixels, points, faces, owners, storeys, stones } = surfaces;
  return {
    boxes, pixels: keep(pixels), points: keep(points, 3), faces: keep(faces), owners: keep(owners), storeys: keep(storeys), stones: keep(stones),
  };
}

describe("rays of light", () => {
  it("meet the same boxes as the exact lines of the rules", () => {
    for (const variant of VARIANTS) {
      const volumes = volumesOf(start(variant));
      const boxes = packBoxes(volumes);
      let met = 0;
      for (let i = 0; i < 4000; i++) {
        const point = (k: number) => ({
          x: 1 + Math.floor(noise(i, k, 1) * 318), y: 1 + Math.floor(noise(i, k, 2) * 318), z: 1 + Math.floor(noise(i, k, 3) * 330),
        });
        const [from, to] = [point(0), point(1)];
        const exact = traceSegment(volumes, from, to);
        // Lines that start inside a box, end on a face or run through an edge are left out: light starts outside, and rounds.
        if (exact.some(({ t, normal }) => t === 0 || t === 1 || !normal)) continue;
        const t = nearest(boxes, from.x, from.y, from.z, to.x - from.x, to.y - from.y, to.z - from.z);
        const stops = blocked(boxes, from.x, from.y, from.z, to.x, to.y, to.z);
        if (!exact.length && stops) {
          // Only a line that touches an edge may differ: there two of its coordinates are those of the box.
          const { area: { x0, y0, x1, y1 }, bottom, top } = volumes.find(({ id }) => id === boxes.ids[hit.box])!;
          const near = (a: number, b: number, faces: number[]) => faces.some((face) => Math.abs(a + (b - a) * t - face) < 1e-9);
          const touched = [near(from.x, to.x, [x0, x1]), near(from.y, to.y, [y0, y1]), near(from.z, to.z, [bottom, top])];
          assert.ok(touched.filter(Boolean).length >= 2);
          continue;
        }
        assert.equal(stops, exact.length > 0);
        assert.equal(t < 1, exact.length > 0);
        if (!exact.length) continue;
        met++;
        assert.ok(Math.abs(t - exact[0].t) < 1e-9);
        assert.equal(boxes.ids[hit.box], exact[0].volume.id);
        assert.deepEqual([...NORMALS[hit.face]], [exact[0].normal!.x, exact[0].normal!.y, exact[0].normal!.z]);
      }
      assert.ok(met > 300, `${met}`);
    }
  });

  it("start from the surface that the camera shows", () => {
    const { x, y } = spaceToPixels(100, 200, 48, RUIN_VIEW);
    assert.deepEqual(toPicture(100, 200, 48), { x: x - CORNER.x, y: y - CORNER.y });
    const surfaces = surfacesOf(start("closed"));
    surfaces.pixels.forEach((pixel, i) => {
      const at = toPicture(surfaces.points[i * 3], surfaces.points[i * 3 + 1], surfaces.points[i * 3 + 2]);
      assert.ok(Math.abs(at.x - pixel % 336 - 0.5) < 0.02 && Math.abs(at.y - Math.floor(pixel / 336) - 0.5) < 0.02);
    });
  });
});

describe("split radiance cascades", () => {
  it("give back the light of a room that is equally bright everywhere", () => {
    // All rays hit something with light 1, so every surface has to get 1, whatever is shared or merged.
    const surfaces = surfacesOf(start("wall"));
    const inside = { ...surfaces, boxes: packBoxes([
      ...volumesOf(start("wall")),
      { id: "ceiling", area: { x0: -100, y0: -100, x1: 500, y1: 500 }, bottom: 330, top: 340 },
      { id: "south", area: { x0: -100, y0: 330, x1: 500, y1: 340 }, bottom: -100, top: 340 },
      { id: "east", area: { x0: 330, y0: -100, x1: 340, y1: 500 }, bottom: -100, top: 340 },
      { id: "north", area: { x0: -100, y0: -110, x1: 500, y1: -100 }, bottom: -100, top: 340 },
      { id: "west", area: { x0: -110, y0: -100, x1: -100, y1: 500 }, bottom: -100, top: 340 },
      { id: "cellar", area: { x0: -100, y0: -100, x1: 500, y1: 500 }, bottom: -110, top: -100 },
    ]) };
    for (const settings of [{}, { faces: false }, { cascades: 1 }, { storeys: false }, { keep: 0.8, reseed: true }]) {
      const cascades = new SplitCascades(settings);
      for (let frame = 0; frame < 2; frame++) {
        const { bounce, counts } = cascades.render(inside, start("wall"), 0, "flat", () => 1);
        assert.equal(counts.holes, 0);
        for (const pixel of inside.pixels) assert.ok(Math.abs(bounce[pixel] - 1) < 1e-4, `${bounce[pixel]} at ${pixel}`);
      }
    }
  });

  it("find half the light if half of the sky is bright", () => {
    // One slab of the ground, and a wall far to the east that covers a known part of the view of each point.
    const volumes = [
      { id: "ground", area: { x0: 0, y0: 0, x1: 320, y1: 320 }, bottom: -16, top: 0 },
      { id: "east", area: { x0: 100000, y0: -1e8, x1: 100001, y1: 1e8 }, bottom: -10, top: 1e8 },
    ];
    const seen = surfacesOf(start("closed"));
    const floor = every(seen, 1);
    const ground = seen.pixels.map((_, i) => seen.faces[i] === 4 && !seen.storeys[i] && seen.stones[i] ? 1 : 0);
    const only = <T extends { filter(f: (value: number, i: number) => boolean): T }>(list: T, width = 1): T => list.filter((_, i) => ground[Math.floor(i / width)] === 1);
    const surfaces = { ...floor, boxes: packBoxes(volumes), pixels: only(floor.pixels), points: only(floor.points, 3), faces: only(floor.faces),
      owners: only(floor.owners), storeys: only(floor.storeys), stones: only(floor.stones) };
    const { bounce } = new SplitCascades().render(surfaces, start("closed"), 0, "flat", () => 1);
    const mean = surfaces.pixels.reduce((sum, pixel) => sum + bounce[pixel], 0) / surfaces.pixels.length;
    assert.ok(Math.abs(mean - 0.5) < 0.01, `${mean}`);
  });

  it("divide each direction into four of the cascade above", () => {
    for (let i = 0; i < 500; i++) {
      const [z, turn] = [noise(i, 0, 0) * 2 - 1, noise(i, 1, 0) * 2 * Math.PI];
      const r = Math.sqrt(1 - z * z);
      const [low, high] = [0, 1].map((n) => directionOf(n, r * Math.cos(turn), r * Math.sin(turn), z));
      assert.equal(Math.floor(high / 32) * 8 + (high % 16 >> 1), low);
    }
  });

  it("keep no probe where nothing is visible", () => {
    const { counts } = new SplitCascades({ faces: false }).render(surfacesOf(start("closed")), start("closed"));
    // Two floors of 20 by 20 cells, the walls beside them and the hero. A full grid over the picture would have 840 on each floor.
    assert.ok(counts.probes[0] > 500 && counts.probes[0] < 700, `${counts.probes[0]}`);
  });
});

describe("simple methods", () => {
  it("agree on every pixel if there are only floors", () => {
    for (const variant of ["closed", "opening"] as const) {
      const state = start(variant);
      const slabs = solidsOf(variant).filter(({ id }) => id === "ground" || id === "balcony");
      const surfaces = { ...surfacesOf(state), boxes: packBoxes(slabs) };
      const [a, b] = [floors(surfaces, state, [0, 0]).light, shadowRays(surfaces, state, [0, 0]).light];
      // One tests the middle of the floor and the other its whole thickness, so the edge of a shadow may differ.
      const different = [...surfaces.pixels].filter((pixel) => a[pixel] !== b[pixel]).length;
      assert.ok(different < surfaces.pixels.length * 0.03, `${different}`);
      assert.ok([...surfaces.pixels].every((pixel) => b[pixel] <= a[pixel]));
    }
  });

  it("give a floor straight below the torch the light 1", () => {
    const { torch } = start("closed");
    const surfaces: Surfaces = {
      boxes: packBoxes([]), pixels: Int32Array.of(0), points: Float32Array.of(torch.x, torch.y, 192), faces: Uint8Array.of(4),
      owners: Uint8Array.of(0), storeys: Uint8Array.of(1), stones: Uint8Array.of(0),
    };
    assert.equal(TORCH, 6400);
    assert.equal(shadowRays(surfaces, start("closed"), [0, 0], "flat").light[0], 1);
  });

  it("weaken flat cascades behind an occluder, but let some light through", () => {
    const light = { x: 100, y: 60, radius: 40, intensity: 1 };
    const behind = (occluders: { x: number; y: number; width: number; height: number }[]) =>
      flatCascades({ width: 200, height: 120, light, occluders, gi: 1 }).light[60 * 200 + 170];
    // Upper probes on both sides of the wall are mixed. check-engine.mjs shows the same in the engine.
    const [open, leak] = [behind([]), behind([{ x: 130, y: 0, width: 4, height: 120 }])];
    assert.ok(open > 0.1 && leak > 0 && leak < open / 3, `${open} ${leak}`);
  });
});

describe("lighting and the game", () => {
  it("leaves every tick of the game as it was, whatever draws the light", () => {
    const seen = new Map<string, Surfaces>();
    const some = (state: Balcony) => {
      const key = JSON.stringify(state);
      if (!seen.has(key)) seen.set(key, every(surfacesOf(state), 50));
      return seen.get(key)!;
    };
    const cascades = new SplitCascades({ keep: 0.8, reseed: true });
    const lights: ((state: Balcony) => unknown)[] = [
      () => {},
      (state) => engine(some(state), state, SETTINGS, "shadows", engineGi(state, SETTINGS).light),
      (state) => floors(some(state), state, [0, 0]),
      (state) => shadowRays(some(state), state, [0, 0]),
      (state) => cascades.render(some(state), state),
    ];
    const traces = lights.map((draw) => {
      const worlds: World<Balcony>[] = [];
      play("opening", (world) => {
        if (world.tick % 6 === 0) draw(world.state);
        worlds.push(world);
      });
      return JSON.stringify(worlds);
    });
    assert.equal(new Set(traces).size, 1);
    assert.equal(new Set(play("opening").map(({ state }) => state.seen)).size, 2, "the sight never changes");
  });

  it("cannot be changed by code that draws", () => {
    assert.throws(() => play("closed", ({ state }) => { (state as { seen: boolean }).seen = true; }));
  });
});
