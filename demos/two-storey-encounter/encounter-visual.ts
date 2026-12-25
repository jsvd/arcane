/**
 * The gatehouse in a window. Player, agent and tests use the same rules, the same `step` and the same `commit`.
 * The arrow keys follow the edges of the tiles. A click walks one step towards a spot, or acts on what is there.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { createInputMap, isActionPressed, setTouchControls } from "../../runtime/input/index.ts";
import { createFileStorage } from "../../runtime/persistence/index.ts";
import { followTarget, getCamera, getMouseWorldPosition, isMouseButtonPressed, setMinViewport } from "../../runtime/rendering/index.ts";
import { checked, createRecorder, step } from "../../runtime/sim/index.ts";
import type { EventOf, StepResult } from "../../runtime/sim/index.ts";
import { findSpacePath, legalSteps, spaceToPixels, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import { drawRect, rgb } from "../../runtime/ui/index.ts";
import { BAT_HP, encounter as rules, GUARD_HP, HERO_HP, MOVERS, others, same } from "./encounter.ts";
import { evidence, wornText } from "./evidence.ts";
import { drawEncounter, openView, pointedAt, VIEW } from "./encounter-view.ts";
import type { Light } from "./encounter-view.ts";
import { gatehouse } from "./level.ts";
import type { Action } from "./routes.ts";
import { openSaves, saveRules } from "./saves.ts";

/** Every step also checks the invariants, because this game is a test. */
const encounter = checked(rules);
const input = createInputMap({
  right: ["ArrowRight", "GamepadDPadRight"], down: ["ArrowDown", "GamepadDPadDown"], left: ["ArrowLeft", "GamepadDPadLeft"], up: ["ArrowUp", "GamepadDPadUp"],
  guard: ["a", "GamepadX"], bat: ["b", "GamepadY"], steal: ["e", "GamepadA"], leave: ["g", "GamepadB"],
  sword: ["1", "GamepadLB"], shield: ["2", "GamepadRB"], smash: ["x", "GamepadRT"], wait: ["Space", "GamepadLT"],
  floor: ["Tab", "GamepadSelect"], light: ["t", "GamepadLS"], mist: ["m", "GamepadRS"], save: ["s"], load: ["l"], restart: ["r", "GamepadStart"],
});
setTouchControls(input, {
  directions: { left: "left", right: "right", up: "up", down: "down" },
  buttons: {
    guard: "Hit guard", bat: "Hit bat", steal: "Take key", leave: "Leave", sword: "Sword", shield: "Shield", smash: "Smash", wait: "Wait",
    floor: "Floor", light: "Light", mist: "Mist", save: "Save", load: "Load", restart: "Restart",
  },
});
// As much as the building and the texts need
setMinViewport(640, 560);

const WALKS = [["right", 1, 0], ["down", 0, 1], ["left", -1, 0], ["up", 0, -1]] as const;
const ACTIONS: [string, Action][] = [
  ["wait", { type: "wait" }], ["guard", { type: "attack", target: "guard" }], ["bat", { type: "attack", target: "bat" }], ["steal", { type: "steal" }],
  ["smash", { type: "smash" }], ["leave", { type: "leave" }], ["sword", { type: "equip", item: "sword" }], ["shield", { type: "equip", item: "shield" }],
];
const GRAY = rgb(213, 221, 229);
const FLOORS = ["auto", "ground", "upper"] as const;
const LIGHTS: readonly Light[] = ["off", "rays", "floors"];
const START = "The gate is locked. The guard upstairs has the key";

let recorder = createRecorder(encounter, { seed: 1 });
let floor = 0;
let light = 0;
let mist = false;
let log = [START];
const saves = openSaves(createFileStorage());

function eventText(event: EventOf<typeof rules>): string {
  switch (event.type) {
    case "struck": return event.damage === 0 ? "The shield stops the bat" : event.target === "hero" ? `The hero loses ${event.damage} HP` : `The ${event.target} loses ${event.damage} HP`;
    case "fell": return "The floor breaks and the guard falls";
    case "died": return `The ${event.who} is dead`;
    case "took": return `The ${event.who} has the key`;
    case "escaped": return "The gate opens";
  }
}

const commit = (result: StepResult<typeof encounter>): void => {
  recorder.record(result);
  log.push(...result.events.map(eventText), ...result.rejected.map(({ reason }) => reason));
};
const act = (action: Action): void => commit(step(encounter, recorder.world, [action]));

registerAgent({
  game: encounter, world: () => recorder.world, commit, recording: () => recorder.recording(), evidence, saves: saveRules,
  restore: (world) => { recorder = createRecorder(encounter, { world }); },
  probes: { pointed: () => pointed().target, camera: getCamera, log: () => log.slice(-3) },
});

/** What the mouse is over, and the hero's way to it. */
function pointed() {
  const { state } = recorder.world;
  const mouse = getMouseWorldPosition();
  const target = pointedAt(state, openView(state, FLOORS[floor]), mouse.x, mouse.y);
  const goal = typeof target === "object" ? target : null;
  return { target, path: goal ? findSpacePath(state.space, MOVERS.hero, state.hero.at, goal, { obstacles: others(state, "hero") }).path : [] };
}

/** What a click does: hit an enemy or rob the guard, use the gate or wait on the own tile, else walk. */
function click(): void {
  const { state } = recorder.world;
  const { target, path } = pointed();
  if (target === "guard") act(state.guard.dazed && state.key === "guard" ? { type: "steal" } : { type: "attack", target });
  else if (target === "bat") act({ type: "attack", target });
  else if (target === "hero" || (target && same(target, state.hero.at))) act(same(state.hero.at, gatehouse.places.gate) ? { type: "leave" } : { type: "wait" });
  else if (path.length > 1) act({ type: "walk", ...path[1] });
  else if (target) log.push(`No way to "${target.surface}" at (${target.gx}, ${target.gy})`);
}

const game = createGame({ background: rgb(69, 85, 101) });
game.onFrame(({ vpW, vpH }) => {
  const middle = spaceToPixels(2.5 * T, 2.5 * T, 1.75 * T, VIEW);
  followTarget(middle.x, middle.y, 1.8);

  if (isActionPressed("restart", input)) {
    recorder = createRecorder(encounter, { seed: 1 });
    log = [START];
  } else if (isActionPressed("save", input)) {
    const saved = saves.save(recorder.world);
    log.push(saved.ok ? "Saved" : saved.message);
  } else if (isActionPressed("load", input)) {
    const loaded = saves.load();
    if (loaded.ok) recorder = createRecorder(encounter, { world: loaded.state });
    log.push(loaded.ok ? "Loaded" : loaded.message);
  } else if (isActionPressed("floor", input)) floor = (floor + 1) % FLOORS.length;
  else if (isActionPressed("light", input)) light = (light + 1) % LIGHTS.length;
  else if (isActionPressed("mist", input)) mist = !mist;
  else if (isMouseButtonPressed(0)) click();
  for (const [name, action] of ACTIONS) if (isActionPressed(name, input)) act(action);
  for (const [name, dx, dy] of WALKS) {
    if (!isActionPressed(name, input)) continue;
    const { space, hero: { at } } = recorder.world.state;
    const to = legalSteps(space, MOVERS.hero, at).find(({ gx, gy }) => gx === at.gx + dx && gy === at.gy + dy);
    if (to) act({ type: "walk", ...to });
  }

  const { state } = recorder.world;
  const lit = drawEncounter(state, { floor: FLOORS[floor], light: LIGHTS[light], mist, path: state.phase === "playing" ? pointed().path.slice(1) : [] });
  const title = { playing: "Get the key and leave through the gate", escaped: "You are out", dead: "The hero is dead" };
  hud.text(title[state.phase], 16, 16);
  hud.bar(16, 46, state.hero.hp / HERO_HP);
  hud.text(`Hero ${state.hero.hp}/${HERO_HP}  ${wornText(state)}`, 108, 46, { scale: 1.5 });
  hud.bar(16, 68, state.guard.hp / GUARD_HP, { fillColor: rgb(226, 92, 84) });
  hud.text(`Guard ${state.guard.hp}/${GUARD_HP}${state.guard.dazed ? "  dazed" : state.guard.seen ? "  sees you" : ""}`, 108, 68, { scale: 1.5 });
  hud.bar(16, 90, state.bat.hp / BAT_HP, { fillColor: rgb(150, 120, 214) });
  hud.text(`Bat ${state.bat.hp}/${BAT_HP}${state.bat.rest ? "  rests" : ""}`, 108, 90, { scale: 1.5 });
  // One below the other, because the key of the guard hangs beside them on a narrow screen
  hud.text(`T Light: ${lit?.shadows ?? "off"}`, 16, 112, { scale: 1.25, tint: GRAY });
  hud.text(`M Mist: ${mist ? "on" : "off"}`, 16, 128, { scale: 1.25, tint: GRAY });
  // At the lower edge, whatever the shape of the window
  const hasHelp = vpW >= 760; // On a narrow screen the lines would be cut off, and the buttons say the same
  const bottom = hasHelp ? vpH : vpH + 44;
  drawRect(0, bottom - 112, vpW, 112, { color: { r: 0.03, g: 0.05, b: 0.08, a: 0.8 }, screenSpace: true, layer: 90 });
  log.slice(-3).forEach((line, i) => hud.text(line, 16, bottom - 106 + i * 18, { scale: 1.5 }));
  if (!hasHelp) return;
  hud.text("Arrows, click Walk   A, B, click Attack   E, click Take the key   G Leave", 16, vpH - 44, { scale: 1.25, tint: GRAY });
  hud.text(`X Smash   1 Sword   2 Shield   Space Wait   Tab Floor: ${FLOORS[floor]}   S Save   L Load   R Restart`, 16, vpH - 26, { scale: 1, tint: GRAY });
});
