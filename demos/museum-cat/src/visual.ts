/**
 * The window: reads keys and fingers, runs the rules at 60 ticks a second, shows menu and room, and saves.
 * Holds the world that is played and the page that is shown. What the menus offer is in `menu.ts`.
 */
import { registerAgent } from "../../../runtime/agent/index.ts";
import { createGame } from "../../../runtime/game/index.ts";
import { getMousePosition, getTouches, isLeaving, isMouseButtonDown, isMouseButtonPressed, prefersReducedMotion, setCamera, setMinViewport } from "../../../runtime/rendering/index.ts";
import { createRecorder, createTicker, createWorld, step } from "../../../runtime/sim/index.ts";
import type { StepResult } from "../../../runtime/sim/index.ts";
import { getCameraShakeOffset } from "../../../runtime/tweening/index.ts";
import { catOnScreen, easeLean, leanOf, nearerFor } from "./attention.ts";
import { cameraOf, glide, seenIn } from "./camera.ts";
import type { Camera } from "./camera.ts";
import { createMenuReader, heldActions, isPadUsed, pressedActions, readHands } from "./controls.ts";
import type { Action, Hands } from "./controls.ts";
import { deviceNow, noteDevice } from "./device.ts";
import { createEffects, noteEvents, updateEffects } from "./effects.ts";
import { runs } from "./evidence.ts";
import { game } from "./game.ts";
import { drawBeyond, drawCaught, drawCircleOfNight, drawKeys, drawRoomName, drawTopLine, drawTouch, KNOWN } from "./hud.ts";
import { menuLayout, neighbour, pauseButton, roomArea, roomBeside, scaleValue, touchLayout } from "./layout.ts";
import type { Page, Size } from "./layout.ts";
import { levelOf } from "./level.ts";
import type { Point } from "./level.ts";
import { back, change, choose, firstShell, itemsOf, open } from "./menu.ts";
import type { Facts, Step } from "./menu.ts";
import { holds, loadLetters, NIGHT } from "./pen.ts";
import type { Box } from "./pen.ts";
import { loadPictures } from "./pictures.ts";
import { newProgress, nextRoom, SOUND, withWin } from "./progress.ts";
import type { Practice, Progress } from "./progress.ts";
import { loadLights } from "./relight.ts";
import { drawMuseum, roomBounds } from "./render.ts";
import type { Stage } from "./render.ts";
import { createSaves } from "./saves.ts";
import { drawMenu, LEAVE, titlePicture } from "./screens.ts";
import { drawLanding, drawPointers } from "./signs.ts";
import type { Ears } from "./ears.ts";
import { createMusic, moodOf, updateMusic } from "./music.ts";
import { createHearing, loadSounds, setLoudness, soundsOf, uiSound } from "./sounds.ts";
import { distance } from "./state.ts";
import { follow, stickOf, touched } from "./touch.ts";
import type { Finger } from "./touch.ts";

const app = createGame({ background: NIGHT });
// A phone shows the game in its own pixels, so that letters and buttons have the size that they have on a page.
setMinViewport(320, 320);
loadPictures();
loadLetters();
loadSounds();
loadLights();

// --- What is kept ---

const saves = createSaves();
let progress: Progress = saves.loadProgress() ?? newProgress(prefersReducedMotion());
setLoudness(progress.sound, progress.music);
function keep(next: Progress): void {
  progress = next;
  setLoudness(progress.sound, progress.music);
  saves.saveProgress(progress);
}

const left = saves.loadVisit();
const ticker = createTicker(game);
let recorder = left ? createRecorder(game, { world: left }) : createRecorder(game, { seed: 1, options: { level: nextRoom(progress) } });
let world = recorder.world;
let before = world;
/** Whether the player is in the middle of the room, and would like to go on there. */
let playing = left !== null;
let shell = firstShell(playing);
/** Why the cat was caught, for the label. A save does not know it. */
let why: "seen" | "touched" | null = null;

const newStage = (): Stage => ({ effects: createEffects(), walked: new Map(), bright: new Map(), faded: new Map(), rooms: new Map(), time: 0 });
let stage = newStage();
let hearing = createHearing();
const music = createMusic();
let practice: Practice = progress.practice;

/** At every pause, and when the player goes away. */
function saveRoom(): void {
  if (playing) saves.saveVisit(world);
  if (practice !== progress.practice) keep({ ...progress, practice });
}

// --- The world ---

/** Where the player listens: the cat, in the middle of what the window shows. */
function ears(): Ears {
  const { cat } = world.state;
  if (camera) return { cat, x0: camera.x, x1: camera.x + glassWidth / camera.zoom };
  const { x0, x1 } = roomBounds(levelOf(world.state));
  return { cat, x0, x1 };
}

/** The only place where the world changes, for the player and for agents. */
function commit(result: StepResult<typeof game>): void {
  before = world;
  world = result.world;
  recorder.record(result);
  noteEvents(stage.effects, result.events);
  if (result.events.some(({ type }) => type === "entered" || type === "restarted")) hearing = createHearing();
  soundsOf(hearing, result.events, before.state, world.state, ears());
  const { cat, level, tries } = world.state;
  const learn = (what: keyof Practice): void => { if (practice[what] < KNOWN[what]) practice = { ...practice, [what]: practice[what] + 1 }; };
  if (cat.pace !== "still") learn(cat.pace);
  for (const event of result.events) {
    if (event.type === "patted") learn("paw");
    if (event.type === "landed") learn("jump");
    if (event.type === "noise" && event.what === "meow") learn("meow");
    if (event.type === "caught") why = event.why;
    if (event.type === "entered") {
      // From the menu, or from a tool that wants to see a room.
      playing = true;
      stage = newStage();
      camera = null;
      if (shell.page !== "play") shell = open(shell, "play", facts());
    }
    if (event.type === "won") {
      const { progress: next, record, finished } = withWin({ ...progress, practice }, level, event.ticks, tries);
      keep(next);
      shell = { ...shell, record, finished };
      playing = false;
      saves.forgetVisit();
    }
  }
}

/** Goes to a level at once, for tests and tools. */
export const startLevel = (level: string): void => commit(step(game, world, [{ type: "enter", level }]));
export const currentWorld = (): typeof world => world;
export const currentShell = (): typeof shell => shell;
export const currentProgress = (): Progress => progress;
registerAgent({
  game, world: () => world, commit,
  recording: () => recorder.recording(),
  restore: (restored) => { world = before = restored; recorder = createRecorder(game, { world: restored }); },
  evidence: () => ({ runs: runs() }),
});

const facts = (): Facts => ({ progress, level: world.state.level, playing });

// --- Hands ---

let fingers: readonly Finger[] = [];
/** Seconds since a finger was on the glass. A browser also makes a mouse of it, a moment later. */
let sinceTouch = 9;
let mouse: Point = { x: -1, y: -1 };
const readMenu = createMenuReader();

/** A jump that is asked for just before the cat lands happens when it does. Ticks for which that wish still counts. */
const EARLY = 9;
let jumpWish = 0;
/** What the player holds in this tick, and the jump if the cat is ready for it. */
function wishes(hands: Hands): Action[] {
  const actions = heldActions(world.state, hands);
  if (jumpWish > 0 && jumpWish-- && world.state.phase === "playing" && !world.state.cat.jump) {
    jumpWish = 0;
    actions.push({ type: "jump" });
  }
  return actions;
}

/** Ticks after a win until the label comes: long enough to see the cat asleep. */
const LABEL = 62;

function goTo(page: Page | "play"): void {
  shell = open(shell, page, facts());
  if (page === "pause") saveRoom();
}

// --- One frame of each kind ---

function play(dt: number, hands: Hands, mouseClick: Point | null, size: Size): void {
  readMenu(dt, "play"); // So that it knows what is held already when a page opens.
  const clicked = mouseClick !== null && distance(pauseButton(size), mouseClick) < pauseButton(size).r * 1.3;
  if (world.state.phase !== "won" && (hands.pressed.pause || clicked || isLeaving())) {
    uiSound("back");
    return goTo("pause");
  }
  for (const action of pressedActions(world.state, hands)) {
    if (action.type === "jump") jumpWish = EARLY;
    else ticker.queue(action);
  }
  ticker.advance(dt, (once) => commit(step(game, world, [...wishes(hands), ...once])));
  if (world.state.phase === "won" && world.state.after >= LABEL) { goTo("won"); uiSound("label"); }
}

/** The title page plays the next room by itself: the cat sleeps, and the guard walks his round. */
const idle = { ticker: createTicker(game), stage: newStage(), world: createWorld(game, { seed: 2, options: { level: nextRoom(progress) } }), before: world };
idle.before = idle.world;
/** Seconds since "Play" was chosen on the title page, and what happens when the vase has fallen. */
let leaving: { time: number; then: () => void } | null = null;
let pressedItem: number | null = null;

function take({ shell: next, wish }: Step): void {
  const from = shell.page;
  const go = (): void => {
    if (next.page !== shell.page && next.page === "pause") saveRoom();
    shell = next;
    if (wish?.type === "progress") keep(wish.progress);
    if (wish?.type === "enter") startLevel(wish.level);
  };
  if (from === "title" && wish?.type === "enter" && !progress.lessMotion) {
    uiSound("fall");
    leaving = { time: 0, then: go };
  } else go();
}

function menu(dt: number, click: Point | null, hover: Point | null, size: Size): void {
  if (world.state.phase === "won") ticker.advance(dt, () => commit(step(game, world, [])));
  if (shell.page === "title") {
    if (idle.world.state.level !== nextRoom(progress)) idle.before = idle.world = createWorld(game, { seed: 2, options: { level: nextRoom(progress) } });
    idle.ticker.advance(dt, () => { idle.before = idle.world; idle.world = step(game, idle.world, []).world; });
  }
  const input = readMenu(dt, shell.page);
  if (leaving) {
    leaving.time += dt;
    if (leaving.time < LEAVE && !input.choose) return;
    const { then } = leaving;
    leaving = null;
    return then();
  }
  const items = itemsOf(shell, facts()), { items: boxes } = menuLayout(shell.page as Page, items.length, size);
  const at = (point: Point): number => boxes.findIndex((box) => holds(box, point));
  const mark = (index: number): void => { if (index >= 0 && index !== shell.focus) { shell = { ...shell, focus: index }; uiSound("move"); } };
  const pick = (index: number, point?: Point): void => {
    const item = items[index];
    if (!item) return;
    uiSound(item.kind === "back" || item.id === "back" ? "back" : "choose");
    if (item.kind === "scale" && point) return take(change({ ...shell, focus: index }, scaleValue(boxes[index], point.x, SOUND.most) - item.value!, facts()));
    take(choose(shell, index, facts()));
  };

  pressedItem = null;
  for (const finger of fingers) {
    if (finger.phase === "start") mark(at(finger));
    if (at(finger) < 0 || at(finger) !== at(finger.from) || finger.on !== "menu") continue;
    if (finger.phase === "end") return pick(at(finger), finger);
    pressedItem = at(finger);
  }
  if (hover) { mark(at(hover)); if (isMouseButtonDown(0)) pressedItem = at(hover); }
  if (click && at(click) >= 0) return pick(at(click), click);

  if (input.dx !== 0 || input.dy !== 0) {
    const { kind } = items[shell.focus];
    if (input.dx !== 0 && (kind === "scale" || kind === "switch")) { take(change(shell, input.dx, facts())); uiSound("move"); }
    else mark(neighbour(boxes, shell.focus, input.dx, input.dy));
  }
  if (input.choose) return pick(shell.focus);
  if (input.again && shell.page === "won") return pick(items.findIndex(({ id }) => id === "again"));
  if (input.back || (input.resume && shell.page === "pause")) { if (shell.page !== "title") uiSound("back"); take(back(shell, facts())); }
}

// --- Drawing ---

let camera: Camera | null = null;
let glassWidth = 0;
/** How far it looks past the cat now, see attention.ts. */
let lean: Point = { x: 0, y: 0 };

function drawRoom(dt: number, hands: Hands, size: Size): void {
  const { state } = world, device = deviceNow(), touch = device === "touch";
  const won = shell.page === "won";
  const area = won ? roomBeside(size, menuLayout("won", 3, size).panel!) : roomArea(size, touch);
  const cat = catOnScreen(state.cat);
  const seen = camera?.zoom ?? 1;
  // For whoever wants less motion, the camera has nothing in mind but the cat.
  lean = progress.lessMotion ? { x: 0, y: 0 } : easeLean(lean, leanOf(state, { w: area.w / seen, h: area.h / seen }), dt);
  const focus = { x: cat.x + lean.x, y: cat.y + lean.y }, nearer = progress.lessMotion ? 1 : nearerFor(state);
  const wanted = cameraOf(roomBounds(levelOf(state)), focus, area, { phone: touch, all: won || (state.cat.asleep && touch && size.height > size.width), nearer });
  camera = camera === null || progress.lessMotion ? wanted : glide(camera, wanted, dt, size);
  const shake = progress.lessMotion ? { x: 0, y: 0 } : getCameraShakeOffset();
  setCamera(camera.x + shake.x, camera.y + shake.y, camera.zoom);

  // Behind a menu, the room waits as it was.
  const live = shell.page === "play" || shell.page === "won";
  drawMuseum(stage, before, world, live ? ticker.fraction : 1, live ? dt : 0, seenIn(camera, area));
  drawCircleOfNight(state, { x: (cat.x - camera.x) * camera.zoom, y: (cat.y - camera.y) * camera.zoom }, size, progress.lessMotion);
  if (!live) return;
  drawTopLine(state, size);
  if (shell.page !== "play") return;
  drawLanding(state, stage.time, 7, touch || practice.jump >= KNOWN.jump ? null : device === "pad" ? "A" : "Space");
  drawPointers(state, stage.time, 9, device);
  drawBeyond(state, camera, area);
  drawRoomName(state, size);
  drawKeys(state, practice, size, device);
  if (touch) { const layout = touchLayout(size); drawTouch(state, layout, stickOf(layout, fingers), hands, practice); }
  drawCaught(state, why, size);
}

function drawTitleRoom(dt: number, area: Box): void {
  const { state } = idle.world, room = roomBounds(levelOf(state));
  const zoom = Math.min(area.w / (room.x1 - room.x0), area.h / (room.y1 - room.y0));
  const x = (room.x0 + room.x1) / 2 - (area.x + area.w / 2) / zoom, y = (room.y0 + room.y1) / 2 - (area.y + area.h / 2) / zoom;
  setCamera(x, y, zoom);
  drawMuseum(idle.stage, idle.before, idle.world, idle.ticker.fraction, dt, room);
}

let time = 0;
app.onFrame(({ dt, vpW, vpH }) => {
  const size: Size = { width: vpW, height: vpH };
  glassWidth = vpW;
  const device = noteDevice(isPadUsed());
  if (!progress.lessMotion) time += dt;

  const layout = touchLayout(size), inRoom = shell.page === "play";
  fingers = follow(fingers, getTouches(), (at) => (inRoom ? touched(layout, size, at) : "menu"));
  sinceTouch = fingers.length > 0 ? 0 : sinceTouch + dt;
  const now = getMousePosition(), moved = now.x !== mouse.x || now.y !== mouse.y;
  mouse = { x: now.x, y: now.y };
  const byMouse = sinceTouch > 0.8, click = byMouse && isMouseButtonPressed(0) ? mouse : null;

  const hands = readHands(stickOf(layout, fingers), fingers);
  if (inRoom) play(dt, hands, click, size);
  else menu(dt, click, byMouse && (moved || isMouseButtonDown(0)) ? mouse : null, size);
  // Behind the menu of a room it is quiet: the night waits too.
  updateMusic(music, dt, shell.page === "play" || shell.page === "won" ? moodOf(world.state) : playing ? { kind: "hush" } : { kind: "night" });
  updateEffects(stage.effects, inRoom || shell.page === "won" ? dt : 0);

  if (shell.page === "play" || shell.page === "won" || shell.page === "pause" || shell.page === "options") drawRoom(dt, hands, size);
  if (shell.page === "play") return;
  const items = itemsOf(shell, facts()), places = menuLayout(shell.page, items.length, size);
  if (shell.page === "title") drawTitleRoom(dt, titlePicture(places));
  drawMenu({ shell, items, layout: places, size, device, progress, state: world.state, time, leaving: leaving?.time ?? null, pressed: pressedItem });
});
