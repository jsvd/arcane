/**
 * {{PROJECT_NAME}} - The game
 *
 * Everything that can happen, in one place: the actions a player or agent can take, the systems
 * that run after them, and the reactions to events. The rules themselves are in rules.ts.
 */

import { defineGame } from "@arcane/runtime/sim";
import { ENEMIES, ITEM_IDS } from "./content.ts";
import { attackOf, enterNextRoom, equip, events, hurt, newGame, outcomeOf, take } from "./rules.ts";
import type { State } from "./rules.ts";

const playing = (state: State) => outcomeOf(state) === "playing" || "The game is over";

export const game = defineGame({
  id: "{{PROJECT_NAME}}",
  revision: 1,
  turnBased: true,
  events,
  setup: newGame,

  actions: {
    equip: {
      description: "Spend a turn to hold an item from the inventory",
      args: { item: ITEM_IDS },
      available(state, { item }) {
        if (!state.inventory.includes(item)) return `There is no ${item} in the inventory`;
        if (state.weapon === item) return `The ${item} is already in hand`;
        return playing(state);
      },
      run: (state, { item }, ctx) => equip(state, item, ctx),
    },
    attack: {
      description: "Hit the enemy with the weapon in hand",
      available: playing,
      run: (state, _args, ctx) => hurt(state, "enemy", attackOf(state), ctx),
    },
  },

  // Once per turn, after the action.
  systems: [
    {
      id: "enemyTurn",
      run(state, ctx) {
        if (outcomeOf(state) !== "playing") return state;
        return hurt(state, "hero", ctx.rng.int(1, ENEMIES[state.enemy.id].attack), ctx);
      },
    },
  ],

  reactions: [
    {
      id: "loot",
      on: "defeated",
      run(state, { target }, ctx) {
        const { loot } = ENEMIES[state.enemy.id];
        return target === "enemy" && loot ? take(state, loot, ctx) : state;
      },
    },
    {
      id: "nextRoom",
      on: "defeated",
      // The loot belongs to the enemy that this reaction replaces.
      after: ["loot"],
      run: (state, { target }, ctx) => (target === "enemy" ? enterNextRoom(state, ctx) : state),
    },
  ],
});
