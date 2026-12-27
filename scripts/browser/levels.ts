// A game that goes from level to level and gives the pictures of the last one back, for scripts/check-browser.mjs.
import { createGame } from "../../runtime/game/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { drawSprite, getLoadingProgress, loadTexture, preloadTextures, unloadTexture } from "../../runtime/rendering/index.ts";

const LEVELS = [["scenes/picture.png", "scenes/lossless.webp"], ["scenes/picture.png", "scenes/opaque.webp"]];
let level = 0, frame = 0;
const files = () => LEVELS[level % 2];

registerAgent({ name: "levels", probes: { level: () => level } });

preloadTextures(files());
createGame({ background: { r: 0, g: 0, b: 0 } }).onFrame(() => {
  if (getLoadingProgress() < 1) return;
  files().forEach((path, i) => drawSprite({ textureId: loadTexture(path), x: i * 100, y: 0, w: 64, h: 64 }));
  if (++frame % 4 || level === 12) return;
  // The build plays two seconds, so it sees both levels
  const next = LEVELS[(level + 1) % 2];
  for (const path of files()) if (!next.includes(path)) unloadTexture(loadTexture(path));
  level++;
  preloadTextures(files());
});
