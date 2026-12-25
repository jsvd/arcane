/** The same moments without and with the lag, for the picture in docs/audits/2d-techniques.md. See check.mjs. */
import { paintSheet, SHEET } from "../../../demos/marionette/paint.ts";
import { createGame } from "../../../runtime/game/index.ts";
import { drawMesh, setMinViewport, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import { newJumper, shapesOf, stepJumper } from "./puppet.ts";
import type { Wishes } from "./puppet.ts";

const START = 2000, GROUND = 400;
const still: Wishes = { dx: 0, attack: false, jump: false, hit: false };
const after = (first: Partial<Wishes>, steps: number) => {
  let jumper = newJumper(START, GROUND);
  for (let i = 0; i < steps; i++) jumper = stepJumper(jumper, i ? still : { ...still, ...first }, 2 * START);
  return jumper;
};
const MOMENTS = [
  ...[1, 5, 12, 22, 37, 43, 52].map((steps) => after({ jump: true }, steps)), ...[3, 6, 12].map((steps) => after({ hit: true }, steps)),
];

const sheet = uploadRgbaTexture("marionette", SHEET.width, SHEET.height, paintSheet());
setMinViewport(0, 0);
createGame({ zoom: 0.6, background: rgb(70, 72, 96) }).onFrame(() => {
  for (const [row, lags] of [false, true].entries()) {
    MOMENTS.forEach((jumper, column) => shapesOf(jumper, lags).forEach(({ mesh, at, vertices }, depth) => drawMesh(mesh, {
      textureId: sheet, ...at, x: at.x - START + 100 + column * 170 + (column > 6 ? 90 : 0), y: at.y - GROUND + 370 + row * 385, vertices, layer: 1, depth: column * 20 + depth,
    })));
  }
});
