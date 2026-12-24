/**
 * A game for scripts/check-camera-window.mjs. White squares on black mark two points of the world and a HUD
 * place. The actions are the calls of templates/default/docs/coordinates.md.
 */
import { createGame } from "../../runtime/game/index.ts";
import { drawSprite, followTarget, getViewportSize, setCamera } from "../../runtime/rendering/index.ts";
import { drawRect } from "../../runtime/ui/index.ts";

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const player = { x: 1200, y: 900 };

const game = createGame({ name: "camera", background: { r: 0, g: 0, b: 0 } });

game.state({
  get: () => ({ viewport: getViewportSize() }),
  set: () => {},
  actions: {
    zero: { description: "The default camera", handler: (s) => (setCamera(0, 0), s) },
    scroll: { description: "Show a later part of the world", handler: (s) => (setCamera(200, 100), s) },
    follow: { description: "Center the player", handler: (s) => (followTarget(player.x, player.y), s) },
  },
});

game.onFrame(() => {
  drawSprite({ color: WHITE, x: 0, y: 0, w: 20, h: 20 }); // The world origin
  drawSprite({ color: WHITE, x: 210, y: 140, w: 20, h: 20 });
  drawSprite({ color: WHITE, x: player.x - 10, y: player.y - 10, w: 20, h: 20 });
  drawRect(10, 60, 20, 20, { color: WHITE, screenSpace: true });
});
