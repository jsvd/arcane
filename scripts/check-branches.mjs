// Node 24. Compare rules, take pictures of both branches at the same turns, play on in one with the keyboard and
// go back, in a real window of the roguelike encounter.
// ARCANE_BIN=target/debug/arcane node scripts/check-branches.mjs [folder for the pictures]
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. It runs in a copy, whose viewer also has a key that saves.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeWindow, openWindow, root, sleep } from "./agent/window.mjs";
import { decodeRecording } from "../runtime/sim/index.ts";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const copy = mkdtempSync(join(tmpdir(), "arcane-branches-"));
for (const path of ["runtime", "demos/roguelike", "scripts/compare-branches.mjs"]) cpSync(join(root, path), join(copy, path), { recursive: true });

const VIEWER = join(copy, "demos/roguelike/encounter-visual.ts");
const SAVE = join(copy, "demos/roguelike/.arcane/saves/arcane_save_run.json");
const FRAME = "  if (trial) playTrial(act);\n";
const viewer = readFileSync(VIEWER, "utf8");
assert.equal(viewer.split(FRAME).length, 2);
writeFileSync(VIEWER, `import { createFileStorage, createSaveStore } from "../../runtime/persistence/index.ts";\n${viewer.replace(FRAME,
  `  if (isKeyPressed("s")) console.log("save:", JSON.stringify(createSaveStore({ version: 1, storage: createFileStorage() }).save(current().recorder.world.state, { slot: "run" })));\n${FRAME}`)}`);

let window;
/** Call a tool and expect it to work. */
async function call(name, args) {
  const { isError, body, image } = await window.call(name, args);
  assert.equal(isError, false, JSON.stringify(body));
  return { ...body, image };
}
const press = (...keys) => call("play_frames", { steps: keys.flatMap((key) => [{ keys: [key], frames: 1 }, { frames: 1 }]), probes: [], paths: ["game.turn"] });
const units = ["game.player.hp", "game.player.pos.x", "game.entities.enemy_0.hp", "game.entities.enemy_0.pos.x"];
const look = async () => Object.values((await call("observe", { paths: units })).view);
/** The map without the text around it, in a picture of the window. A region is in its pixels. */
const map = (image) => {
  const { scale } = decodeWindow(image);
  const [x, y, w, h] = [30, 115, 450, 260].map((size) => Math.round(size * scale));
  return { region: { x, y, w, h } };
};

try {
  window = await openWindow(VIEWER);
  for (let i = 0; i < 300 && (await call("observe")).frame < 5; i++) await sleep(50);
  await press("Space", "Space", "s");
  const parent = await call("observe");
  assert.equal(parent.tick, 2);
  const save = readFileSync(SAVE, "utf8");

  const control = await call("compare_branches", { branches: ["unchanged", "unchanged"], policy: "fighter" });
  assert.deepEqual([control.first, control.control, control.branches[0].world], [null, null, control.branches[1].world]);
  console.log(`ok    the usual rules played twice for ${control.branches[0].ticks} turns are the same`);

  const right = { type: "move", direction: "right" };
  const { manifests, first, explanations } = await call("compare_branches",
    { branches: ["unchanged", "retreat"], inputs: Array(4).fill([right]), field: "game.player.hp", manifests: true });
  assert.deepEqual([first.tick, first.fields.find(({ path }) => path === "state.game.player.hp").values], [6, [16, 20]]);
  assert.equal((await call("observe")).world, parent.world);
  console.log(`ok    first difference at turn ${first.tick}: ${explanations[0].field} is 16 by ${explanations[0].writes[0].by}, or stays 20`);

  // Another process gets nothing but the two files
  const files = manifests.map((manifest) => join(copy, `${manifest.name}.json`));
  files.forEach((file, i) => writeFileSync(file, JSON.stringify(manifests[i])));
  const replayed = execFileSync(process.execPath, ["--no-warnings", join(copy, "scripts/compare-branches.mjs"), "--replay", ...files], { encoding: "utf8" });
  assert.match(replayed, /^Reproduced: unchanged and retreat part at tick 6\./);
  console.log(`ok    the window's manifests in Node: ${replayed.trim()}`);

  for (let tick = 2; tick <= 6; tick++) {
    const pictures = [];
    for (const { name, recording } of manifests) {
      await call("resume_branch", { branch: name, tick });
      const { image, ...seen } = await call("capture_frame");
      assert.deepEqual([seen.tick, seen.world], [tick, decodeRecording(JSON.stringify(recording)).hashes[tick - 2]], "the picture is from another world");
      if (out) writeFileSync(join(out, `turn-${tick}-${name}.png`), Buffer.from(image, "base64"));
      pictures.push((await call("capture_frame", map(image))).image);
    }
    assert.equal(pictures[0] === pictures[1], tick < first.tick, `the maps of turn ${tick}`);
  }
  console.log("ok    pictures of both branches at turns 2 to 6. The maps are the same up to turn 5 and differ at turn 6");

  await call("resume_branch", { branch: "retreat" });
  assert.deepEqual(await look(), [20, 5, 2, 7]);
  await press("ArrowRight", "ArrowUp", "s");
  assert.equal((await call("observe")).tick, 8);
  assert.match(window.log, /save: .*the branch \\?"retreat\\?" is live/);
  const { body: refused } = await window.call("hot_reload", { state: "keep" });
  assert.equal(refused.status, "unchanged");
  writeFileSync(VIEWER, readFileSync(VIEWER, "utf8").replace("Roguelike encounter", "Edited encounter"));
  await sleep(1000); // The file watcher has a look too
  const reload = await window.call("hot_reload");
  assert.match(reload.body.error, /The branch "retreat" is live/);
  assert.equal((await call("observe")).tick, 8);
  await press("1", "ArrowRight");
  assert.deepEqual(await look(), [16, 5, -4, 6]); // A hit for 6, without Focus, on 2 HP
  console.log("ok    keys play on in either branch, which cannot save and is not lost to a reload");

  await press("x");
  assert.deepEqual([(await call("observe")).world, readFileSync(SAVE, "utf8")], [parent.world, save]);
  assert.equal((await call("hot_reload")).state, "kept");
  assert.equal((await call("observe")).world, parent.world);
  await press("ArrowRight");
  assert.equal((await call("observe")).tick, 2); // The arrows only play branches
  await press("Space");
  assert.deepEqual(await look(), [20, 3, 10, 8]);
  console.log("ok    after X the run is at turn 2 with the same world and the same save file, and goes on");
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window?.log.slice(-6000));
  throw error;
} finally {
  window?.close();
  rmSync(copy, { recursive: true, force: true });
}
