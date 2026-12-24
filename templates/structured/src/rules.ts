/**
 * {{PROJECT_NAME}} - State and rules
 *
 * Every rule takes a state and returns the next one. Only this file writes state, so searching it
 * for a field name finds every rule that changes the field. It must not import rendering.
 */

import type { RuleContext } from "@arcane/runtime/sim";
import { CELLAR, ENEMIES, ITEMS } from "./content.ts";
import type { EnemyId, ItemId } from "./content.ts";

export type State = {
  hero: { hp: number; maxHp: number };
  inventory: ItemId[];
  weapon: ItemId | null;
  enemy: { id: EnemyId; hp: number };
  /** Position of the current enemy in the cellar. */
  room: number;
};

/** What the rules report. Reactions and the screen read these. */
export const events = {
  taken: { item: "string" },
  equipped: { item: "string", attack: "int" },
  damage: { target: ["hero", "enemy"], amount: "int" },
  defeated: { target: ["hero", "enemy"] },
  entered: { enemy: "string" },
} as const;
type Context = RuleContext<typeof events>;

export function newGame(): State {
  return {
    hero: { hp: 30, maxHp: 30 },
    inventory: ["dagger"],
    weapon: null,
    enemy: { id: CELLAR[0], hp: ENEMIES[CELLAR[0]].hp },
    room: 0,
  };
}

// --- Worked out from the state, so they are never out of date ---

/** The hero's attack with the weapon in hand. */
export const attackOf = ({ weapon }: State): number => 1 + (weapon ? ITEMS[weapon].attack : 0);

export function outcomeOf({ hero, enemy }: State): "playing" | "won" | "lost" {
  if (hero.hp === 0) return "lost";
  return enemy.hp === 0 ? "won" : "playing";
}

/** Who has an item: the hero, once for each copy, and every enemy that will still drop it. */
export function ownersOf({ inventory, enemy, room }: State, item: ItemId): string[] {
  const carriers = CELLAR.slice(enemy.hp > 0 ? room : room + 1).filter((id) => ENEMIES[id].loot === item);
  return [...inventory.filter((held) => held === item).map(() => "hero"), ...carriers];
}

// --- Rules ---

export function take(state: State, item: ItemId, ctx: Context): State {
  ctx.emit("taken", { item });
  return { ...state, inventory: [...state.inventory, item] };
}

export function equip(state: State, item: ItemId, ctx: Context): State {
  const next: State = { ...state, weapon: item };
  ctx.emit("equipped", { item, attack: attackOf(next) });
  return next;
}

/** Lower the HP of the hero or the enemy. All damage goes through here. */
export function hurt(state: State, target: "hero" | "enemy", amount: number, ctx: Context): State {
  const hp = Math.max(0, state[target].hp - amount);
  ctx.emit("damage", { target, amount });
  if (hp === 0) ctx.emit("defeated", { target });
  return { ...state, [target]: { ...state[target], hp } };
}

/** Bring in the next enemy, if there is one. */
export function enterNextRoom(state: State, ctx: Context): State {
  const id = CELLAR[state.room + 1];
  if (!id) return state;
  ctx.emit("entered", { enemy: id });
  return { ...state, room: state.room + 1, enemy: { id, hp: ENEMIES[id].hp } };
}
