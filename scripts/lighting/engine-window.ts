/**
 * White under the lights of the engine, for check-engine.mjs. The held key chooses the lights: "p" a point light,
 * "n" the same on a slanted normal map, "g" global illumination with occluders and no point light on the sprite.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import {
  addOccluder, addPointLight, createMaterial, createSolidTexture, drawSprite, enableGlobalIllumination, disableGlobalIllumination,
  getViewportSize, isKeyDown, onFrame, setAmbientLight, setCamera, setGIIntensity,
} from "../../runtime/rendering/index.ts";
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import { play } from "./balcony.ts";
import { occludersOf } from "./engine-gi.ts";
import { toPicture } from "./view.ts";

const white = createSolidTexture("white", { r: 1, g: 1, b: 1, a: 1 });
const slanted = createMaterial({ normal: { name: "slanted", width: 1, height: 1, pixels: Uint8Array.of(178, 98, 230, 255) } });
const { state } = play("wall")[0];
const torch = toPicture(state.torch.x, state.torch.y, state.torch.z);

const show = defineGame({ id: "light-window", revision: 1, setup: () => ({}), actions: {} });
registerAgent({ game: show, world: () => createWorld(show, { seed: 1 }), commit: () => {} });
onFrame(() => {
  setCamera(0, 0);
  const { width, height } = getViewportSize();
  const gi = isKeyDown("g");
  if (gi) enableGlobalIllumination();
  else disableGlobalIllumination();
  setGIIntensity(0.8);
  setAmbientLight(0.2, 0.2, 0.2);
  addPointLight(torch.x, torch.y, 140, 0.5, 0.5, 0.5, 1);
  if (gi) for (const { x, y, width: w, height: h } of occludersOf(state)) addOccluder({ x, y, width: w, height: h });
  drawSprite({ textureId: white, materialId: isKeyDown("n") ? slanted : undefined, x: 0, y: 0, w: width, h: height });
});
