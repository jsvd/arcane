/**
 * A marionette with stretch and lag from its speed, and a switch to see it without. For docs/audits/2d-techniques.md.
 *
 *   arcane dev scripts/papers/lag/index.ts
 *   node runtime/browser/build.mjs scripts/papers/lag/index.ts --out dist/lag --title "Weight for a marionette"
 */
import { SHEET, paintSheet } from "../../../demos/marionette/paint.ts";
import { createGame, hud } from "../../../runtime/game/index.ts";
import { createInputMap, isActionDown, isActionPressed, setTouchControls } from "../../../runtime/input/index.ts";
import { drawMesh, drawText, getViewportSize, setMinViewport, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { drawEllipse, drawRect, rgb } from "../../../runtime/ui/index.ts";
import { newJumper, shapesOf, STEP, stepJumper } from "./puppet.ts";

const sheet = uploadRgbaTexture("marionette", SHEET.width, SHEET.height, paintSheet());
const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space"], hit: ["h"], attack: ["a"], lag: ["t"] });
const GROUND = 400;
setMinViewport(380, 470);

let lags = true;
let jumper = newJumper(getViewportSize().width / 2, GROUND);
let waiting = 0, clock = 0;
/** What was pressed since the last step. A fast display has frames without one. */
let asked = { jump: false, hit: false, attack: false };
/** Until someone plays, it shows by itself what it can do. */
let alone = true;
const SHOW = [["jump", 0.7], ["hit", 2.2], ["attack", 3.7]] as const;
const SHOW_LENGTH = 5;

const showButtons = () => setTouchControls(input, {
  directions: { left: "left", right: "right" }, buttons: { jump: "Jump", hit: "Take a hit", attack: "Strike", lag: lags ? "Weight: on" : "Weight: off" },
});
showButtons();

const game = createGame({ zoom: 1, background: rgb(70, 72, 96) });
game.onFrame(({ dt }) => {
  const { width, height } = getViewportSize();
  if (isActionPressed("lag", input)) {
    lags = !lags;
    showButtons();
  }
  for (const what of ["jump", "hit", "attack"] as const) if (isActionPressed(what, input)) asked[what] = true;
  const dx = Number(isActionDown("right", input)) - Number(isActionDown("left", input));
  if (dx || asked.jump || asked.hit || asked.attack) alone = false;
  waiting = Math.min(waiting + dt, 0.1);
  for (; waiting >= STEP; waiting -= STEP) {
    clock += STEP;
    const time = clock % SHOW_LENGTH;
    const shows = (what: string) => alone && SHOW.some(([name, at]) => name === what && at <= time && time < at + STEP);
    // Whatever hits it pushes it back, so it walks to the middle again
    const home = alone && time > 4.3 && Math.abs(jumper.puppet.x - width / 2) > 6 ? Math.sign(width / 2 - jumper.puppet.x) : 0;
    jumper = stepJumper(jumper, {
      dx: dx || home, jump: asked.jump || shows("jump"), hit: asked.hit || shows("hit"), attack: asked.attack || shows("attack"),
    }, width);
    asked = { jump: false, hit: false, attack: false };
  }

  drawRect(0, GROUND - 14, width, height - GROUND + 14, { color: rgb(48, 46, 62), layer: -1 });
  const high = (GROUND - jumper.puppet.y) / 120;
  drawEllipse(jumper.puppet.x, GROUND, 40 - high * 14, 7 - high * 2, { color: { r: 0, g: 0, b: 0, a: 0.3 }, layer: 0 });
  shapesOf(jumper, lags).forEach(({ mesh, at, vertices }, i) => drawMesh(mesh, { textureId: sheet, ...at, vertices, layer: 1, depth: i }));
  hud.text("One animation, with and without weight", 14, 14, { scale: 1.1 });
  drawText(lags ? "Weight is on: speed bends it" : "Weight is off", 14, 38, { scale: 1.1, screenSpace: true, layer: 100, tint: lags ? rgb(241, 194, 122) : rgb(170, 170, 190) });
});
