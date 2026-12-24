// "HP is never below zero" is a policy to test saved failures with, not a rule of these games.
// Hits do not stop at zero, and that is left alone.
import { defineGame } from "../../runtime/sim/index.ts";
import type { Invariant } from "../../runtime/sim/index.ts";
import { encounter } from "./encounter.ts";
import { generatedRoguelike } from "./generated.ts";
import type { Level } from "./roguelike.ts";

function hpInRange<S>(level: (state: S) => Level): Invariant<S, any, any> {
  return {
    id: "hp-in-range",
    revision: 1,
    description: "HP is never below zero",
    state(state) {
      const { player, entities } = level(state);
      const unit = [player, ...entities].find(({ hp }) => hp < 0);
      return !unit || { code: `${unit.type}-below-zero`, reason: `${unit.name} has ${unit.hp} HP` };
    },
  };
}

export const encounterWithHpPolicy = defineGame({
  ...encounter,
  invariants: [...encounter.invariants!, hpInRange(({ game }: ReturnType<typeof encounter.setup>) => game)],
});

export const generatedWithHpPolicy = defineGame({
  ...generatedRoguelike,
  invariants: [...generatedRoguelike.invariants!, hpInRange((state: Level) => state)],
});
