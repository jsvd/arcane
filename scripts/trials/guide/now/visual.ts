import { registerAgent } from "@arcane/runtime/agent";
import { createGame, hud } from "@arcane/runtime/game";
import { isKeyPressed } from "@arcane/runtime/rendering";
import { createRecorder, step } from "@arcane/runtime/sim";
import type { ActionOf, StepResult } from "@arcane/runtime/sim";
import { drawRect, rgb } from "@arcane/runtime/ui";
import { STAIRS_DOWN, WALL } from "./dungeon.ts";
import { statusText } from "./encounter.ts";
import { evidence } from "./evidence.ts";
import { hardEncounter } from "./modules/game.ts";

type Action = ActionOf<typeof hardEncounter>;

const FLOOR_COLOR = rgb(48, 65, 77);
const WALL_COLOR = rgb(32, 46, 61);
const HERO = rgb(102, 222, 209);
const FOE = rgb(250, 147, 132);
const GOLD = rgb(250, 205, 124);
const TILE = 40;

const KEYS: Readonly<Record<string, Action>> = {
  ArrowUp: { type: "move", direction: "up" }, ArrowDown: { type: "move", direction: "down" },
  ArrowLeft: { type: "move", direction: "left" }, ArrowRight: { type: "move", direction: "right" },
  e: { type: "equip" }, q: { type: "focus" }, d: { type: "drink" },
};

const app = createGame({ background: rgb(15, 23, 33) });
let recorder = createRecorder(hardEncounter, { seed: 1 });
let refused = "";

/** The only place where the live world changes. */
function commit(result: StepResult<typeof hardEncounter>): void {
  recorder.record(result);
  refused = result.rejected[0]?.reason ?? "";
}

registerAgent({
  game: hardEncounter, world: () => recorder.world, commit, recording: () => recorder.recording(), evidence,
  restore: (world) => { recorder = createRecorder(hardEncounter, { world }); },
});

app.onFrame(() => {
  for (const key in KEYS) if (isKeyPressed(key)) commit(step(hardEncounter, recorder.world, [KEYS[key]]));
  if (isKeyPressed("r")) recorder = createRecorder(hardEncounter, { seed: 1 });

  const { state } = recorder.world;
  const { dungeon, player, entities } = state.game;
  dungeon.tiles.forEach((row, y) => row.forEach((tile, x) =>
    drawRect(20 + x * TILE, 120 + y * TILE, TILE - 1, TILE - 1,
      { color: tile === WALL ? WALL_COLOR : tile === STAIRS_DOWN ? GOLD : FLOOR_COLOR, screenSpace: true })));
  for (const unit of [player, ...entities]) {
    if (unit.hp > 0) hud.text(unit.glyph, 30 + unit.pos.x * TILE, 130 + unit.pos.y * TILE, { tint: unit === player ? HERO : FOE, scale: 2 });
  }
  const { turn, hp, weapon, focus, skeleton } = statusText(state);
  hud.text(`${turn}   ${hp}   ${weapon}   Focus ${focus}   Skeleton ${skeleton}`, 20, 20, { tint: HERO });
  hud.text(`Armor ${state.armor.points}   Poison ${state.poison.turns}   Antidotes ${state.poison.antidotes}   ${refused}`, 20, 50, { tint: GOLD });
  hud.text("Arrows Move   E Sword   Q Focus   D Drink   R Restart", 20, 430, { tint: HERO });
});
