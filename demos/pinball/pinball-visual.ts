/**
 * Pinball in a window and on a phone.
 *
 * Keys: Left and Right for the flippers, or A and D. Hold Space to pull the spring, and let go. B goes five seconds back.
 * Touch: the left and the right half of the table are the flippers, and either pulls the spring while a ball waits.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import type { Body } from "../../runtime/physics/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { getMousePosition, getTouches, isKeyDown, isKeyPressed, isMouseButtonDown, isMouseButtonPressed, setCamera, setMinViewport } from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult, World } from "../../runtime/sim/index.ts";
import { drawCircle, drawLine, drawPolygon, drawRectangle, drawRing, rgb } from "../../runtime/ui/index.ts";
import type { Color } from "../../runtime/ui/index.ts";
import { BALL_RADIUS, BUMPERS, BUMPER_RADIUS, GATE, HEIGHT, LANES, pinball, SLINGS, TARGETS, WALLS, WIDTH } from "./pinball.ts";
import type { PinballState } from "./pinball.ts";

type Action = ActionOf<typeof pinball>;
const NIGHT = rgb(13, 14, 32), FIELD = rgb(24, 26, 58), DEEP = rgb(34, 37, 78), RAIL = rgb(122, 214, 232), INK = rgb(16, 16, 34);
const PINK = rgb(255, 104, 152), GOLD = rgb(255, 200, 92), MINT = rgb(112, 240, 182), PALE = rgb(232, 236, 255), DIM = rgb(78, 82, 134);
const BUMPER_COLORS = [PINK, GOLD, MINT];
/** Room above the table for the score, and seconds to go back. */
const TOP = 64, BACK_SECONDS = 5;

setMinViewport(WIDTH, HEIGHT + TOP);
const app = createGame({ background: NIGHT });
const ticker = createTicker(pinball);
let history: World<PinballState>[] = [createWorld(pinball, { seed: 1 })];
let best = 0;
/** What was hit a moment ago, by its name, with the seconds since. */
const flashes = new Map<string, number>();
let sparks: { x: number; y: number; age: number; color: Color; text: string }[] = [];
let message = { text: "", age: 9 };
let shake = 0;

const world = () => history[history.length - 1];
const colorOf = (what: string, id: string): Color => what === "bumper" ? BUMPER_COLORS[Number(id.slice(-1))] : what === "sling" ? PINK : what === "target" ? GOLD : MINT;
function commit(result: StepResult<typeof pinball>): void {
  history.push(result.world);
  if (history.length > BACK_SECONDS * 60 + 1) history.shift();
  for (const event of result.events) {
    if (event.type === "hit") {
      flashes.set(event.id, 0);
      sparks.push({ x: event.x, y: event.y, age: 0, color: colorOf(event.what, event.id), text: `${event.points}` });
      if (event.what !== "lane") shake = Math.min(5, shake + 2.5);
    }
    if (event.type === "bonus") message = { text: `${event.why}: ${event.points}`, age: 0 };
    if (event.type === "lost" && event.left > 0) message = { text: event.left === 1 ? "Last ball" : `${event.left} balls left`, age: 0 };
    if (event.type === "over") best = Math.max(best, event.score);
  }
}
registerAgent({ game: pinball, world, commit, restore: (kept) => { history = [kept]; } });

/** A line that glows: wide and faint below, thin and bright above. */
function glow(x0: number, y0: number, x1: number, y1: number, color: Color, thick = 5, layer = 3): void {
  drawLine(x0, y0, x1, y1, { color: { ...color, a: 0.16 }, thickness: thick * 3.2, layer });
  drawLine(x0, y0, x1, y1, { color, thickness: thick, layer: layer + 1 });
}
/** From 1 right after a hit to 0 a quarter of a second later. */
const hot = (id: string): number => Math.max(0, 1 - (flashes.get(id) ?? 9) * 4);
const mix = (a: Color, b: Color, part: number): Color => ({ r: a.r + (b.r - a.r) * part, g: a.g + (b.g - a.g) * part, b: a.b + (b.b - a.b) * part, a: 1 });

function drawTable(state: PinballState, seconds: number): void {
  drawRectangle(8, 8, WIDTH - 16, HEIGHT + 60, { color: FIELD, layer: 0 });
  for (let i = 0; i < 4; i++) drawRing(224, 300, 54 + i * 50, 56 + i * 50, { color: DEEP, layer: 1 });
  for (const [[x0, y0], [x1, y1]] of WALLS) glow(x0, y0, x1, y1, RAIL);
  for (const [[x0, y0]] of WALLS) drawCircle(x0, y0, 2.6, { color: RAIL, layer: 4 });

  LANES.forEach((x, i) => {
    const on = state.lit[i];
    drawCircle(x, 150, 9, { color: on ? { ...MINT, a: 0.25 } : { ...DIM, a: 0.25 }, layer: 2 });
    drawCircle(x, 150, 5, { color: on ? MINT : DIM, layer: 3 });
  });
  for (const x of [152, 200, 248, 296]) glow(x, 130, x, 170, PALE, 7);

  BUMPERS.forEach(({ id, x, y }, i) => {
    const heat = hot(id), color = BUMPER_COLORS[i];
    const size = BUMPER_RADIUS + heat * 5;
    drawCircle(x, y, size + 9, { color: { ...color, a: 0.14 + heat * 0.3 }, layer: 3 });
    drawCircle(x, y, size, { color, layer: 4 });
    drawCircle(x, y, size - 6, { color: mix(INK, color, heat), layer: 5 });
    drawCircle(x, y, 8 + Math.sin(seconds * 3 + i * 2) * 1.5, { color: mix(color, PALE, heat), layer: 6 });
  });

  for (const [id, points] of Object.entries(SLINGS)) {
    const heat = hot(id);
    drawPolygon(points.map(([x, y]): [number, number] => [x, y]), { color: DEEP, layer: 3 });
    const [a, b] = id === "sling-left" ? [points[0], points[1]] : [points[0], points[2]];
    const push = heat * 8 * (id === "sling-left" ? 1 : -1);
    const [mx, my] = [(a[0] + b[0]) / 2 + push, (a[1] + b[1]) / 2];
    glow(a[0], a[1], mx, my, mix(PINK, PALE, heat), 5, 4);
    glow(mx, my, b[0], b[1], mix(PINK, PALE, heat), 5, 4);
  }

  for (const { id, x, y } of TARGETS) {
    const stands = state.physics.bodies.some((body) => body.id === id);
    if (stands) glow(x, y - 15, x, y + 15, GOLD, 8);
    else drawRectangle(x - 1.5, y - 15, 3, 30, { color: DIM, layer: 3 });
  }

  if (state.physics.bodies.some(({ id }) => id === "gate")) glow(449 + GATE[0][0] + 4, 232 + 9, 449 + GATE[1][0] - 2, 232 - 9, DIM, 5);
  // The spring, as far as it is pulled
  const top = 754 + state.pull * 34;
  for (let i = 0; i < 4; i++) glow(440, top + i * (10 - state.pull * 6), 456, top + 4 + i * (10 - state.pull * 6), i === 0 ? GOLD : DIM, 3);
}

function drawFlipper({ kind: { shape }, x, y, angle }: Body): void {
  if (shape.type !== "polygon") return;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  drawPolygon(shape.points.map(([px, py]): [number, number] => [px * cos - py * sin + x, px * sin + py * cos + y]), { color: GOLD, layer: 6 });
  drawCircle(x, y, 10, { color: GOLD, layer: 6 });
  drawCircle(x, y, 4, { color: INK, layer: 7 });
}

/** What the hands do now. A finger that has just gone down to restart must not pull the next spring. */
let armed = true;
function held(vpW: number): Action[] {
  const { phase } = world().state;
  const fingers = getTouches().filter((touch) => touch.phase !== "end").map(({ x }) => x);
  const mouse = fingers.length === 0 && isMouseButtonDown(0) ? [getMousePosition().x] : [];
  const spots = [...fingers, ...mouse];
  if (spots.length === 0) armed = true;
  const left = isKeyDown("ArrowLeft") || isKeyDown("a"), right = isKeyDown("ArrowRight") || isKeyDown("d");
  if (phase === "over") return [];
  if (phase === "ready" && (isKeyDown("Space") || isKeyDown("ArrowDown") || (armed && spots.length > 0))) return [{ type: "pull" }];
  if (phase === "ready" && spots.length > 0) return [];
  const actions: Action[] = [];
  if (left || spots.some((x) => x < vpW / 2)) actions.push({ type: "flip", side: "left" });
  if (right || spots.some((x) => x >= vpW / 2)) actions.push({ type: "flip", side: "right" });
  return actions;
}

let seconds = 0;
app.onFrame(({ dt, vpW: windowW, vpH: windowH }) => {
  seconds += dt;
  // A page makes room for setMinViewport() by itself, and a window does not. So all below is in units of the table
  const zoom = Math.min(1, windowW / WIDTH, windowH / (HEIGHT + TOP));
  const [vpW, vpH] = [windowW / zoom, windowH / zoom];
  const write: typeof hud.text = (text, x, y, options) => hud.text(text, x * zoom, y * zoom, { ...options, scale: (options?.scale ?? 1) * zoom });
  const [offX, offY] = [(vpW - WIDTH) / 2, Math.max(TOP, (vpH - HEIGHT + TOP) / 2)];
  const back = { x: offX + WIDTH - 98, y: offY - 50, w: 86, h: 38 };
  const mouse = { x: getMousePosition().x / zoom, y: getMousePosition().y / zoom };
  const pressed = isMouseButtonPressed(0);
  const wantsBack = isKeyPressed("b") || (pressed && mouse.x >= back.x && mouse.x < back.x + back.w && mouse.y >= back.y && mouse.y < back.y + back.h);
  if (wantsBack && history.length > 30) {
    // The table as it was. Every tick of the last seconds is still there
    history = [history[0]];
    message = { text: "Five seconds ago", age: 0 };
    sparks = [];
    armed = false;
  } else if (world().state.phase === "over" && (isKeyPressed("Space") || pressed)) {
    ticker.queue({ type: "restart" });
    armed = false;
  }
  ticker.advance(dt, (once) => commit(step(pinball, world(), [...once, ...held(windowW)])));

  for (const [id, age] of flashes) flashes.set(id, age + dt);
  shake = Math.max(0, shake - dt * 24);
  setCamera(Math.sin(seconds * 90) * shake * 0.5 - offX, Math.cos(seconds * 70) * shake - offY, zoom);

  const { state } = world();
  const before = history[Math.max(0, history.length - 2)].state;
  drawTable(state, seconds);
  state.physics.bodies.forEach((body, i) => {
    if (body.id !== "left" && body.id !== "right") return;
    const old = before.physics.bodies[i];
    drawFlipper(old?.id === body.id ? { ...body, angle: old.angle + (body.angle - old.angle) * ticker.fraction } : body);
  });

  const ballIn = (s: PinballState) => s.physics.bodies.find(({ id }) => id === "ball");
  const ball = ballIn(state);
  if (ball) {
    const old = state.phase === "playing" ? ballIn(before) ?? ball : ball;
    const [x, y] = [old.x + (ball.x - old.x) * ticker.fraction, old.y + (ball.y - old.y) * ticker.fraction];
    // Where it was is in the last worlds
    history.slice(-10, -2).forEach(({ state: past }, i) => {
      const spot = past.phase === "playing" ? ballIn(past) : undefined;
      if (spot) drawCircle(spot.x, spot.y, BALL_RADIUS * (0.3 + i * 0.07), { color: { ...PALE, a: 0.03 + i * 0.02 }, layer: 7 });
    });
    drawCircle(x, y, BALL_RADIUS, { color: rgb(196, 204, 226), layer: 8 });
    drawCircle(x - 2.6, y - 3, BALL_RADIUS * 0.42, { color: rgb(255, 255, 255), layer: 9 });
  }

  sparks = sparks.filter((spark) => (spark.age += dt) < 0.6);
  for (const { x, y, age, color, text } of sparks) {
    if (age < 0.3) drawRing(x, y, 6 + age * 90, 9 + age * 90, { color: { ...color, a: 1 - age * 3.3 }, layer: 9 });
    write(text, offX + x, offY + y - 22 - age * 40, { scale: 1.5, tint: { ...color, a: 1 - age * 1.6 }, align: "center" });
  }

  write(state.score.toLocaleString("en"), offX + 14, offY - 46, { scale: 4, tint: PALE });
  write(`x${state.times}`, offX + 262, offY - 44, { scale: 2, tint: state.times > 1 ? MINT : DIM });
  for (let i = 0; i < 3; i++) drawCircle((offX + 316 + i * 18) * zoom, (offY - 33) * zoom, 6 * zoom, { color: i < state.balls ? PALE : DIM, screenSpace: true, layer: 90 });
  if (history.length > 30 && state.phase !== "over") {
    drawRectangle(back.x * zoom, back.y * zoom, back.w * zoom, back.h * zoom, { color: DEEP, screenSpace: true, layer: 90 });
    write("back 5 s", back.x + back.w / 2, back.y + 14, { scale: 1.25, tint: GOLD, align: "center" });
  }

  message.age += dt;
  const center = offX + 224;
  if (message.age < 1.8) write(message.text, center, offY + 430, { scale: 2, tint: { ...GOLD, a: Math.min(1, 3.6 - message.age * 2) }, align: "center" });
  if (state.phase === "ready" && message.age >= 1.8 && state.pull === 0) write("Hold, and let go", center, offY + 430, { scale: 2, tint: PALE, align: "center" });
  if (state.phase === "over") {
    write("Game over", center, offY + 410, { scale: 4, tint: GOLD, align: "center" });
    write(best > state.score ? `Best ${best.toLocaleString("en")}` : "Your best so far", center, offY + 456, { scale: 2, tint: PALE, align: "center" });
    write("Tap or Space to play again", center, offY + 486, { scale: 1.5, tint: DIM, align: "center" });
  }
});
