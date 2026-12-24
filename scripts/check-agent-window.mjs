// Node 24. Drive a real window over HTTP and MCP, and check that pictures, ticks and input belong together.
// ARCANE_BIN=target/debug/arcane node scripts/check-agent-window.mjs
//
// Needs xvfb-run and a Vulkan driver, like smoke-demos.sh. The game in scripts/agent/clock.ts shows its
// tick in every frame, so the pictures are compared with something that the protocol does not know.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = resolve(process.env.ARCANE_BIN ?? join(root, "target/debug/arcane"));

/** The pixels of a PNG with 8-bit RGBA, as the engine writes it. */
function decodePng(base64) {
  const png = Buffer.from(base64, "base64");
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const parts = [];
  for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const data = inflateSync(Buffer.concat(parts));
  const line = width * 4 + 1;
  const get = (x, y) => (x < 1 || y < 0 ? 0 : data[y * line + x]);
  for (let y = 0; y < height; y++) {
    for (let x = 1; x < line; x++) {
      const [left, up, corner] = [get(x - 4, y), get(x, y - 1), x > 4 ? get(x - 4, y - 1) : 0];
      const [a, b, c] = [left, up, corner].map((value) => Math.abs(left + up - corner - value));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      data[y * line + x] += [0, left, up, (left + up) >> 1, paeth][data[y * line]];
    }
  }
  return { red: (x, y) => data[y * line + 1 + x * 4] };
}

/** The tick that the game drew. */
function shownTick(base64) {
  const { red } = decodePng(base64);
  return Array.from({ length: 16 }, (_, bit) => (red(bit * 20 + 10, 10) > 127 ? 1 << bit : 0)).reduce((a, b) => a + b);
}

const window = spawn("xvfb-run", ["-a", "-s", "-screen 0 1280x800x24", binary, "dev", join(root, "scripts/agent/clock.ts"),
  "--inspector", "0", "--mcp-port", "0"], {
  cwd: mkdtempSync(join(tmpdir(), "arcane-agent-")), // It writes its port into the current folder
  env: { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" }, detached: true, stdio: ["ignore", "pipe", "pipe"],
});
let log = ""; // Some versions of xvfb-run join the two streams, others do not
for (const stream of [window.stdout, window.stderr]) stream.on("data", (text) => { log += text; });

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function port(name) {
  for (let i = 0; i < 300 && window.exitCode === null; i++) {
    const found = log.match(new RegExp(`\\[arcane\\] ${name} on http://localhost:(\\d+)`));
    if (found) return found[1];
    await sleep(100);
  }
  throw new Error(`The window did not start:\n${log}`);
}

try {
  const [http, mcp] = [await port("Inspector"), await port("MCP server")].map((n) => `http://127.0.0.1:${n}`);
  const get = async (path) => (await fetch(http + path)).json();
  const post = async (path, body) => {
    const response = await fetch(http + path, { method: "POST", body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const call = async (name, args = {}) => {
    const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
    const { result } = await (await fetch(mcp, { method: "POST", body: JSON.stringify(request) })).json();
    const text = result.content.find(({ type }) => type === "text").text;
    return { isError: result.isError, body: JSON.parse(text), image: result.content.find(({ type }) => type === "image")?.data };
  };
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
  assert.doesNotMatch(log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(log);
  throw error;
} finally {
  process.kill(-window.pid);
}
