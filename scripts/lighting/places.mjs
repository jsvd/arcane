// Node 24. How can a pixel of a sprite know where it is in space? Compares answers on the two-storey encounter, for ADR-031.
// node scripts/lighting/places.mjs
//
// Every sprite of the encounter is drawn here as the renderer would. The truth for a box comes from walking down the line
// of sight in steps of 1/16 unit until it is in the box, so it shares no formula with the answers. A flat figure has no
// true place. For it the upright picture in the middle of its box counts, by definition.
import assert from "node:assert/strict";
import { drawEncounter, openView, VIEW } from "../../demos/two-storey-encounter/encounter-view.ts";
import { encounter } from "../../demos/two-storey-encounter/encounter.ts";
import { record } from "../../demos/two-storey-encounter/evidence.ts";
import { routes } from "../../demos/two-storey-encounter/routes.ts";
import { headless } from "../../runtime/host/index.ts";
import { seek } from "../../runtime/sim/index.ts";
import { TILE_UNITS } from "../../runtime/spatial/index.ts";
import { recordFrame } from "../../runtime/testing/index.ts";
import { shown } from "./measure.ts";
import { blocked, hit, nearest, NORMALS, packBoxes } from "./trace.ts";

const LIFT = 0.05;
const { tileW, tileH, tileZ } = VIEW;
const DROP = tileH / tileZ;
/** The point at height `z` that is drawn at a pixel. The inverse of spaceToPixels, without rounding. */
function atHeight(px, py, z) {
  const across = px * 2 * TILE_UNITS / tileW, down = (py + tileH / 2 + z * tileZ / TILE_UNITS) * 2 * TILE_UNITS / tileH;
  return [(down + across) / 2, (down - across) / 2, z];
}
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const inside = ([x, y, z], { area, bottom, top }) =>
  x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1 && z >= bottom - 1e-9 && z <= top;

function walk(px, py, box) {
  const [x, y, z] = atHeight(px, py, box.top);
  // The first step at which every side is behind the start
  for (let s = Math.max(0, Math.floor(Math.min(x - box.area.x1, y - box.area.y1))); z - s * DROP >= box.bottom - 1; s += 1 / 16) {
    if (inside([x - s, y - s, z - s * DROP], box)) return [x - s, y - s, z - s * DROP];
  }
  return null;
}

/** The answer of the renderer: the sprite brings its box. */
function fromBox(px, py, { area, bottom, top, upright }) {
  if (upright) {
    const [mx, my] = [(area.x0 + area.x1) / 2, (area.y0 + area.y1) / 2];
    const [x, y] = atHeight(px, py, bottom);
    const back = (x + y - mx - my) / 2;
    return { at: [x - back, y - back, bottom - back * DROP], normal: null };
  }
  const [x, y] = atHeight(px, py, top);
  const [sx, sy] = [x - area.x1, y - area.y1];
  const s = Math.max(0, sx, sy);
  return { at: [clamp(x - s, area.x0, area.x1), clamp(y - s, area.y0, area.y1), clamp(top - s * DROP, bottom, top)], normal: NORMALS[s === 0 ? 4 : sx > sy ? 0 : 2] };
}

const ANSWERS = {
  "one point for each sprite": (px, py, { area, bottom, top, upright }) =>
    ({ at: [(area.x0 + area.x1) / 2, (area.y0 + area.y1) / 2, upright ? (bottom + top) / 2 : top], normal: upright ? null : NORMALS[4] }),
  "search the boxes of the level": (px, py, _box, shownBoxes) => {
    const [x, y, z] = atHeight(px, py, 1000);
    const t = nearest(shownBoxes, x, y, z, -1, -1, -DROP);
    return t === Infinity ? null : { at: [x - t, y - t, z - t * DROP], normal: NORMALS[hit.face] };
  },
  "the box of the sprite": fromBox,
};

/** Light at a place, as in space_light.wgsl, one channel for each color. */
function lightAt(place, { ambient, lights }, casters) {
  const sum = [ambient.r, ambient.g, ambient.b];
  const reached = lights.map(({ x, y, z, radius, r, g, b, intensity }) => {
    if (!place) return false;
    const n = place.normal ?? [0, 0, 0];
    const at = place.at.map((value, i) => value + n[i] * LIFT);
    const to = [x - at[0], y - at[1], z - at[2]];
    const distance = Math.hypot(...to);
    const facing = place.normal ? (to[0] * n[0] + to[1] * n[1] + to[2] * n[2]) / distance : 1;
    if (facing <= 0 || distance >= radius || blocked(casters, ...at, x, y, z)) return false;
    const light = intensity * facing * (TILE_UNITS / distance) ** 2 * (1 - (distance / radius) ** 4) ** 2;
    [r, g, b].forEach((channel, i) => { sum[i] += channel * light; });
    return true;
  });
  return { sum: sum.map((light) => Math.min(1, light)), reached };
}

for (const [name, route, turn] of [["the start", "fight", 0], ["the hero below, the floor broken", "trick", 27]]) {
  const { state } = seek(encounter, record(routes[route]), turn);
  const frame = recordFrame(() => drawEncounter(state, { light: "rays" }));
  const { space } = frame.lighting;
  const sprites = frame.sprites.filter(({ inSpace }) => inSpace);
  assert.equal(sprites.length, frame.sprites.length, "a sprite does not say where it is");
  const boxes = { count: space.boxes.length / 6, data: Float64Array.from(space.boxes), ids: [] };
  // The search looks at what is drawn: without what was cut away
  const seen = packBoxes(openView(state, "auto").solids);

  /** What is seen at each pixel: the nearest sprite, and faded ones before it. */
  const pixels = new Map();
  for (const sprite of [...sprites].sort((a, b) => b.depth - a.depth)) {
    const { width, height, rgba } = headless.texture(sprite.textureId);
    for (let j = 0; j < sprite.h; j++) {
      for (let i = 0; i < sprite.w; i++) {
        const texel = (Math.floor((j + 0.5) / sprite.h * height) * width + Math.floor((i + 0.5) / sprite.w * width)) * 4;
        if (rgba[texel + 3] < 128) continue;
        const key = `${sprite.x + i},${sprite.y + j}`;
        const there = pixels.get(key) ?? { solid: false, draws: [] };
        if (there.solid) continue;
        there.draws.push(sprite);
        there.solid = sprite.opacity === 1;
        pixels.set(key, there);
      }
    }
  }

  const rows = {};
  for (const [answer, find] of Object.entries(ANSWERS)) {
    const totals = Object.fromEntries(["building", "faded parts", "figures"].map((what) => [what, { count: 0, far: 0, shadow: 0, wrong: 0 }]));
    for (const [key, { draws }] of pixels) {
      const [px, py] = key.split(",").map((value) => Number(value) + 0.5);
      for (const { inSpace, opacity } of draws) {
        const truth = inSpace.upright ? fromBox(px, py, inSpace) : { at: walk(px, py, inSpace), normal: fromBox(px, py, inSpace).normal };
        if (!truth.at) continue; // The texture is up to a pixel larger than its box
        // A figure is not in its own shadow, so the light on it is compared without the boxes of figures
        const casters = inSpace.upright ? packBoxes(state.space.solids) : boxes;
        const found = find(px, py, inSpace, seen);
        const total = totals[inSpace.upright ? "figures" : opacity < 1 ? "faded parts" : "building"];
        const [right, light] = [lightAt(truth, space, casters), lightAt(found, space, casters)];
        total.count++;
        if (!found || Math.hypot(...found.at.map((value, i) => value - truth.at[i])) > 2) total.far++;
        if (right.reached.some((reached, i) => reached !== light.reached[i])) total.shadow++;
        total.wrong += right.sum.reduce((sum, value, i) => sum + Math.abs(shown(value) - shown(light.sum[i])), 0) / 3;
      }
    }
    for (const [what, { count, far, shadow, wrong }] of Object.entries(totals)) {
      rows[`${answer}: ${what}`] = {
        pixels: count, "more than 2 units off, %": +(100 * far / count).toFixed(1), "wrong lamp, %": +(100 * shadow / count).toFixed(1),
        "wrong brightness of 255": +(wrong / count).toFixed(2),
      };
    }
  }
  console.log(`\n${name}: ${sprites.length} sprites, ${boxes.count} boxes that cast shadows, ${seen.count} in the picture`);
  console.table(rows);
  const faces = sprites.reduce((sum, { inSpace: { area, bottom, top, upright } }) => sum + (upright || bottom === top ? 1 : 3), 0);
  const texels = new Map(sprites.map(({ textureId }) => [textureId, headless.texture(textureId)]));
  console.log(`one plane for each sprite: ${faces} sprites for the same picture, instead of ${sprites.length}`);
  console.log(`a texture of places: exact too. ${[...texels.values()].reduce((sum, { width, height }) => sum + width * height * 4, 0)} bytes more, in ${texels.size} textures`);
  console.log(`the box of the sprite: ${sprites.length * 32} bytes for each frame`);
}
