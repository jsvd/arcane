/**
 * Mist with somebody who walks through it, a gust, a wall, a pillar and a figure in front, lamps with shadows, and a layer
 * above. It gets the same 36 steps in every window, and then its time stands still.
 */
import { host } from "../../../runtime/host/index.ts";
import { drawMist, drawSprite, lightSpace, onFrame, setBackgroundColor, setCamera } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import { drawPart, solids, VIEW } from "./room.ts";

/** Frames that move the air, three steps each. */
const FRAMES = 12;
let frames = 0;
const read = host.readFrame.bind(host);
host.readFrame = () => ({ ...read(), dt: frames < FRAMES ? 3 / 60 : 0 });

const figure = (x: number, y: number, layer: number, color = rgb(230, 120, 90)) => {
  const foot = spaceToPixels(x, y, 0, VIEW);
  const inSpace = { area: { x0: x - 12, y0: y - 12, x1: x + 12, y1: y + 12 }, bottom: 0, top: 64, upright: true };
  drawSprite({ color, x: foot.x - 10, y: foot.y - 64, w: 20, h: 64, layer, inSpace });
};

onFrame(() => {
  frames = Math.min(frames + 1, FRAMES);
  setBackgroundColor(rgb(20, 20, 30));
  setCamera(-300, -100, 1);
  solids.forEach(drawPart);
  const hero = { x: 60 + frames * 14, y: 200 };
  figure(hero.x, hero.y, 1);
  figure(230, 60, 1, rgb(90, 160, 220));
  // On a higher layer, so the mist does not know it
  figure(290, 250, 3);
  lightSpace({
    solids, view: VIEW, ambient: { r: 0.15, g: 0.16, b: 0.24 }, shadows: "rays",
    lights: [{ x: 250, y: 200, z: 200, radius: 500, g: 0.75, b: 0.45, intensity: 7 }, { x: 40, y: 40, z: 120, radius: 260, r: 0.4, g: 0.7, intensity: 2 }],
  });
  const shown: Volume["area"] = { x0: 0, y0: 0, x1: 320, y1: 288 };
  drawMist({ view: VIEW, area: shown, solids, movers: [{ id: "hero", ...hero }], gusts: frames > 9 ? [{ x: 60, y: 60 }] : [], layer: 1 });
});
