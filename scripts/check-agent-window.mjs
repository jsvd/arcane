// Node 24. Drive a real window over HTTP and MCP, and check that pictures, ticks and input belong together.
// ARCANE_BIN=target/debug/arcane node scripts/check-agent-window.mjs
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. The game in scripts/agent/clock.ts shows its
// tick in every frame, so the pictures are compared with something that the protocol does not know.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binary, decodePng, decodeWindow, openWindow, root, shownTick, sleep } from "./agent/window.mjs";

{
  // Without a window and without a display
  const folder = mkdtempSync(join(tmpdir(), "arcane-pictures-"));
  const { DISPLAY, WAYLAND_DISPLAY, ...env } = process.env;
  const call = (...words) => spawnSync(binary, ["call", join(root, "scripts/agent/clock.ts"), ...words], {
    cwd: folder, encoding: "utf8", env: { ...env, ARCANE_SKIP_TYPE_CHECK: "1" },
  });
  const play = (frames, capture) => ["play_frames", JSON.stringify({ steps: [{ keys: ["d"], frames }], capture, paths: ["walked"] })];
  const { status, stdout, stderr } = call(...play(30, "look/a.png"), "execute_action", '{"name":"walk"}', ...play(5, "b.png"));
  assert.equal(status, 0, stderr);
  const answers = stdout.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(answers.map(({ tick }) => tick), [30, 31, 36]);
  assert.deepEqual([answers[0].picture, answers[2].picture, answers[2].view, answers[2].frames], ["look/a.png", "b.png", { walked: 36 }, undefined]);
  assert.deepEqual(["look/a.png", "b.png"].map((file) => shownTick(readFileSync(join(folder, file), "base64"))), [30, 36]);
  // At tick 2 only the second block is white, from 20 to 40. Enlarged, its edge stays sharp
  const part = (region) => call("play_frames", JSON.stringify({ steps: [{ frames: 2 }], capture: "part.png", scale: 3, region }), "get_frame_stats");
  const cut = part({ x: 15, y: 0, w: 10, h: 2 });
  assert.equal(cut.status, 0, cut.stderr);
  const { width, height, at } = decodePng(readFileSync(join(folder, "part.png"), "base64"));
  assert.deepEqual([width, height, ...[0, 14, 15, 29].map((x) => at(x, 5)[0])], [30, 6, 0, 0, 255, 255]);
  const cost = JSON.parse(cut.stdout.trim().split("\n")[1]);
  assert.ok(cost.script_ms > 0 && cost.draw_calls > 0 && cost.render_passes > 0, cut.stdout);
  assert.match(part({ x: 800, y: 0, w: 1, h: 1 }).stdout, /begins at 800, 0, but the picture is 800 by 600/);
  const refused = call(...play(1, "c.gif"));
  assert.ok(refused.status !== 0 && /name of a \.png file/.test(refused.stdout) && !existsSync(join(folder, "c.gif")), refused.stdout);
  rmSync(folder, { recursive: true });
  console.log("ok    arcane call writes pictures of the frames that it says, whole or a part, without a display");
}

const window = await openWindow(join(root, "scripts/agent/clock.ts"));
const { http, get, post, call } = window;
try {
  // The first frame can take a while
  while ((await get("/observe")).tick < 10) await sleep(100);

  const ticks = [];
  for (let i = 0; i < 5; i++) {
    const response = await fetch(`${http}/capture`);
    const tick = Number(response.headers.get("x-arcane-tick"));
    assert.equal(shownTick(await response.text()), tick, "GET /capture: the picture is from another tick than it says");
    const { body, image } = await call("capture_frame");
    assert.equal(shownTick(image), body.tick, "capture_frame: the picture is from another tick than it says");
    assert.equal(body.probes.drawn, body.tick);
    ticks.push(tick, body.tick);
  }
  assert.ok(ticks.every((tick, i) => i === 0 || tick > ticks[i - 1]), `the game stood still: ${ticks}`);
  console.log(`ok    ten pictures of a running game show the tick that comes with them: ${ticks.join(", ")}`);

  // An action and a picture asked for at once: the picture has to show the world after the action
  for (let i = 0; i < 5; i++) {
    const [{ body: done }, { body, image }] = await Promise.all([post("/action", { name: "walk" }), call("capture_frame", { })]);
    assert.equal(done.status, "committed");
    assert.equal(shownTick(image), body.tick, "after an action: the picture is from another tick than it says");
  }
  console.log("ok    also right after an action");

  // A region is in pixels of the picture
  const { scale } = decodeWindow((await call("capture_frame")).image);
  const strip = await call("capture_frame", { scale: 2, region: { x: 0, y: 0, w: 320 * scale, h: 20 * scale } });
  const { width, height, at } = decodePng(strip.image);
  assert.deepEqual([width, height], [640 * scale, 40 * scale]);
  const bits = Array.from({ length: 16 }, (_, bit) => (at((bit * 40 + 20) * scale, 20 * scale)[0] > 127 ? 1 << bit : 0));
  assert.equal(bits.reduce((a, b) => a + b), strip.body.tick);
  console.log("ok    a part of the window, twice as large");

  const steps = [{ keys: ["d"], frames: 30 }, { frames: 10 }];
  for (const played of [
    await call("play_frames", { steps, capture: true, paths: ["walked"] }),
    await post("/play", { steps, capture: true, paths: ["walked"] }).then(({ body: { image, ...body } }) => ({ body, image })),
  ]) {
    const { frames, tick, frame, lastHeld } = played.body;
    assert.equal(frames.length, 40);
    frames.forEach((played, i) => {
      assert.equal(played.tick, frames[0].tick + i);
      assert.deepEqual(played.input.keysDown, i < 30 ? ["d"] : []);
      assert.equal(played.changes.length, i < 30 ? 1 : 0);
    });
    assert.deepEqual(lastHeld, { frame: frame - 10, keys: ["d"] });
    assert.equal(tick, frames[39].tick);
    assert.equal(shownTick(played.image), tick, "play_frames: the picture is not the last played frame");
  }
  console.log("ok    the picture after played frames is the last one of them");

  const { tick: old } = await get("/observe");
  await sleep(200);
  const stale = await post("/action", { name: "walk", tick: old });
  assert.deepEqual([stale.status, stale.body.status, stale.body.code], [409, "rejected", "stale"]);
  const refused = await post("/action", { name: "fly" });
  assert.deepEqual([refused.status, refused.body.code, refused.body.error], [422, "unavailable", "You have no wings"]);
  const before = (await call("observe", { paths: ["walked"] })).body;
  assert.equal((await call("simulate_action", { name: "walk" })).body.status, "simulated");
  const after = (await call("observe", { paths: ["walked"] })).body;
  assert.deepEqual(after.view, before.view);
  console.log("ok    stale, illegal and simulated actions change nothing");

  const { body: paused } = await call("pause");
  assert.equal(paused.paused, true);
  await sleep(300);
  const still = await call("capture_frame");
  assert.deepEqual([still.body.tick, shownTick(still.image)], [paused.tick, paused.tick], "the paused game moved");
  // Nothing moves the game on, so an action for this tick is not stale, and the picture shows its result
  const { body: walked } = await call("execute_action", { name: "walk", tick: paused.tick });
  assert.deepEqual([walked.status, walked.tick], ["committed", paused.tick + 1]);
  const { body: one } = await call("play_frames", { steps: [{ frames: 1 }], tick: paused.tick + 1 });
  assert.equal(one.ok, true);
  const shown = await call("capture_frame");
  assert.equal(shownTick(shown.image), shown.body.tick);
  assert.equal(shown.body.tick, one.tick);
  assert.equal((await call("get_frame_stats")).body.paused, true);
  assert.equal((await post("/resume", {})).body.paused, false);
  await sleep(300);
  assert.ok((await get("/observe")).tick > one.tick, "the game did not go on");
  console.log("ok    a paused game stands still, takes actions and frames, shows them, and goes on");
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window.log);
  throw error;
} finally {
  window.close();
}
