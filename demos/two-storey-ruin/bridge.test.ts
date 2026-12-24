import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { headless } from "../../runtime/host/index.ts";
import { recordFrame } from "../../runtime/testing/index.ts";
import { TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Volume } from "../../runtime/spatial/index.ts";
import { bridgeAt, drawBridge, frameText, namedColor, TIMES } from "./bridge.ts";
import { FRAMES } from "./bridge-frames.ts";

/** What the recorded sprites show, by the rules of the renderer: the greatest depth among the pixels that are not left out. */
function drawn(time: number): string {
  const { sprites } = recordFrame(() => drawBridge(time, 0));
  sprites.sort((a, b) => b.depth! - a.depth!);
  return frameText((px, py) => {
    for (const { x, y, w, h, textureId, tint } of sprites) {
      if (px < x || px >= x + w || py < y || py >= y + h) continue;
      const image = headless!.texture(textureId);
      if (image?.type !== "pixels") throw new Error("Not an image");
      if (image.rgba[(Math.floor(py - y) * w + Math.floor(px - x)) * 4 + 3] === 255) return namedColor(tint.r, tint.g, tint.b);
    }
  });
}

/** What the line of sight behind a pixel meets first, in steps of half a unit. It knows no sprites, depths or parts. */
function seen(time: number): string {
  const volumes = bridgeAt(time);
  const holds = ({ id, area, bottom, top }: Volume, x: number, y: number, z: number, px: number) =>
    x >= area.x0 && x < area.x1 && y >= area.y0 && y < area.y1 && z >= bottom && z < top &&
    (id !== "fence" || (px + 800) % 8 < 4);
  return frameText((px, py) => {
    // Going along the line, x, y and z reach a whole number only at such steps, so none are too long.
    // The point at height z that is drawn at (px, py): 64 units of height are 32 pixels, like one unit of x and y together.
    for (let z = 240; z >= -16; z -= 0.5) {
      const across = px / 32;
      const down = (py + z / 2) / 16;
      const [x, y] = [(down + across + 1) / 2 * T, (down - across + 1) / 2 * T];
      const hit = volumes.find((volume) => holds(volume, x, y, z, px));
      if (hit) return hit.id;
    }
  });
}

describe("two people at one tile, over and under a bridge", () => {
  it("look like the three reference frames", () => {
    TIMES.forEach((time, i) => assert.equal(drawn(time), FRAMES[i], `at ${time}`));
  });

  it("have reference frames that agree with lines of sight", () => {
    TIMES.forEach((time, i) => assert.equal(seen(time), FRAMES[i], `at ${time}`));
  });

  it("are hidden correctly between the tiles too", () => {
    for (let time = 0; time <= 1; time += 1 / 8) assert.equal(drawn(time), seen(time), `at ${time}`);
  });
});
