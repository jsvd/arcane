/**
 * A game for scripts/check-camera-window.mjs. White squares on black mark two points of the world and a HUD
 * place. The keys make the calls of templates/default/docs/coordinates.md.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import { drawSprite, followTarget, getViewportSize, isKeyPressed, setCamera } from "../../runtime/rendering/index.ts";
import { drawRect } from "../../runtime/ui/index.ts";

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const player = { x: 1200, y: 900 };

/** What each key calls. */
const calls: Record<string, () => void> = {
  d: () => setCamera(0, 0), // The default
  s: () => setCamera(200, 100), // Show a later part of the world
  f: () => followTarget(player.x, player.y),
};

registerAgent({ name: "camera", probes: { viewport: getViewportSize } });

createGame({ background: { r: 0, g: 0, b: 0 } }).onFrame(() => {
  for (const [key, call] of Object.entries(calls)) if (isKeyPressed(key)) call();
  drawSprite({ color: WHITE, x: 0, y: 0, w: 20, h: 20 }); // The world origin
  drawSprite({ color: WHITE, x: 210, y: 140, w: 20, h: 20 });
  drawSprite({ color: WHITE, x: player.x - 10, y: player.y - 10, w: 20, h: 20 });
  drawRect(10, 60, 20, 20, { color: WHITE, screenSpace: true });
});
