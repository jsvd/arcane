/**
 * Physics playground: throw things into a room and watch them fall, stack, swing and spring. Then go back in time.
 *
 * The rules are in playground.ts. The bodies are a part of the state there, so every tick that was shown is kept as it was,
 * and going back is taking an older one.
 *
 * Click or tap to use the chosen tool. Keys: 1 to 8 for things, K kick, T take out, Space a fast ball, G gravity, R empty the room,
 * C the places where bodies touch, Left and Right (held) through time.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { stepPhysics } from "../../runtime/physics/index.ts";
import type { Body } from "../../runtime/physics/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { getMousePosition, getViewportSize, isKeyDown, isKeyPressed, isMouseButtonDown, isMouseButtonPressed, setMinViewport } from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult, World } from "../../runtime/sim/index.ts";
import { drawCircle, drawLine, drawPolygon, drawRect, drawRing, rgb } from "../../runtime/ui/index.ts";
import type { Color } from "../../runtime/ui/index.ts";
import { playground, THINGS, WALLS } from "./playground.ts";
import type { PlaygroundState } from "./playground.ts";

type Action = ActionOf<typeof playground>;
const TOOLS = [...THINGS, "kick", "take"] as const;
type Tool = (typeof TOOLS)[number];

const BACK = rgb(28, 30, 44), WALL = rgb(58, 62, 86), INK = rgb(24, 24, 36), TEXT = rgb(236, 232, 220), SOFT = rgb(150, 152, 178);
const PLATE = rgb(46, 49, 70), CHOSEN = rgb(250, 196, 92), ROPE = rgb(196, 180, 150), SPARK = rgb(255, 226, 150), TOUCH = rgb(255, 110, 120);
const PAINT: Readonly<Record<string, readonly Color[]>> = {
  box: [rgb(240, 128, 96), rgb(236, 166, 88), rgb(214, 108, 128)],
  ball: [rgb(104, 184, 232), rgb(120, 212, 180), rgb(150, 150, 236)],
  brick: [rgb(206, 96, 82), rgb(190, 84, 76)],
  plank: [rgb(206, 164, 112)],
  lift: [rgb(126, 200, 130)],
  weight: [rgb(236, 128, 190)],
  link: [ROPE],
  hook: [rgb(232, 224, 150)],
};

/** The buttons take two rows below the room, and time a strip above them. */
const BUTTON = 46, STRIP = 34, BELOW = BUTTON * 2 + STRIP + 18;
/** Ticks that can be gone back to. A world shares what did not move with the one before it, so this costs little. */
const KEPT = 900;

setMinViewport(480, 560);
const app = createGame({ background: BACK });
let ticker = createTicker(playground);
let history: World<PlaygroundState>[] = [];
/** How many ticks before the last one is shown. More than 0 while somebody holds the past. */
let back = 0;
let tool: Tool = "box";
let showsTouches = false;
let sparks: { x: number; y: number; size: number; age: number }[] = [];
/** Milliseconds for a tick, smoothed. A window has no clock for this, and shows none. */
let cost: number | null = null;

const world = () => history[history.length - 1];
function commit(result: StepResult<typeof playground>): void {
  history.push(result.world);
  if (history.length > KEPT) history.shift();
  for (const event of result.events) if (event.type === "hit") sparks.push({ x: event.x, y: event.y, size: Math.min(26, 6 + event.push / 90), age: 0 });
}

function start(width: number, height: number): void {
  history = [createWorld(playground, { seed: 7, options: { width, height } })];
  [back, sparks] = [0, []];
  ticker = createTicker(playground);
  // Something to look at
  const at = (thing: (typeof THINGS)[number], x: number, y: number): Action => ({ type: "spawn", thing, x: width * x, y: height * y });
  for (const action of [at("seesaw", 0.24, 0.8), at("tower", 0.72, 0.85), at("rope", 0.4, 0.12), at("lift", 0.5, 0.5), at("marbles", 0.5, 0.36), at("box", 0.16, 0.5), at("spring", 0.86, 0.1)]) ticker.queue(action);
  registerAgent({ game: playground, world, commit, restore: (kept) => { history = [kept]; back = 0; } });
}

/** Between two ticks, so that it moves smoothly on a fast screen. */
function between(now: Body, before: Body | undefined, part: number): Body {
  if (!before || before === now || before.id !== now.id) return now;
  const mix = (field: "x" | "y" | "angle") => before[field] + (now[field] - before[field]) * part;
  return { ...now, x: mix("x"), y: mix("y"), angle: mix("angle") };
}

function drawBody({ id, kind: { type, shape }, x, y, angle, asleep }: Body): void {
  const [name, number] = id.split("-");
  if (WALLS.includes(name) && name !== "floor") return;
  if (shape.type === "box") return drawRect(x - shape.halfW, y - shape.halfH, shape.halfW * 2, shape.halfH * 2, { color: WALL, layer: 0 });
  const colors = PAINT[name];
  const bright = colors[Number(number) % colors.length];
  // What sleeps is dark, because the eyes of a marble are too small to tell
  const color = type === "free" && asleep ? { r: bright.r * 0.5 + BACK.r * 0.5, g: bright.g * 0.5 + BACK.g * 0.5, b: bright.b * 0.5 + BACK.b * 0.5, a: 1 } : bright;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const place = (px: number, py: number): [number, number] => [px * cos - py * sin + x, px * sin + py * cos + y];
  let size: number;
  if (shape.type === "circle") {
    size = shape.radius;
    drawCircle(x, y, size, { color: INK, layer: 2 });
    drawCircle(x, y, size - 1.5, { color, layer: 3 });
  } else {
    const [halfW, halfH] = [Math.abs(shape.points[0][0]), Math.abs(shape.points[0][1])];
    size = Math.min(halfW, halfH);
    drawPolygon(shape.points.map(([px, py]) => place(px, py)), { color: INK, layer: 2 });
    drawPolygon(shape.points.map(([px, py]) => place(px - Math.sign(px) * 1.5, py - Math.sign(py) * 1.5)), { color, layer: 3 });
  }
  if (type !== "free" || size < 7 || name === "plank" || name === "brick") return;
  // Eyes, which are shut while the solver leaves the body alone
  for (const side of [-1, 1]) {
    const [ex, ey] = place(side * size * 0.34, -size * 0.12);
    if (asleep) drawLine(...place(side * size * 0.38 - size * 0.24, -size * 0.12), ...place(side * size * 0.38 + size * 0.24, -size * 0.12), { color: INK, thickness: Math.min(2, size * 0.16), layer: 4 });
    else drawCircle(ex, ey, Math.max(1.5, size * 0.13), { color: INK, layer: 4 });
  }
}

function drawRoom(state: PlaygroundState, before: PlaygroundState, part: number): void {
  const bodies = state.physics.bodies.map((body, i) => between(body, before.physics.bodies[i], part));
  const place = new Map(bodies.map((body) => [body.id, body]));
  for (const { a, b, hold, spring } of state.physics.joints) {
    if (!("length" in hold)) continue;
    const [one, two] = [place.get(a)!, place.get(b)!];
    if (!spring) drawLine(one.x, one.y, two.x, two.y, { color: ROPE, thickness: 3, layer: 1 });
    else {
      // A zigzag that gets longer and shorter
      const [dx, dy] = [two.x - one.x, two.y - one.y];
      const length = Math.sqrt(dx * dx + dy * dy) || 1;
      let [px, py] = [one.x, one.y];
      for (let i = 1; i <= 10; i++) {
        const side = i === 10 ? 0 : i % 2 ? 7 : -7;
        const [qx, qy] = [one.x + dx * i / 10 - dy / length * side, one.y + dy * i / 10 + dx / length * side];
        drawLine(px, py, qx, qy, { color: SOFT, thickness: 2.5, layer: 1 });
        [px, py] = [qx, qy];
      }
    }
  }
  bodies.forEach(drawBody);
}

/** A tick that is played on the side says where bodies touch. The game does not change. */
function drawTouches({ physics }: PlaygroundState): void {
  for (const { at: [x, y], nx, ny } of stepPhysics(physics, 1 / 60).contacts) {
    drawCircle(x, y, 3.5, { color: TOUCH, layer: 8 });
    drawLine(x, y, x + nx * 16, y + ny * 16, { color: SPARK, thickness: 2, layer: 8 });
  }
}

type Button = { label: string; x: number; y: number; w: number; h: number; lit: boolean; press: () => void };
function buttons(vpW: number, vpH: number): Button[] {
  const top = vpH - BUTTON * 2 - 10;
  const use = (action: Action) => () => { if (back === 0) ticker.queue(action); };
  const rows: [string, boolean, () => void][][] = [
    THINGS.map((thing) => [thing, tool === thing, () => { tool = thing; }]),
    [
      ["kick", tool === "kick", () => { tool = "kick"; }], ["take", tool === "take", () => { tool = "take"; }],
      ["shoot", false, use({ type: "launch" })], ["gravity", world().state.physics.gravity.y === 0, use({ type: "gravity" })],
      ["touches", showsTouches, () => { showsTouches = !showsTouches; }], ["empty", false, use({ type: "clear" })],
    ],
  ];
  return rows.flatMap((row, i) => {
    const w = (vpW - 8) / row.length;
    return row.map(([label, lit, press], k) => ({ label, lit, press, x: 4 + k * w + 2, y: top + i * (BUTTON + 4), w: w - 4, h: BUTTON }));
  });
}

// The size of the window is not known until the first frame
const first = getViewportSize();
start(first.width, first.height - BELOW);
let sized = false;
let heldTime = false;
app.onFrame(({ dt, vpW, vpH }) => {
  const [width, height] = [vpW, vpH - BELOW];
  if (!sized || (world().tick === 0 && world().state.width !== width)) start(width, height);
  sized = true;

  const mouse = getMousePosition();
  const all = buttons(vpW, vpH);
  const strip = { x: 12, y: height + 4, w: vpW - 24, h: STRIP };
  if (isMouseButtonPressed(0)) {
    const hit = all.find(({ x, y, w, h }) => mouse.x >= x && mouse.x < x + w && mouse.y >= y && mouse.y < y + h);
    if (hit) hit.press();
    else if (mouse.y >= height) heldTime = mouse.y < height + STRIP + 6;
    else if (tool === "kick" || tool === "take") ticker.queue({ type: tool, x: mouse.x, y: mouse.y });
    else ticker.queue({ type: "spawn", thing: tool, x: mouse.x, y: mouse.y });
  }
  TOOLS.forEach((name, i) => { if (i < 8 && isKeyPressed(`${i + 1}`)) tool = name; });
  if (isKeyPressed("k")) tool = "kick";
  if (isKeyPressed("t")) tool = "take";
  if (isKeyPressed("c")) showsTouches = !showsTouches;
  if (isKeyPressed("Space")) ticker.queue({ type: "launch" });
  if (isKeyPressed("g")) ticker.queue({ type: "gravity" });
  if (isKeyPressed("r")) ticker.queue({ type: "clear" });

  // Time stands still while it is held, and goes on from what is shown
  const byKey = isKeyDown("ArrowLeft") ? 2 : isKeyDown("ArrowRight") ? -2 : 0;
  heldTime &&= isMouseButtonDown(0);
  const last = history.length - 1;
  if (heldTime) back = Math.round(Math.max(0, Math.min(1, 1 - (mouse.x - strip.x) / strip.w)) * last);
  else if (byKey !== 0) back = Math.max(0, Math.min(last, back + byKey));
  else {
    if (back > 0) [history.length, back] = [history.length - back, 0];
    ticker.advance(dt, (once) => {
      const clock = (globalThis as { performance?: { now(): number } }).performance;
      const began = clock?.now();
      commit(step(playground, world(), once));
      if (clock && began !== undefined) cost = (cost ?? 0) * 0.95 + (clock.now() - began) * 0.05;
    });
  }

  const shown = history.length - 1 - back;
  drawRoom(history[shown].state, history[Math.max(0, shown - 1)].state, back > 0 ? 1 : ticker.fraction);
  if (showsTouches) drawTouches(history[shown].state);
  sparks = sparks.filter((spark) => (spark.age += dt) < 0.25);
  for (const { x, y, size, age } of sparks) drawRing(x, y, size * (0.4 + age * 4), size * (0.5 + age * 4), { color: { ...SPARK, a: 1 - age * 4 }, layer: 7 });

  // Below the room
  drawRect(0, height, vpW, BELOW, { color: INK, layer: 20 });
  const now = strip.x + strip.w * (last === 0 ? 1 : 1 - back / last);
  drawRect(strip.x, strip.y + STRIP / 2 - 3, strip.w, 6, { color: PLATE, layer: 21 });
  drawRect(strip.x, strip.y + STRIP / 2 - 3, now - strip.x, 6, { color: back > 0 ? CHOSEN : SOFT, layer: 21 });
  drawCircle(now, strip.y + STRIP / 2, 11, { color: back > 0 ? CHOSEN : TEXT, layer: 22 });
  for (const { label, x, y, w, h, lit } of all) {
    drawRect(x, y, w, h, { color: lit ? CHOSEN : PLATE, layer: 21 });
    hud.text(label, x + w / 2, y + h / 2 - 5, { scale: Math.min(1.5, (w - 6) / (label.length * 8)), tint: lit ? INK : TEXT, align: "center", layer: 22 });
  }
  const { physics } = history[shown].state;
  const moving = physics.bodies.filter(({ kind }) => kind.type !== "fixed");
  const awake = moving.filter(({ asleep }) => !asleep).length;
  hud.text(back > 0 ? `${(back / 60).toFixed(1)} s ago. Let go to play on from here` : `${moving.length} bodies, ${awake} awake${cost === null ? "" : `, ${cost.toFixed(1)} ms a tick`}`, 12, 12, { scale: 1.5, tint: back > 0 ? CHOSEN : SOFT });
});
