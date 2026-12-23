// Node 24. Inspect actual frame submissions without a window or graphics adapter.
import assert from "node:assert/strict";
import { setInputOverride, clearInputOverride } from "../runtime/rendering/input.ts";
import { enableDrawCallCapture, disableDrawCallCapture, clearDrawCalls, getDrawCalls } from "../runtime/testing/visual.ts";
import { createEncounter, routes, stepEncounter, reloadStep } from "../demos/roguelike/encounter.ts";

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
    let state = createEncounter();
    for (const action of routes[route]) {
      state = stepEncounter(state, action);
      labels = frame("Space");
      const { turn, player, entities: [enemy], phase } = state.game;
      assert.ok(labels.includes(`HP ${player.hp}/${player.maxHp}`));
      assert.ok(labels.includes(`${state.equipment}  /  ATK ${player.attack}`));
      const start = labels.indexOf("Events") + 1;
      assert.ok(start > 0);
      assert.deepEqual(labels.slice(start, start + state.events.length), state.events);
      if (turn === reloadStep) {
        assert.ok(labels.includes("2 turns remaining"));
        assert.ok(labels.some(label => label.startsWith("Reload checkpoint")));
      }
      console.log(JSON.stringify({ route, turn, action, hero: player.pos, hp: player.hp,
        enemy: enemy.pos, enemyHP: enemy.hp, focus: state.effectTurns, phase, events: state.events }));
    }
    assert.deepEqual(frame("Space"), labels);
    assert.ok(frame("r").includes("Dagger  /  ATK 5"));
  }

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

// The fixed fight consumes no random draws. Advance a disposable cursor so
// restarting from the seed is distinguishable from restoring the checkpoint.
const checkpoint = routes.damage.slice(0, reloadStep).reduce(stepEncounter, createEncounter());
const initial = createEncounter().game.rng.snapshot();
assert.deepEqual(checkpoint.game.rng.snapshot(), initial);
checkpoint.game.rng.int(1, 6);
assert.notDeepEqual(checkpoint.game.rng.snapshot(), initial);
assert.deepEqual(createEncounter().game.rng.snapshot(), initial);
