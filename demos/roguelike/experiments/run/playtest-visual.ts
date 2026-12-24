/**
 * Play the original skeleton and the proposed one from the same point, without knowing which is which.
 * node scripts/tune-enemy.mjs page builds it for phones.
 */
import { registerAgent } from "../../../../runtime/agent/index.ts";
import { createGame, hud } from "../../../../runtime/game/index.ts";
import { createInputMap, isActionPressed, setTouchControls } from "../../../../runtime/input/index.ts";
import { drawSprite, setMinViewport, uploadRgbaTexture } from "../../../../runtime/rendering/index.ts";
import { drawRect, rgb } from "../../../../runtime/ui/index.ts";
import { drawFigure } from "../../../two-storey-encounter/art.ts";
import { STAIRS_DOWN } from "../../dungeon.ts";
import { DEFAULT_ENEMY_RULES } from "../../roguelike.ts";
import type { Direction } from "../../roguelike.ts";
import { steps } from "../trial.ts";
import { brief, proposed, rooms } from "./playtest-data.ts";
import { createPlaytest } from "./playtest.ts";
import type { Letter, Tally } from "./playtest.ts";

const input = createInputMap({
  up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], wait: ["Space"],
  other: ["Tab"], retry: ["r"], here: ["h"], room: ["n"], reveal: ["v"],
});
const showButtons = (last: string) => setTouchControls(input, {
  directions: { up: "up", down: "down", left: "left", right: "right" },
  buttons: { wait: "Wait", other: "Swap A/B", retry: "Try again", here: "Start here", room: "New room", reveal: last },
});
showButtons("Reveal");
setMinViewport(360, 560);

const INK = rgb(245, 248, 250), MUTED = rgb(206, 217, 225), FLOOR = rgb(48, 65, 77), FLOOR2 = rgb(43, 59, 71), WALL = rgb(92, 108, 124);
const GOLD = rgb(250, 205, 124), RED = rgb(226, 92, 84), GREEN = rgb(102, 222, 209);
/** Text is paler than stairs and bars. */
const GOLD_TEXT = rgb(253, 232, 185), RED_TEXT = rgb(242, 162, 155), GREEN_TEXT = rgb(170, 240, 234);
const LETTERS: Record<Letter, typeof INK> = { A: rgb(255, 213, 160), B: rgb(189, 219, 255) };

const BONES = [
  "...wwwwww...", "..wwwwwwww..", "..wkkwwkkw..", "..wkkwwkkw..", "..wwwkkwww..", "...wkwkww...", "...wwwwww...", ".....ww.....",
  "..wwwwwwww..", ".w..wwww..w.", ".w.w.ww.w.w.", ".w..wwww..w.", ".w.w.ww.w.w.", ".w..wwww..w.", "..w..ww..w..", "...wwwwww...",
  "...ww..ww...", "...w....w...", "...w....w...", "...w....w...", "..ww....ww..",
];
const bones = uploadRgbaTexture("playtest skeleton", 12, BONES.length, new Uint8Array(
  BONES.flatMap((row) => [...row].flatMap((dot) => dot === "w" ? [226, 228, 214, 255] : dot === "k" ? [24, 26, 38, 255] : [0, 0, 0, 0]))));

const newTest = () => createPlaytest({ experiment: brief, original: DEFAULT_ENEMY_RULES, proposed, rooms, swapped: Math.random() < 0.5 });
let test = newTest();
let note = "";

/** An agent belongs to one recorder, so every change of version needs a new one. The public build has none. */
function register(): void {
  registerAgent({
    game: test.game, world: () => test.recorder.world, commit: test.commit, recording: () => test.recorder.recording(),
    restore: () => test.retry(), probes: { view: () => test.view, answer: () => test.answer, versionId: () => test.game.revision },
  });
}
register();

const PLAY_BOTH = "Play both. Again: show anyway";
const MENU: Record<string, () => void> = {
  other() { test.other(); note = `Version ${test.view.letter} from the same point`; },
  retry() { test.retry(); note = "The same point again"; },
  here() { test.startHere(); note = test.level.phase === "playing" ? `Both now start at turn ${test.level.turn}` : "This try is over"; },
  room() { test.nextRoom(); note = `Room ${test.view.room + 1}`; },
  reveal() {
    if (test.answer) {
      test = newTest();
      note = "New test. A and B are redrawn";
      showButtons("Reveal");
    } else if (test.ready || note === PLAY_BOTH) {
      test.reveal();
      note = "";
      showButtons("New test");
    } else note = PLAY_BOTH;
  },
};
const MOVES: readonly Direction[] = ["up", "down", "left", "right", "wait"];

/** One line that says how the try is going. */
function progress(): [string, typeof INK] {
  const { player, entities: [skeleton], phase } = test.level;
  const { met, away } = test.view;
  if (phase === "dead") return ["The skeleton killed you", RED_TEXT];
  if (phase === "won") return ["You took the stairs", GREEN_TEXT];
  if (skeleton.hp <= 0) return ["You killed the skeleton", GREEN_TEXT];
  const apart = steps(player.pos, skeleton.pos);
  if (away) return ["You got away!", GREEN_TEXT];
  return [met ? `Now get 4 steps away: ${apart}` : `Walk to the skeleton: ${apart} steps`, met ? GOLD_TEXT : INK];
}

const tallyText = (letter: Letter, { tries, met, away, lostHp }: Tally) =>
  tries === 0 ? `${letter}: not played yet` : `${letter}: away ${away} of ${met}, lost ${lostHp} HP`;

const game = createGame({ background: rgb(15, 23, 33) });
game.onFrame(({ vpW, vpH }) => {
  const pressed = Object.keys(MENU).find((name) => isActionPressed(name, input));
  if (pressed) {
    MENU[pressed]();
    register();
  }
  for (const direction of MOVES) {
    if (pressed || !isActionPressed(direction, input) || test.level.phase !== "playing") continue;
    test.act(direction);
    note = "";
  }

  drawRect(0, 0, vpW, vpH, { color: rgb(15, 23, 33), layer: 0, screenSpace: true });
  const { dungeon, player, entities: [skeleton], turn } = test.level;
  const { letter, room, tally } = test.view;
  // The floor without its border of wall, as large as fits. The texts need the rest
  const [cols, rows] = [dungeon.width - 2, dungeon.height - 2];
  const tile = Math.floor(Math.min((vpW - 20) / cols, (vpH - 370) / rows, 72));
  const left = Math.round((vpW - cols * tile) / 2);
  const width = cols * tile;
  const text = (value: string, y: number, tint = INK, scale = 1.5, x = left) => hud.text(value, x, y, { tint, scale });
  const box = (x: number, y: number, w: number, h: number, color: typeof INK, layer: number) => drawRect(x, y, w, h, { color, layer, screenSpace: true });

  text(`Version ${letter}`, 14, LETTERS[letter], 3);
  text(`Room ${room + 1}  Turn ${turn}`, 46, MUTED);

  const top = 72;
  box(left - 4, top - 4, width + 8, rows * tile + 8, WALL, 1);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      box(left + x * tile, top + y * tile, tile, tile, (x + y) % 2 ? FLOOR : FLOOR2, 2);
      if (dungeon.tiles[y + 1][x + 1] !== STAIRS_DOWN) continue;
      for (let i = 0; i < 4; i++) box(left + x * tile + 4, top + (y + 1) * tile - 6 - i * 6, tile - 8 - i * 6, 4, GOLD, 3);
    }
  }
  const feet = ({ pos }: typeof player): [number, number] => [left + (pos.x - 0.5) * tile, top + pos.y * tile - 3];
  // Whoever stands lower is in front
  for (const unit of [player, skeleton].sort((a, b) => a.pos.y - b.pos.y)) {
    if (unit.hp <= 0) continue;
    const [x, y] = feet(unit);
    if (unit === player) drawFigure("hero", x, y, { layer: 4 + unit.pos.y, screenSpace: true });
    else drawSprite({ textureId: bones, x: x - 12, y: y - BONES.length * 2, w: 24, h: BONES.length * 2, layer: 4 + unit.pos.y, screenSpace: true });
  }

  let y = top + rows * tile + 16;
  const life = (name: string, { hp, maxHp }: typeof player, fillColor: typeof INK) => {
    text(`${name} ${Math.max(0, hp)}/${maxHp}`, y, MUTED);
    hud.bar(left + 180, y + 2, Math.max(0, hp) / maxHp, { width: width - 180, height: 8, fillColor });
    y += 20;
  };
  life("You", player, GREEN);
  life("Skeleton", skeleton, RED);
  y += 6;
  const [line, tint] = progress();
  text(line, y, tint);
  text(note, y + 20, MUTED);
  y += 48;
  const lines = (all: string[], color: typeof INK) => all.forEach((each, i) => text(each, y + 48 + i * 18, color));
  const { answer } = test;
  if (!answer) {
    text(tallyText("A", tally.A), y, LETTERS.A);
    text(tallyText("B", tally.B), y + 18, LETTERS.B);
    lines(["Met it? Now walk away from it.", "Which one lets you go?", "Does it feel fair?"], MUTED);
  } else {
    const name = { original: "the original", proposed: "rests every 4th turn" };
    text(`A: ${name[answer.A]}`, y, LETTERS.A);
    text(`B: ${name[answer.B]}`, y + 18, LETTERS.B);
    lines(["1 Did you earn your escape, or", "  did it give up?", "2 Did you see a pause coming,", "  and plan a move around it?"], INK);
  }
  if (vpW >= 700) hud.text("Arrows Move  Space Wait  Tab Swap A/B  R Try again  H Start here  N New room  V Reveal", 16, vpH - 20, { scale: 1, tint: MUTED });
});
