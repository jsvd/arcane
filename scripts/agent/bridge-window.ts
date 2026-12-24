/**
 * Pictures for scripts/check-stacked-floors.mjs. The held keys choose what is shown:
 * "1", "2" and "3" a frame of the bridge, "a", "b" and "c" a camera, "o" and "n" the same flat map drawn in the old and in the new way.
 */
import { FRAMES } from "../../demos/two-storey-ruin/bridge-frames.ts";
import { drawBridge, TIMES } from "../../demos/two-storey-ruin/bridge.ts";
import { RUIN_VIEW } from "../../demos/two-storey-ruin/ruin.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import {
  createIsoTilemap, drawIsoTilemap, drawSprite, getCamera, isKeyDown, onFrame, setBackgroundColor, setCamera, setIsoTile,
  setIsoTileTexture, uploadRgbaTexture, withScreenSpace,
} from "../../runtime/rendering/index.ts";
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import { drawOrder, pickSpots, spaceToPixels, tileArea, tileParts } from "../../runtime/spatial/index.ts";

const CAMERAS = { a: [-250, -150, 1], b: [-221, -120, 1.8], c: [-215, -110, 1.25] } as const;
/** The scene is on a high layer, and the HUD on the lowest. */
const SCENE_LAYER = 1000;
const HUD = { color: { r: 1, g: 1, b: 1, a: 1 }, x: 300, y: 200, w: 60, h: 40, layer: -1000 };

/** A tile with a pattern, so that a mirrored or moved one is noticed. */
function tileTexture(): number {
  const tile = { id: "tile", area: tileArea(0, 0), bottom: -1, top: 0 };
  const pixels = new Uint8Array(64 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 64; x++) {
      if (pickSpots([tile], x - 31.5, y - 15.5, RUIN_VIEW).length) pixels.set([x * 4, y * 8, 128, 255], (y * 64 + x) * 4);
    }
  }
  return uploadRgbaTexture("flat tile", 64, 32, pixels);
}
const textureId = tileTexture();

const COLUMNS = 6;
const ROWS = 5;
const map = createIsoTilemap({ width: COLUMNS, height: ROWS, tileW: 64, tileH: 32 });
setIsoTileTexture(map, 1, textureId);
for (let gy = 0; gy < ROWS; gy++) for (let gx = 0; gx < COLUMNS; gx++) setIsoTile(map, gx, gy, 1);

function drawFlatSpace(): void {
  const parts = tileParts({ id: "yard", area: tileArea(0, 0, COLUMNS, ROWS), bottom: -16, top: 0 });
  drawOrder(parts, RUIN_VIEW).forEach((depth, i) => {
    const { x0, y0 } = parts[i].area;
    const { x, y } = spaceToPixels(x0 + 32, y0 + 32, 0, RUIN_VIEW);
    drawSprite({ textureId, x: x - 32, y: y - 16, w: 64, h: 32, depth });
  });
}

const show = defineGame({ id: "bridge-window", revision: 1, setup: () => ({}), actions: {} });
registerAgent({ game: show, world: () => createWorld(show, { seed: 1 }), commit: () => {}, probes: { camera: getCamera } });
onFrame(() => {
  setBackgroundColor({ r: 0, g: 0, b: 0 });
  const [x, y, zoom] = CAMERAS[(["a", "b", "c"] as const).find((key) => isKeyDown(key)) ?? "a"];
  setCamera(x, y, zoom);
  FRAMES.forEach((_, i) => { if (isKeyDown(String(i + 1))) drawBridge(TIMES[i], SCENE_LAYER); });
  if (isKeyDown("o")) drawIsoTilemap(map);
  if (isKeyDown("n")) drawFlatSpace();
  if (isKeyDown("h")) withScreenSpace(() => drawSprite(HUD));
});
