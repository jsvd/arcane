/**
 * The same game in five looks. A button changes the look while the game goes on.
 *
 *   arcane dev demos/five-looks/five-looks.ts
 *   node runtime/browser/build.mjs demos/five-looks/five-looks.ts --out dist/looks --title "Five Looks"
 *
 * Tap a tile beside you or swipe. Tap yourself to wait. Keys: arrows, Space to wait, 1 to 5 for the looks, n for a new game.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, startOptions } from "../../runtime/game/index.ts";
import {
  getMousePosition, getTouches, isKeyPressed, isMouseButtonDown, loadSound, playSound, prefersReducedMotion, setBackgroundColor, setMinViewport, withMask,
} from "../../runtime/rendering/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { drawCircle } from "../../runtime/ui/index.ts";
import { DIRECTIONS, HERO, ROOMS, STEP, game } from "./game.ts";
import type { Direction, Happened, State } from "./game.ts";
import { isOver, smooth } from "./look.ts";
import type { Button, Look, Scene, View } from "./look.ts";
import { LOOKS } from "./looks/index.ts";
import { actionsOf } from "./ways.ts";

const start = startOptions({ look: LOOKS[0].id, room: 0, moves: "" });
const app = createGame({ autoSubsystems: false });
setMinViewport(390, 640);

const newWorld = (room: number) => createWorld(game, { seed: 1, options: { room } });
let world = newWorld(start.room);
let last: Pick<Scene, "before" | "events"> & { at: number } = { before: world.state, events: [], at: -10 };
let facing = facingAtFirst(world.state);
let look = LOOKS.find(({ id }) => id === start.look) ?? LOOKS[0];
/** The look before, which goes away around the button that was pressed. */
let old: { look: Look; at: number; x: number; y: number } | null = null;
let time = 0;

function facingAtFirst({ foes }: State): Map<number, Direction> {
  return new Map([[HERO, "up"], ...foes.map(({ id, x }): [number, Direction] => [id, x < 3 ? "right" : "left"])]);
}

/** For tests: what the screen shows now, and in which look. */
export const shown = () => ({ world, look });

function commit(result: StepResult<typeof game>): void {
  last = { before: world.state, events: result.events, at: time };
  facing = new Map(facing);
  for (const event of result.events) {
    if (event.type === "struck" || event.type === "shot" || event.type === "aimed") facing.set(event.id, event.direction);
    if (event.type !== "moved") continue;
    const was = event.id === HERO ? world.state.hero : world.state.foes.find(({ id }) => id === event.id)!;
    facing.set(event.id, DIRECTIONS.find((direction) => STEP[direction].x === event.x - was.x && STEP[direction].y === event.y - was.y)!);
  }
  world = result.world;
  sound(result.events);
}

// --- Sounds: every look has its own five ---

const SOUNDS = ["step", "hit", "hurt", "take", "end"] as const;
const sounds = new Map(LOOKS.map(({ id }) => [id, new Map(SOUNDS.map((name) => [name, loadSound(`assets/${id}-${name}.wav`)]))]));
function play(name: (typeof SOUNDS)[number], volume = 0.7): void {
  playSound(sounds.get(look.id)!.get(name)!, { volume, pitchVariation: 0.06 });
}
function sound(events: readonly Happened[]): void {
  const is = (type: Happened["type"], id?: number): boolean => events.some((event) => event.type === type && (id === undefined || ("id" in event && event.id === id)));
  if (is("moved", HERO)) play("step", 0.45);
  if (is("struck", HERO)) play("hit");
  if (is("took")) play("take");
  if (is("hurt", HERO)) play("hurt");
  if (is("won") || is("lost")) play("end");
}

// --- What the player can press ---

const NEW = "new";
/** A finger or the mouse, and what it came down on. */
let finger: { id: number; x: number; y: number; toX: number; toY: number; button: string | null } | null = null;

export function viewOf(width: number, height: number): View {
  const w = Math.min(width, Math.max(390, height * 0.62));
  const x = Math.round((width - w) / 2), y = height - 60, gap = 6;
  const wide = (w - 2 * 8 - 5 * gap) / 6;
  const buttons = [...LOOKS.map(({ id, name }) => ({ id, label: name, on: id === look.id })), { id: NEW, label: "New", on: false }]
    .map((button, i): Button => ({ ...button, held: finger?.button === button.id, x: x + 8 + i * (wide + gap), y, w: wide, h: 52 }));
  return { width, height, area: { x, y: 0, w, h: y - 6 }, buttons };
}

function go(direction: Direction): void {
  if (world.state.outcome === "playing") commit(step(game, world, [{ type: "go", direction }]));
}
/** The next room after a win, and otherwise the same one again. */
export function newGame(room = world.state.outcome === "won" ? world.state.room + 1 : world.state.room): void {
  world = newWorld(room);
  last = { before: world.state, events: [], at: time - 10 };
  facing = facingAtFirst(world.state);
}
function choose(id: string, x: number, y: number): void {
  const next = LOOKS.find((each) => each.id === id);
  if (!next) return newGame();
  if (next === look) return;
  old = { look, at: time, x, y };
  look = next;
  setBackgroundColor(look.background);
  play("take", 0.5);
}

/** Pressed at a point and lifted at another. */
function lifted({ x, y, toX, toY, button }: NonNullable<typeof finger>, view: View): void {
  if (button) {
    if (view.buttons.some((each) => each.id === button && isOver(each, toX, toY))) choose(button, toX, toY);
    return;
  }
  // The last blow has to be seen before a tap begins a new game
  if (world.state.outcome !== "playing") return time - last.at > 1.2 ? newGame() : undefined;
  const [dx, dy] = [toX - x, toY - y];
  const cell = look.cellAt(toX, toY, view);
  const here = look.placeOf(world.state.hero, view);
  if (Math.hypot(dx, dy) > 24) return go(nearest(dx, dy, view));
  const { hero } = world.state;
  if (cell && cell.x === hero.x && cell.y === hero.y) return commit(step(game, world, [{ type: "wait" }]));
  go(nearest(toX - here.x, toY - here.y, view));
}

/** The direction whose neighbour lies most that way on the screen, however the look turns the room. */
function nearest(dx: number, dy: number, view: View): Direction {
  const { hero } = world.state;
  const here = look.placeOf(hero, view);
  const fit = (direction: Direction): number => {
    const there = look.placeOf({ x: hero.x + STEP[direction].x, y: hero.y + STEP[direction].y }, view);
    const [x, y] = [there.x - here.x, there.y - here.y];
    return (x * dx + y * dy) / Math.hypot(x, y);
  };
  return DIRECTIONS.reduce((best, direction) => (fit(direction) > fit(best) ? direction : best));
}

const KEYS: Readonly<Record<string, Direction>> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left", w: "up", d: "right", s: "down", a: "left" };
const MOUSE = -1;
function readInput(view: View): void {
  for (const [key, direction] of Object.entries(KEYS)) if (isKeyPressed(key)) go(direction);
  if (isKeyPressed("Space") && world.state.outcome === "playing") commit(step(game, world, [{ type: "wait" }]));
  if (isKeyPressed("n")) newGame();
  LOOKS.forEach(({ id }, i) => { if (isKeyPressed(`${i + 1}`)) choose(id, view.buttons[i].x + view.buttons[i].w / 2, view.buttons[i].y); });

  const down = (id: number, x: number, y: number): void => { finger ??= { id, x, y, toX: x, toY: y, button: view.buttons.find((button) => isOver(button, x, y))?.id ?? null }; };
  const move = (id: number, x: number, y: number, isUp: boolean): void => {
    if (finger?.id !== id) return;
    [finger.toX, finger.toY] = [x, y];
    if (!isUp) return;
    const done = finger;
    finger = null;
    lifted(done, view);
  };
  const touches = getTouches();
  for (const { id, x, y, phase } of touches) {
    if (phase === "start") down(id, x, y);
    else move(id, x, y, phase === "end");
  }
  // A tap is also a click, and only one of the two may count
  if (touches.length) { hadTouch = 3; return; }
  if (finger && finger.id !== MOUSE) finger = null;
  if (hadTouch > 0) { hadTouch--; return; }
  const { x, y } = getMousePosition();
  if (isMouseButtonDown(0)) { down(MOUSE, x, y); move(MOUSE, x, y, false); } else move(MOUSE, x, y, true);
}
let hadTouch = 0;

// --- Every frame ---

function hintOf({ hero, outcome }: State): string {
  if (outcome !== "playing") return "";
  return hero.key ? "Take the key to the stairs" : "The key is in the chest";
}

/** Seconds in which a new look spreads. */
const SPREAD = 0.55;
function draw(view: View): void {
  const scene: Scene = { ...last, now: world.state, turn: world.tick, since: time - last.at, time, facing, hint: hintOf(world.state), calm: prefersReducedMotion(), view };
  const t = old ? (time - old.at) / SPREAD : 1;
  if (!old || t >= 1) {
    old = null;
    look.draw(scene);
    return;
  }
  const { look: before, x, y } = old;
  const hole = (): void => drawCircle(x, y, smooth(t) * Math.hypot(view.width, view.height));
  withMask(hole, () => before.draw(scene), { invert: true });
  withMask(hole, () => look.draw(scene));
}

setBackgroundColor(look.background);
for (const action of actionsOf(start.moves)) commit(step(game, world, [action]));

app.onFrame(({ dt, viewport }) => {
  time += Math.min(dt, 0.1);
  readInput(viewOf(viewport.width, viewport.height));
  draw(viewOf(viewport.width, viewport.height));
});

registerAgent({ name: "Five looks", game, world: () => world, commit, probes: { look: () => look.id, since: () => time - last.at } });
