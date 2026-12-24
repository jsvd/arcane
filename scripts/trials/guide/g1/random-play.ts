import { createRng } from "@arcane/runtime/state";
import { assert } from "@arcane/runtime/testing";
import { stepEncounter, type Action, type Encounter } from "./encounter.ts";

const ACTIONS: readonly Action[] = ["equip", "focus", "up", "down", "left", "right", "drink"];

/** Plays 100 games of 30 random actions and checks what must always hold. For tests. */
export function checkRandomPlay(start: Encounter): void {
  const rng = createRng(1);
  for (let run = 0; run < 100; run++) {
    let state = start;
    for (let i = 0; i < 30 && state.game.phase === "playing"; i++) {
      const next = stepEncounter(state, rng.pick(ACTIONS));
      const { player, entities: [skeleton] } = next.game;
      assert.ok(next.game.turn - state.game.turn <= 1, "an action takes at most one turn");
      const steps = Math.abs(player.pos.x - state.game.player.pos.x) + Math.abs(player.pos.y - state.game.player.pos.y);
      assert.ok(steps <= 1, "the hero moves at most one tile");
      assert.ok(skeleton.hp <= 0 || skeleton.pos.x !== player.pos.x || skeleton.pos.y !== player.pos.y, "nobody shares a tile");
      if (next.armor) assert.ok(next.armor.points >= 0 && next.armor.points <= 4, `${next.armor.points} armor points`);
      state = next;
    }
  }
}
