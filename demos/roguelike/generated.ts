// The generated dungeon of the demo as a game for `step`. The rules are `movePlayer`, with the view of the engine.
import { defineGame } from "../../runtime/sim/index.ts";
import { createRoguelikeGame, DEFAULT_ENEMY_RULES, heroTurn, movePlayer } from "./roguelike.ts";
import type { Level } from "./roguelike.ts";
import { lookAround } from "./view.ts";

export const generatedRoguelike = defineGame({
  id: "generated-roguelike",
  revision: 2,
  turnBased: true,
  /** `dungeon` is the seed of the level. Turns draw nothing, so the world's seed has no effect. */
  setup: (_rng, { dungeon }: { dungeon: number }): Level => {
    const { rng: _, ...level } = createRoguelikeGame(dungeon, lookAround);
    return level;
  },
  actions: {
    move: {
      description: "Move, hit or wait",
      args: { direction: ["up", "down", "left", "right", "wait"] },
      available: (level, { direction }) => heroTurn(level, direction) !== level || "The way is blocked",
      run: (level, { direction }) => movePlayer(level, direction, DEFAULT_ENEMY_RULES, lookAround),
    },
  },
  invariants: [
    {
      id: "units-apart",
      revision: 1,
      description: "Living units never share a tile",
      state({ player, entities }) {
        const tiles = [player, ...entities].filter(({ hp }) => hp > 0).map(({ pos }) => `${pos.x},${pos.y}`);
        const shared = tiles.find((tile, i) => tiles.indexOf(tile) !== i);
        return shared === undefined || { code: "shared-tile", reason: `two units share (${shared})` };
      },
    },
  ],
});
