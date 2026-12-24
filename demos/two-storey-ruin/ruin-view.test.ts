import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { headless } from "../../runtime/host/index.ts";
import { recordFrame } from "../../runtime/testing/index.ts";
import { createWorld } from "../../runtime/sim/index.ts";
import { bodyAt, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Area, Box, Volume } from "../../runtime/spatial/index.ts";
import { hunt, MOVERS } from "./hunt.ts";
import type { Actor, Hunt } from "./hunt.ts";
import { drawHunt, openRuin } from "./ruin-view.ts";

const inArea = ({ x0, y0, x1, y1 }: Area, x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;

/** The first thing on the line of sight behind a pixel, in steps of half a unit. It knows no sprites, depths or parts. */
function seen(things: readonly Volume[], px: number, py: number): string | undefined {
  for (let z = 400; z >= -16; z -= 0.5) {
    // The point at height z that is drawn at this pixel: 64 units of height are 32 pixels, like one unit of x and y together
    const [across, down] = [px / 32, (py + z / 2) / 16];
    const [x, y] = [(down + across + 1) / 2 * T, (down - across + 1) / 2 * T];
    const hit = things.find((v) => z >= v.bottom && z < v.top && inArea(v.area, x, y) && !v.holes?.some((hole) => inArea(hole, x, y)));
    if (hit) return hit.id;
  }
}

/** The box of the nearest sprite that has a pixel here, by the rules of the renderer. Everything has a depth and nothing is translucent. */
function drawn(sprites: ReturnType<typeof recordFrame>["sprites"], px: number, py: number): Box | undefined {
  for (const { x, y, w, h, textureId, inSpace } of sprites) {
    if (px < x || px >= x + w || py < y || py >= y + h) continue;
    const image = headless!.texture(textureId);
    if (image?.type !== "pixels") throw new Error("Not an image");
    if (image.rgba[(Math.floor(py - y) * w + Math.floor(px - x)) * 4 + 3] === 255) return inSpace!;
  }
}

describe("the ruin that everything else is tested on", () => {
  const { state } = createWorld(hunt, { seed: 1 });
  const under: Hunt = { ...state, hero: { surface: "ground", gx: 3, gy: 1 }, ghoul: { surface: "upper", gx: 3, gy: 1 }, raven: { surface: "stairs.2", gx: 4, gy: 2 } };
  const whole = (now: Hunt) => ({ solids: [...now.space.solids], cut: [] });

  // The last list names who cannot be seen before the cutaway
  for (const [name, now, open, hidden] of [
    ["at the start", state, whole(state), []],
    ["with two actors at one tile, on two floors", under, whole(under), ["hero"]],
    ["with what hides an actor taken out", under, openRuin(under, "auto"), ["hero"]],
  ] as const) {
    it(`is drawn as lines of sight see it, ${name}`, () => {
      const actors = (Object.keys(MOVERS) as Actor[]).map((id): Volume => ({ id, ...bodyAt(now.space, { ...MOVERS[id], width: 28 }, now[id]) }));
      const relic: Volume = { id: "relic", area: { x0: 24, y0: 24, x1: 40, y1: 40 }, bottom: 192, top: 208 };
      const things = [...open.solids, ...actors, relic];
      const { sprites } = recordFrame(() => drawHunt(now, [], { open, fade: 0 }));
      const solid = sprites.filter(({ opacity }) => opacity === 1).sort((a, b) => b.depth! - a.depth!);
      const found = new Set<string>();
      for (let py = -150.5; py < 170; py += 8) {
        for (let px = -170.5; px < 180; px += 4) {
          const id = seen(things, px, py);
          const box = drawn(solid, px, py);
          const thing = things.find((each) => each.id === id);
          if (id) found.add(id);
          const same = box && thing ? box.bottom === thing.bottom && box.top === thing.top && inArea(thing.area, box.area.x0, box.area.y0) : box === thing;
          assert.ok(same, `${id} is seen at ${px}, ${py}, and drawn is ${JSON.stringify(box)}`);
        }
      }
      assert.deepEqual(["ground", "upper", ...hidden].map((id) => found.has(id)), [true, true, ...hidden.map(() => open.cut.length > 0)]);
    });
  }
});
