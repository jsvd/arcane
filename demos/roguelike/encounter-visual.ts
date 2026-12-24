import { createGame, hud } from "../../runtime/game/index.ts";
import { isKeyPressed } from "../../runtime/rendering/index.ts";
import { drawRect, rgb } from "../../runtime/ui/index.ts";
import { STAIRS_DOWN, WALL } from "./dungeon.ts";
import { step } from "../../runtime/sim/index.ts";
import { attackOf, createEncounter, encounter, eventText, focusLeft, reloadStep, routes } from "./encounter.ts";

const ink = rgb(232, 240, 244);
const muted = rgb(157, 177, 192);
const surface = rgb(25, 36, 49);
const floor = rgb(48, 65, 77);
const wall = rgb(32, 46, 61);
const hero = rgb(102, 222, 209);
const foe = rgb(250, 147, 132);
const gold = rgb(250, 205, 124);

let route: keyof typeof routes = "damage";
let world = createEncounter();
let events: string[] = [];

function reset() {
  world = createEncounter();
  events = [];
}

const game = createGame({ background: rgb(15, 23, 33) });
game.onFrame(({ vpW, vpH }) => {
  if (isKeyPressed("Tab")) {
    route = route === "damage" ? "escape" : "damage";
    reset();
  } else if (isKeyPressed("r")) {
    reset();
  } else if (isKeyPressed("Space") && world.tick < routes[route].length) {
    const result = step(encounter, world, [routes[route][world.tick]]);
    world = result.world;
    events = result.events.map(eventText);
  }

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
  const { dungeon, player, entities, phase, turn } = state.game;
  const enemy = entities.find((entity) => entity.type === "enemy" && entity.hp > 0);
  const length = routes[route].length;
  const atReload = tick === reloadStep;
  const effectTurns = focusLeft(state);

  label("Roguelike encounter", 24, 25, ink, 3);
  label(`${route === "damage" ? "Damage" : "Escape"} route  /  Step ${tick} of ${length}`, 24, 61, muted);
  for (let i = 0; i < length; i++) {
    rect(24 + i * (752 / length), 88, 752 / length - 4, 3,
      i === reloadStep - 1 ? gold : i < tick ? hero : floor);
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
  label(`Turn ${turn} / ${phase === "won" ? "Escaped" : phase === "dead" ? "Defeated" : "Playing"}`, 520, 127, muted);
  label(`HP ${player.hp}/${player.maxHp}`, 520, 161, ink, 2);
  hud.bar(x(520), y(192), player.hp / player.maxHp, {
    width: 240 * scale, height: 7 * scale, fillColor: hero, bgColor: floor,
  });
  label("Equipment", 520, 224, muted);
  label(`${state.equipment}  /  ATK ${attackOf(state)}`, 520, 245);
  label("Focus", 520, 283, muted);
  label(effectTurns > 0 ? `${effectTurns} ${effectTurns === 1 ? "turn" : "turns"} remaining` : "Inactive",
    520, 304, effectTurns > 0 ? gold : ink);
  label("Skeleton", 520, 342, muted);
  label(enemy ? `${enemy.hp}/${enemy.maxHp} HP` : "Defeated", 520, 363, foe);

  rect(24, 444, 752, 94, surface);
  label("Events", 40, 456, muted);
  const lines = events.length ? events : ["The hero enters the room."];
  lines.forEach((event, i) => label(event, 40, 477 + i * 15));

  const next = routes[route][tick];
  const hint = atReload ? "Reload checkpoint: save encounter-visual.ts to test hot reload."
    : next ? `Next action: ${next.type === "move" ? next.direction : next.type}` : "Route complete.";
  label(hint, 24, 552, atReload ? gold : muted);
  label("Space  Step       Tab  Switch route       R  Reset", 24, 576);
});
