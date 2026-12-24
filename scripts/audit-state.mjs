// Node 24. Backs the numbered claims in docs/audits/state-ownership.md.
// node scripts/audit-state.mjs
// Each probe records what the code does today, including behavior the audit argues against.
// A claim that starts with "fixed" checks the behavior that replaced a finding.
// A claim whose code was removed is listed under "Retired claims" and printed as retired.
// A failure means the audit is out of date.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registerAgent } from "../runtime/agent/index.ts";
import { createSaveStore } from "../runtime/persistence/save.ts";
import { clearInputOverride, setInputOverride } from "../runtime/rendering/input.ts";
import { createRng } from "../runtime/state/index.ts";
import { createRecorder, defineGame, replay, step } from "../runtime/sim/index.ts";
import { clearDrawCalls, disableDrawCallCapture, enableDrawCallCapture, getDrawCalls } from "../runtime/testing/visual.ts";
import { createRoguelikeGame, movePlayer } from "../demos/roguelike/roguelike.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const sources = (pattern) => globSync(pattern, { cwd: root })
  .filter((path) => !path.endsWith(".test.ts")).sort();
const matching = (files, regex) => files.filter((path) => regex.test(read(path)));

let failures = 0;
function claim(id, text, probe, expected) {
  let actual;
  try {
    actual = probe();
    assert.deepEqual(actual, expected);
    console.log(`ok    ${id}  ${text}`);
  } catch (error) {
    failures++;
    console.log(`STALE ${id}  ${text}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual) ?? error}`);
  }
}

// --- Retired claims ---

// The claims in docs/audits/state-ownership.md keep their IDs. These describe code that is gone,
// so nothing can probe it. The last revision that has the code and the probes is 3cf8fe9.
const retired = {
  "A1 A2": "createStore, its observers, history and component index were removed (RFC 1, step 3)",
  "A3": "the rule system (runtime/systems) was removed",
  "R1 R2 R3 R4 R5 R6 R7": "transaction and the mutation primitives were removed. step is covered by runtime/sim/sim.test.ts",
  "E1 E2 E3 E4 E5": "store observers were removed. Reactions and their order are covered by runtime/sim/sim.test.ts",
  "H1 H2": "the store history was removed. A recording is now the actions of each step",
};
for (const [ids, reason] of Object.entries(retired)) console.log(`retired  ${ids}: ${reason}`);

// --- Adoption (A) ---

claim("A4", "no op captures or restores the physics world",
  () => matching(sources("core/src/scripting/*.rs"), /op_\w*physics_state/), []);

// --- Owners outside the game state (O) ---

const moduleState = sources("runtime/**/*.ts")
  .filter((path) => basename(path) !== "harness.ts")
  .map((path) => [path, read(path).match(/^(?:let \w+.*|const \w+(?::[^=]+)? = (?:new (?:Map|Set)\b.*|\[\];))$/gm)?.length ?? 0])
  .filter(([, count]) => count > 0);
const variables = moduleState.reduce((sum, [, count]) => sum + count, 0);
console.log(`\ninfo  ${variables} mutable module-level bindings in ${moduleState.length} runtime modules`);
for (const [path, count] of moduleState) console.log(`      ${String(count).padStart(3)}  ${path}`);

const bridge = read("core/src/scripting/render_ops.rs").match(/pub struct RenderBridgeState \{([^]*?)\n\}/)[1];
const reload = read("cli/src/commands/dev.rs").match(/\nfn reload_runtime\([^]*?\n\}/)[0];
const bridgeFields = [...bridge.matchAll(/^ {4}pub (\w+):/gm)].map(([, name]) => name);
const kept = bridgeFields.filter((name) => !new RegExp(`\\bb\\.${name}\\b`).test(reload));
console.log(`info  ${kept.length} of ${bridgeFields.length} host bridge fields are not reset by a hot reload\n      ${kept.join(", ")}\n`);

claim("O1", "tilemaps, camera, bounds, ambient light, GI and playing sounds survive a hot reload (source only)", () => ({
  kept: ["tilemaps", "camera_x", "camera_bounds", "ambient_light", "gi_enabled", "msdf_fonts"].every((name) => kept.includes(name)),
  stopsAudio: reload.includes("StopAll"),
}), { kept: true, stopsAudio: false });

// --- Trace of a hit in the generated roguelike (T) ---

await import("../demos/roguelike/roguelike-visual.ts");
const agent = globalThis.__arcaneAgent;
function frame(key) {
  clearDrawCalls();
  setInputOverride({ keysPressed: key ? [key] : [] });
  globalThis.__frameCallback();
  return getDrawCalls().filter((call) => call.type === "text").map((call) => call.content);
}
/** Put the first enemy to the right of the hero, through the reference that inspection returns. */
function stageFight() {
  const game = agent.getState();
  const [enemy] = game.entities;
  enemy.pos = { x: game.player.pos.x + 1, y: game.player.pos.y };
  return { heroHp: game.player.hp, enemyHp: enemy.hp, enemyAttack: enemy.attack };
}
const outcome = ({ player, entities, turn, messages }) => ({ player, entities, turn, messages });

enableDrawCallCapture();
try {
  claim("T1", "a key press and an agent action resolve the same hit, and inspection returns live state", () => {
    const start = stageFight();
    const labels = frame("ArrowRight");
    const byKey = structuredClone(outcome(agent.getState()));
    agent.rewind();
    stageFight();
    const result = agent.executeAction("move", '{"direction":"right"}');
    assert.deepEqual(outcome(agent.getState()), byKey);
    return {
      ok: result.ok,
      enemyLost: start.enemyHp - byKey.entities[0].hp,
      retaliated: start.heroHp - byKey.player.hp === start.enemyAttack,
      hudShowsNewHp: labels.includes(`HP: ${byKey.player.hp}/${byKey.player.maxHp}`),
    };
  }, { ok: true, enemyLost: 5, retaliated: true, hudShowsNewHp: true });

  claim("T2", "the defeat label never appears because the view tests a phase the rules do not have", () => {
    agent.rewind();
    agent.getState().player.hp = 1;
    stageFight();
    const labels = frame("ArrowRight");
    return { phase: agent.getState().phase, label: labels.some((text) => text.startsWith("DEFEATED")) };
  }, { phase: "dead", label: false });
} finally {
  clearInputOverride();
  disableDrawCallCapture();
}

claim("T3", "fixed: movePlayer leaves the visibility grid of the state it was given alone", () => {
  const before = createRoguelikeGame(1);
  const visible = JSON.stringify(before.fov.visible);
  const after = movePlayer(before, "right");
  return { sameGrid: before.fov === after.fov, inputUnchanged: JSON.stringify(before.fov.visible) === visible };
}, { sameGrid: false, inputUnchanged: true });

claim("T4", "fixed: a save keeps the RNG cursor and refuses a value it cannot keep", () => {
  const saves = createSaveStore({ version: 1 });
  const rng = createRng(1);
  rng.int(1, 6);
  const refused = saves.save({ rng, hp: NaN });
  saves.save({ rng });
  return { refused: refused.message, sameDie: saves.load().state.rng.int(1, 6) === rng.int(1, 6) };
}, { refused: "Invalid snapshot at $.hp: expected a finite number", sameDie: true });

// --- Replay (P) ---

const ids = (nextId) => defineGame({
  id: "ids", revision: 1, tickRate: 30, setup: () => ({ ids: [] }), actions: {},
  systems: [{ id: "add", run: (s) => ({ ids: [...s.ids, nextId(s)] }) }],
});
const pure = ids((s) => s.ids.length);
const record = (game) => {
  const recorder = createRecorder(game, { seed: 1 }, { checkpointEvery: 1 });
  for (let i = 0; i < 2; i++) recorder.record(step(game, recorder.world, []));
  return recorder.recording();
};
const refusal = (run) => {
  try {
    return run();
  } catch (error) {
    return error.message;
  }
};

claim("P1", "fixed: a recording keeps the tick rate, and a replay refuses another one",
  () => refusal(() => replay({ ...pure, tickRate: 60 }, record(pure))).includes("the game now has tickRate 60"), true);

claim("P2", "fixed: a replay refuses a tick past the end",
  () => refusal(() => replay(pure, record(pure), { to: 99 })), "Cannot stop at tick 99. This recording covers ticks 0 to 2");

claim("P3", "fixed: a rule that reads module state is reported at its first tick", () => {
  let nextId = 0;
  const { tick, difference } = replay(ids(() => 0), record(ids(() => nextId++))).divergence;
  const counting = ids(() => nextId++);
  return [tick, difference.path, replay(counting, record(counting)).divergence.tick];
}, [2, "state.ids[1]", 1]);

claim("P4", "inspector JSON shows an RNG in the state as an empty object", () => {
  const protocol = registerAgent({ name: "probe", getState: () => ({ rng: createRng(1) }), setState() {} });
  return JSON.stringify(protocol.getState());
}, '{"rng":{}}');

claim("P5", "an RNG handle advances the input state of a rule, and a plain PRNGState does not", () => {
  const withHandle = { rng: createRng(1) };
  const drawHandle = ({ rng }) => rng.int(1, 1_000_000);
  const withData = { rng: createRng(1).snapshot() };
  const drawData = ({ rng }) => createRng(rng).int(1, 1_000_000);
  return [drawHandle(withHandle) === drawHandle(withHandle), drawData(withData) === drawData(withData)];
}, [false, true]);

console.log(failures ? `\n${failures} stale claim(s)` : "\nAll claims hold");
process.exitCode = failures ? 1 : 0;
