import { createBranchSession, registerAgent } from "../../runtime/agent/index.ts";
import type { LiveBranch } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { isKeyPressed } from "../../runtime/rendering/index.ts";
import { drawRect, rgb } from "../../runtime/ui/index.ts";
import { STAIRS_DOWN, WALL } from "./dungeon.ts";
import { createRecorder, fork, step } from "../../runtime/sim/index.ts";
import type { BranchComparison } from "../../runtime/testing/index.ts";
import type { StepResult, World } from "../../runtime/sim/index.ts";
import { encounterEvidence } from "./encounter-manifest.ts";
import { encounter, eventText, focusLeft, reloadStep, routes, statusText } from "./encounter.ts";
import type { Action, Encounter } from "./encounter.ts";
import { encounterEnded, encounterRules, fighter } from "./encounter-rules.ts";

const ink = rgb(245, 248, 250);
const muted = rgb(206, 217, 225);
const surface = rgb(25, 36, 49);
const floor = rgb(48, 65, 77);
const wall = rgb(32, 46, 61);
const hero = rgb(170, 240, 234);
const foe = rgb(253, 200, 190);
const gold = rgb(253, 232, 185);
/** Bars are darker than text. */
const heroBar = rgb(102, 222, 209);
const goldBar = rgb(250, 205, 124);

type Route = keyof typeof routes;
/** One way through the encounter. A fork adds another, and the one it came from stays as it was. */
const newRun = (route: Route) => ({ route, game: encounter, recorder: createRecorder(encounter, { seed: 1 }), events: ["The hero enters the room."] });
let runs = [newRun("damage")];
let live = 0;
/** A branch with other rules that somebody plays, instead of the runs. */
let trial: typeof runs[number] | null = null;
const current = () => trial ?? runs[live];
const other = (route: Route): Route => (route === "damage" ? "escape" : "damage");

/** The routes differ only in their last action, so the other one can start at any turn before it. */
function forkRun() {
  const { route, recorder } = runs[live];
  const tick = Math.min(recorder.world.tick, routes[route].length - 1);
  const start = fork(encounter, recorder.recording(), tick, other(route));
  live = runs.push({ route: other(route), game: encounter, recorder: createRecorder(encounter, start), events: [`Fork at turn ${tick}.`] }) - 1;
}

function startOver(route: Route) {
  runs = [newRun(route)];
  live = 0;
}

/** Keys and agents change the live run here. */
function commit(result: StepResult<typeof encounter>): void {
  const run = current();
  run.recorder.record(result);
  run.events = result.rejected.length > 0 ? result.rejected.map(({ reason }) => reason) : result.events.map(eventText);
}

/** After a reload the run goes on from its world. Earlier turns and other branches are gone. */
function restore(world: World<Encounter>): void {
  const recorder = createRecorder(encounter, { world });
  runs = [{ route: "damage", game: encounter, recorder, events: [`Reloaded at turn ${world.tick}.`] }];
  live = 0;
  registerLive();
}

/** Compares the live run with other rules for the skeleton, for keys and for agents. */
const branches = createBranchSession<typeof encounter>({
  rules: encounterRules, policies: [fighter], ended: encounterEnded, maxSteps: 60,
  live: current,
  show(branch: LiveBranch<typeof encounter> | null) {
    trial = branch && { route: current().route, game: branch.game, recorder: branch.recorder, events: [`You play on from turn ${branch.recorder.world.tick}.`] };
    registerLive();
  },
});

const ways = Object.keys(encounterRules.sets).filter((name) => name !== "unchanged");
let way = -1;
/** A comparison that is no longer on the screen, because the run went on. */
let dismissed: typeof branches.comparison = null;

/** From this turn on, play the rest of the route and then hits to the right, with the usual rules and the next other ones. */
function compareNext() {
  way = (way + 1) % ways.length;
  const { route, recorder: { world: { tick } } } = current();
  const rest: Action[] = [...routes[route].slice(tick), { type: "move", direction: "right" }];
  branches.compare({ branches: ["unchanged", ways[way]], inputs: rest.map((action) => [action]) });
}

/** What a comparison found, for the events panel. */
function findings({ from, play, first, branches: [mine, theirs] }: BranchComparison<typeof encounter>): string[] {
  const units = first?.fields.filter(({ path }) => /\.(hp|x|y)$/.test(path)) ?? [];
  return [
    `Turn ${from.tick}, ${play.kind === "fixed" ? "same inputs" : play.policy}: ${mine.name} | ${theirs.name}`,
    first ? `First difference at turn ${first.tick}` : "No difference",
    ...units.slice(0, 2).map(({ path, values }) => `${path.replace(/^state\.game\./, "")}: ${values[0]} | ${values[1]}`),
  ];
}

/** An agent's rewind goes to the world it was registered with, so every switch needs a new one. */
function registerLive(): void {
  registerAgent({
    game: current().game, world: () => current().recorder.world, commit, restore,
    recording: () => current().recorder.recording(), evidence: encounterEvidence, branches,
  });
}
registerLive();

type Act = (...actions: Action[]) => void;
const KEYS: Readonly<Record<string, Action>> = {
  ArrowUp: { type: "move", direction: "up" }, ArrowDown: { type: "move", direction: "down" },
  ArrowLeft: { type: "move", direction: "left" }, ArrowRight: { type: "move", direction: "right" },
  e: { type: "equip" }, q: { type: "focus" },
};

/** Keys while a branch is live. The runs wait, so nothing here changes them. */
function playTrial(act: Act): void {
  const taken = ["1", "2"].findIndex(isKeyPressed);
  if (isKeyPressed("x")) branches.discard();
  else if (taken >= 0) branches.resume(branches.comparison!.branches[taken].name);
  else for (const key in KEYS) if (isKeyPressed(key)) return act(KEYS[key]);
}

function playRuns(act: Act): void {
  const taken = ["1", "2"].findIndex(isKeyPressed);
  if (isKeyPressed("c")) return compareNext();
  if (taken >= 0 && branches.comparison) return branches.resume(branches.comparison.branches[taken].name);
  if (isKeyPressed("Space")) {
    const { route, recorder: { world } } = runs[live];
    dismissed = branches.comparison;
    if (world.tick < routes[route].length) act(routes[route][world.tick]);
    return;
  }
  if (isKeyPressed("Tab")) startOver(other(runs[live].route));
  else if (isKeyPressed("r")) startOver(runs[live].route);
  else if (isKeyPressed("f")) forkRun();
  else if (isKeyPressed("b")) live = (live + 1) % runs.length;
  else if (isKeyPressed("x")) branches.discard();
  else return;
  dismissed = branches.comparison;
  registerLive();
}

const game = createGame({ background: rgb(69, 85, 101) });
game.onFrame(({ vpW, vpH }) => {
  const act = (...actions: Action[]) => commit(step(current().game, current().recorder.world, actions));
  if (trial) playTrial(act);
  else playRuns(act);
  const { route, recorder: { world } } = current();
  const comparing = !trial && branches.comparison !== dismissed ? branches.comparison : null;
  const events = comparing ? findings(comparing) : current().events;

  const scale = Math.min(vpW / 800, vpH / 600);
  const left = (vpW - 800 * scale) / 2;
  const top = (vpH - 600 * scale) / 2;
  const x = (n: number) => left + n * scale;
  const y = (n: number) => top + n * scale;
  const rect = (px: number, py: number, w: number, h: number, color: typeof ink, layer = 90) =>
    drawRect(x(px), y(py), w * scale, h * scale, { color, layer, screenSpace: true });
  const label = (value: string, px: number, py: number, tint = ink, size = 1.5) =>
    hud.text(value, x(px), y(py), { tint, scale: size * scale });

  const { tick, state } = world;
  const { dungeon, player, entities } = state.game;
  const enemy = entities.find((entity) => entity.type === "enemy" && entity.hp > 0);
  const length = routes[route].length;
  const atReload = tick === reloadStep;
  const status = statusText(state);

  label("Roguelike encounter", 24, 25, ink, 3);
  label(`${route === "damage" ? "Damage" : "Escape"} route  /  Step ${tick} of ${length}` +
    (trial ? `  /  Trying "${branches.branch}"` : runs.length > 1 ? `  /  Branch ${live + 1} of ${runs.length}` : ""), 24, 61, trial ? gold : muted);
  for (let i = 0; i < length; i++) {
    rect(24 + i * (752 / length), 88, 752 / length - 4, 3,
      i === reloadStep - 1 ? goldBar : i < tick ? heroBar : floor);
  }

  rect(24, 108, 464, 320, surface);
  const tileSize = Math.min(432 / dungeon.width, 252 / dungeon.height);
  const mapX = 256 - dungeon.width * tileSize / 2;
  const mapY = 250 - dungeon.height * tileSize / 2;
  for (let row = 0; row < dungeon.height; row++) {
    for (let col = 0; col < dungeon.width; col++) {
      const tile = dungeon.tiles[row][col];
      const px = mapX + col * tileSize;
      const py = mapY + row * tileSize;
      rect(px, py, tileSize - 1, tileSize - 1, tile === WALL ? wall : floor, 91);
      if (tile === STAIRS_DOWN && (player.pos.x !== col || player.pos.y !== row)) {
        label(">", px + tileSize * 0.34, py + tileSize * 0.25, gold, 2);
      }
    }
  }
  if (enemy) {
    label(enemy.glyph, mapX + (enemy.pos.x + 0.34) * tileSize,
      mapY + (enemy.pos.y + 0.25) * tileSize, foe, 2);
  }
  label(player.glyph, mapX + (player.pos.x + 0.34) * tileSize,
    mapY + (player.pos.y + 0.25) * tileSize, hero, 2);
  label("@ Hero", 40, 393, hero);
  label(`${enemy?.glyph ?? "s"} Skeleton`, 152, 393, foe);
  label("> Stairs", 296, 393, gold);

  rect(504, 108, 272, 320, surface);
  label(status.turn, 520, 127, muted);
  label(status.hp, 520, 161, ink, 2);
  hud.bar(x(520), y(192), player.hp / player.maxHp, {
    width: 240 * scale, height: 7 * scale, fillColor: heroBar, bgColor: floor,
  });
  label("Equipment", 520, 224, muted);
  label(status.weapon, 520, 245);
  label("Focus", 520, 283, muted);
  label(status.focus, 520, 304, focusLeft(state) > 0 ? gold : ink);
  label("Skeleton", 520, 342, muted);
  label(status.skeleton, 520, 363, foe);

  rect(24, 444, 752, 94, surface);
  label("Events", 40, 456, muted);
  events.forEach((event, i) => label(event, 40, 477 + i * 15));

  const next = trial ? undefined : routes[route][tick];
  const hint = trial ? `Rules: ${trial.game.id}`
    : comparing ? "1 or 2: play on there with these rules. X: discard both." : atReload ? "Reload checkpoint: save encounter-visual.ts to test hot reload."
    : next ? `Next action: ${next.type === "move" ? next.direction : next.type}` : "Route complete.";
  label(hint, 24, 552, atReload && !trial && !comparing ? gold : muted);
  label(trial ? "Arrows Move   E Sword   Q Focus   1 2 Other branch   X Discard" :
    "Space Step   Tab Route   R Reset   F Fork   B Next   C Compare", 24, 576);
});
