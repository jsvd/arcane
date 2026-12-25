/**
 * {{PROJECT_NAME}} - Rendering
 *
 * Draws a state and turns events into text. It reads the game and never changes it.
 */

import { hud } from "@arcane/runtime/game";
import type { EventOf } from "@arcane/runtime/sim";
import { drawCircle, drawRect, rgb } from "@arcane/runtime/ui";
import { ENEMIES, ITEMS } from "./content.ts";
import type { EnemyId, ItemId } from "./content.ts";
import type { game } from "./game.ts";
import { attackOf, outcomeOf } from "./rules.ts";
import type { State } from "./rules.ts";

// Pre-compute colors at module scope (never call rgb() inside onFrame — causes GC freezes)
const INK = rgb(232, 240, 244);
const MUTED = rgb(157, 177, 192);
const HERO = rgb(102, 222, 209);
const ENEMY = rgb(250, 147, 132);
const FLASH = rgb(255, 255, 255);
const STEEL = rgb(200, 210, 220);
const FLOOR = rgb(48, 65, 77);

/** One line of the log. */
export function eventText(event: EventOf<typeof game>): string {
  switch (event.type) {
    case "taken": return `You find a ${ITEMS[event.item as ItemId].name}.`;
    case "equipped": return `You hold the ${ITEMS[event.item as ItemId].name}. Attack is now ${event.attack}.`;
    case "damage": return event.target === "hero" ? `You lose ${event.amount} HP.` : `You hit for ${event.amount}.`;
    case "defeated": return event.target === "hero" ? "You fall." : "The enemy falls.";
    case "entered": return `${ENEMIES[event.enemy as EnemyId].name} steps out of the dark.`;
  }
}

/** Seconds of flash left for whoever was just hit. */
export type Flash = { hero: number; enemy: number };

/** Where the circles of both are. An enemy with more HP is larger. */
export function placesOf({ enemy }: State, vpW: number, vpH: number) {
  const y = vpH * 0.45;
  const r = 30 + enemy.hp;
  return { hero: { x: vpW * 0.3, y, r: 40 }, enemy: { x: vpW * 0.7, y: y + 40 - r, r } };
}

export function renderWorld(state: State, flash: Flash, vpW: number, vpH: number): void {
  const { hero, enemy } = placesOf(state, vpW, vpH);
  const at = { screenSpace: true, layer: 10 };
  drawRect(0, hero.y + hero.r, vpW, 8, { ...at, color: FLOOR });
  drawCircle(hero.x, hero.y, hero.r, { ...at, color: flash.hero > 0 ? FLASH : HERO });
  if (state.weapon) drawRect(hero.x + 44, hero.y - 4, 12 * ITEMS[state.weapon].attack + 12, 8, { ...at, color: STEEL });
  if (state.enemy.hp > 0) drawCircle(enemy.x, enemy.y, enemy.r, { ...at, color: flash.enemy > 0 ? FLASH : ENEMY });
}

export function renderHud(state: State, log: readonly string[], vpW: number, vpH: number): void {
  const { hero, enemy, inventory, weapon } = state;
  hud.text(`HP ${hero.hp}/${hero.maxHp}   Attack ${attackOf(state)}`, 20, 20, { tint: HERO });
  hud.bar(20, 48, hero.hp / hero.maxHp, { width: 200 });
  hud.text(`${ENEMIES[enemy.id].name} ${enemy.hp} HP`, vpW * 0.6, 20, { tint: ENEMY });

  const items = inventory.map((item, i) => `${i + 1} ${ITEMS[item].name}${item === weapon ? " (held)" : ""}`);
  hud.text(["Space Attack", ...items].join("   "), 20, vpH - 64, { tint: INK });
  hud.text("S Save   L Load", 20, vpH - 32, { tint: MUTED });
  log.slice(-6).forEach((line, i) => hud.text(line, 20, vpH * 0.62 + i * 20, { tint: MUTED, scale: 1.5 }));

  const outcome = outcomeOf(state);
  if (outcome !== "playing") {
    hud.label(outcome === "won" ? "The cellar is clear" : "You died. Press R", vpW / 2, vpH * 0.2, { align: "center" });
  }
}
