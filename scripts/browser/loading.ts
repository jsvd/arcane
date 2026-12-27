// A game that loads its next stage while it goes on, for scripts/check-browser.mjs. One of the files is not there.
import { createGame } from "../../runtime/game/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { drawSprite, getFailedTextures, getLoadingProgress, isTextureLoaded, loadTexture, preloadTextures } from "../../runtime/rendering/index.ts";

const STAGE = ["scenes/picture.png", "scenes/lossless.webp", "scenes/opaque.webp"];
// The build plays the game too, and would refuse a file that is missing
const ALL = "document" in globalThis ? [...STAGE, "scenes/gone.webp"] : STAGE;
/** What the game was told in each frame since it asked. */
const told: { progress: number; loaded: number; failed: string[] }[] = [];
let frame = 0;

registerAgent({ name: "loading", probes: { told: () => told } });

createGame({ background: { r: 0, g: 0, b: 0 } }).onFrame(() => {
  frame++;
  if (frame === 20) preloadTextures(ALL);
  if (frame >= 20 && told.at(-1)?.progress !== 1) {
    told.push({ progress: getLoadingProgress(), loaded: ALL.filter(isTextureLoaded).length, failed: getFailedTextures() });
  }
  if (told.at(-1)?.progress === 1) ALL.forEach((path, i) => drawSprite({ textureId: loadTexture(path), x: i * 100, y: 0, w: 64, h: 64 }));
});
