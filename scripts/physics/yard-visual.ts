// The yard in a window. Space drops a ball, K kicks, C cuts the rope. Left and Right go through time, F forks
// from there, B switches between the two futures, R starts again.
//   arcane dev scripts/physics/yard-visual.ts
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { isKeyDown, isKeyPressed, setCamera } from "../../runtime/rendering/index.ts";
import { createRecorder, createTicker, fork, seek, step } from "../../runtime/sim/index.ts";
import type { Recorder, StepResult } from "../../runtime/sim/index.ts";
import { drawCircle, drawLine, drawPolygon, drawRectangle, rgb } from "../../runtime/ui/index.ts";
import { getBody } from "../../runtime/physics/index.ts";
import type { Body, Physics } from "../../runtime/physics/index.ts";
import { yard } from "./yard.ts";

type Run = Recorder<typeof yard>;
const awake = rgb(230, 170, 90), asleep = rgb(120, 110, 130), fixed = rgb(70, 80, 100), rope = rgb(200, 190, 160);
const begin = (): Run => createRecorder(yard, { seed: 1, options: { bodies: 25 } }, { checkpointEvery: 30 });

const ticker = createTicker(yard);
let runs = [begin()];
let live = 0;
/** The tick that is shown while time stands still, or null. */
let shown: number | null = null;

const commit = (result: StepResult<typeof yard>) => runs[live].record(result);
function register(): void {
  registerAgent({
    game: yard, world: () => runs[live].world, commit, recording: () => runs[live].recording(),
    restore: (world) => { runs = [createRecorder(yard, { world }, { checkpointEvery: 30 })]; live = 0; },
  });
}
register();

function look(by: number): void {
  const { first, world } = runs[live];
  shown = Math.max(first, Math.min(world.tick, (shown ?? world.tick) + by));
}

function drawShape({ kind: { type, shape }, asleep: sleeps, x, y, angle }: Body): void {
  const color = type === "fixed" ? fixed : sleeps ? asleep : awake;
  if (shape.type === "circle") drawCircle(x, y, shape.radius, { color });
  else if (shape.type === "box") drawRectangle(x - shape.halfW, y - shape.halfH, shape.halfW * 2, shape.halfH * 2, { color });
  else {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    drawPolygon(shape.points.map(([px, py]) => [px * cos - py * sin + x, px * sin + py * cos + y]), { color });
  }
}

function draw(physics: Physics): void {
  for (const { a, b, hold } of physics.joints) {
    if (!("length" in hold)) continue;
    const [one, two] = [getBody(physics, a), getBody(physics, b)];
    drawLine(one.x, one.y, two.x, two.y, { color: rope, thickness: 2 });
  }
  physics.bodies.forEach(drawShape);
}

createGame({ background: rgb(24, 28, 38) }).onFrame(({ dt, vpW, vpH }) => {
  setCamera(250 - vpW / 2, 220 - vpH / 2);
  if (isKeyPressed("r")) [runs, live, shown] = [[begin()], 0, null];
  if (isKeyPressed("b")) [live, shown] = [(live + 1) % runs.length, null];
  if (isKeyPressed("f") && shown !== null) {
    const branch = createRecorder(yard, fork(yard, runs[live].recording(), shown, "again"), { checkpointEvery: 30 });
    [runs, live, shown] = [[runs[live], branch], 1, null];
  }
  if (isKeyPressed("r") || isKeyPressed("b") || isKeyPressed("f")) register();
  if (isKeyDown("ArrowLeft")) look(-2);
  if (isKeyDown("ArrowRight")) look(2);
  if (isKeyPressed("Escape")) shown = null;

  if (isKeyPressed("Space")) ticker.queue({ type: "drop", x: 60 + runs[live].world.tick * 37 % 380 });
  if (isKeyPressed("k")) ticker.queue({ type: "kick", x: 150, y: -150 });
  if (isKeyPressed("c")) ticker.queue({ type: "cut" });
  if (shown === null) ticker.advance(dt, (once) => commit(step(yard, runs[live].world, once)));

  const { world } = runs[live];
  draw((shown === null ? world : seek(yard, runs[live].recording(), shown)).state.physics);
  hud.text(`Tick ${shown ?? world.tick} of ${world.tick}   Run ${live + 1} of ${runs.length}`, 12, 12, { scale: 2 });
  hud.text(shown === null ? "Space ball  K kick  C cut  Left: back in time" : "Left, Right  F play on from here  Esc back to now", 12, 40, { scale: 1.5 });
});
