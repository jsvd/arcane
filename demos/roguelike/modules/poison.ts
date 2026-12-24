import { defineModule } from "../../../runtime/sim/index.ts";
import { encounter } from "../encounter.ts";

/**
 * A hit of the skeleton poisons the hero for three turns. Each costs 1 HP, and hits do double damage meanwhile.
 * Drinking the antidote takes a turn.
 */
export const poison = defineModule(encounter, {
  id: "poison",
  revision: 1,
  reads: { playing: ({ game }) => game.phase === "playing" },
  setup: () => ({ turns: 0, antidotes: 1 }),
  events: { poisoned: {}, cured: {} },
}, {
  actions: {
    drink: {
      description: "Spend a turn to drink the antidote",
      available({ poison, playing }) {
        if (!playing) return "The encounter is over";
        if (poison.turns === 0) return "You are not poisoned";
        return poison.antidotes > 0 || "There is no antidote left";
      },
      run({ poison }, _args, ctx) {
        ctx.emit("cured");
        ctx.emit("waited");
        return { turns: 0, antidotes: poison.antidotes - 1 };
      },
    },
  },
  systems: [{
    id: "sting",
    after: ["enemies"],
    run({ poison, playing }, ctx) {
      if (poison.turns === 0 || !playing) return poison;
      ctx.emit("hurt", { amount: 1 });
      return { ...poison, turns: poison.turns - 1 };
    },
  }],
  reactions: [{
    id: "infect",
    on: "damage",
    run({ poison }, { target }, ctx) {
      if (target !== "hero") return poison;
      ctx.emit("poisoned");
      return { ...poison, turns: 3 };
    },
  }],
  modifiers: [{
    id: "frail",
    of: "damage",
    run: ({ poison }, amount, { target }) => target === "hero" && poison.turns > 0 ? amount * 2 : amount,
  }],
});
