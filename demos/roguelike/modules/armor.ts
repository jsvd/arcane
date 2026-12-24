import { defineModule } from "../../../runtime/sim/index.ts";
import { encounter } from "../encounter.ts";

/** Armor takes 2 off each hit on the hero, until four hits have worn it out. */
export const armor = defineModule(encounter, {
  id: "armor",
  revision: 1,
  setup: () => ({ points: 4 }),
}, {
  modifiers: [{
    id: "absorb",
    of: "damage",
    run: ({ armor }, amount, { target }) => target === "hero" && armor.points > 0 ? Math.max(0, amount - 2) : amount,
  }],
  reactions: [{
    id: "wear",
    on: "damage",
    run: ({ armor }, { target }) => target === "hero" && armor.points > 0 ? { points: armor.points - 1 } : armor,
  }],
  invariants: [{
    id: "armor-in-range",
    revision: 1,
    description: "Armor has 0 to 4 points",
    state: ({ armor }) => (armor.points >= 0 && armor.points <= 4) || `${armor.points} points`,
  }],
});
