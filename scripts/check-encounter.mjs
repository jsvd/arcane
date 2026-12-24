// Node 24. Inspect actual frame submissions without a window or graphics adapter.
import assert from "node:assert/strict";
import { setInputOverride, clearInputOverride } from "../runtime/rendering/input.ts";
import { enableDrawCallCapture, disableDrawCallCapture, clearDrawCalls, getDrawCalls } from "../runtime/testing/visual.ts";
import { step } from "../runtime/sim/index.ts";
import {
  attackOf, createEncounter, encounter, eventText, focusLeft, reloadStep, routes,
} from "../demos/roguelike/encounter.ts";

function frame(key) {
  clearDrawCalls();
  setInputOverride({ keysPressed: key ? [key] : [] });
  globalThis.__frameCallback();
  return getDrawCalls().filter(call => call.type === "text").map(call => call.content);
}

await import("../demos/roguelike/encounter-visual.ts");
enableDrawCallCapture();
try {
  for (const route of ["damage", "escape"]) {
    let labels = frame(route === "damage" ? "r" : "Tab");
    assert.ok(labels.includes("Dagger  /  ATK 5"));
    let world = createEncounter();
    for (const action of routes[route]) {
      const result = step(encounter, world, [action]);
      assert.deepEqual(result.rejected, []);
      world = result.world;
      const { state } = world;
      const events = result.events.map(eventText);
      labels = frame("Space");
      const { turn, player, entities: [enemy], phase } = state.game;
      assert.ok(labels.includes(`HP ${player.hp}/${player.maxHp}`));
      assert.ok(labels.includes(`${state.equipment}  /  ATK ${attackOf(state)}`));
      const start = labels.indexOf("Events") + 1;
      assert.ok(start > 0);
      assert.deepEqual(labels.slice(start, start + events.length), events);
      if (turn === reloadStep) {
        assert.ok(labels.includes("2 turns remaining"));
        assert.ok(labels.some(label => label.startsWith("Reload checkpoint")));
      }
      console.log(JSON.stringify({ route, turn, action: action.direction ?? action.type, hero: player.pos, hp: player.hp,
        enemy: enemy.pos, enemyHP: enemy.hp, focus: focusLeft(state), phase, events }));
    }
    assert.deepEqual(frame("Space"), labels);
    assert.ok(frame("r").includes("Dagger  /  ATK 5"));
  }

  // Fight, go back one turn on a fork, escape there, and return to the fight.
  frame("r");
  frame("Tab");
  for (const _ of routes.damage) frame("Space");
  assert.ok(frame().includes("HP 16/20"));
  assert.ok(frame("f").some((label) => label.includes("Escape route  /  Step 5 of 6  /  Branch 2 of 2")));
  assert.ok(frame("Space").includes("Turn 6 / Escaped"));
  assert.ok(frame().includes("HP 20/20"));
  const back = frame("b");
  assert.ok(back.includes("HP 16/20") && back.some((label) => label.includes("Damage route  /  Step 6 of 6")));
  frame("r");

  // Force evaluation of the entry module again. This does not run the Rust watcher.
  for (let i = 0; i < reloadStep; ++i) frame("Space");
  assert.ok(frame().includes("2 turns remaining"));
  await import("../demos/roguelike/encounter-visual.ts?fresh");
  const fresh = frame();
  assert.ok(fresh.some(label => label.includes("Damage route") && label.includes("Step 0")));
  assert.ok(fresh.includes("Dagger  /  ATK 5"));
  assert.ok(fresh.includes("Inactive"));
} finally {
  clearInputOverride();
  disableDrawCallCapture();
}

// The fixed fight consumes no random draws, so the cursor stays at the seed.
const checkpoint = routes.damage.reduce((world, action) => step(encounter, world, [action]).world, createEncounter());
assert.deepEqual(checkpoint.rng, createEncounter().rng);
