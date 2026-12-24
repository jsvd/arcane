// Opens a game in a real window under Xvfb and talks to it over HTTP and MCP, for the checks beside this folder.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const binary = resolve(process.env.ARCANE_BIN ?? join(root, "target/debug/arcane"));

/** The pixels of a PNG with 8-bit RGBA, as the engine writes it. */
export function decodePng(base64) {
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
  return { width, height, data, at: (x, y) => [...data.subarray(y * line + 1 + x * 4, y * line + 4 + x * 4)] };
}

/** The tick that clock.ts and games like it draw, as 16 blocks. */
export function shownTick(base64) {
  const { at } = decodePng(base64);
  return Array.from({ length: 16 }, (_, bit) => (at(bit * 20 + 10, 10)[0] > 127 ? 1 << bit : 0)).reduce((a, b) => a + b);
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Start `arcane dev`. The caller has to `close()` it. */
export async function openWindow(entry) {
  const window = spawn("xvfb-run", ["-a", "-s", "-screen 0 1280x800x24", binary, "dev", entry, "--inspector", "0", "--mcp-port", "0"], {
    cwd: mkdtempSync(join(tmpdir(), "arcane-agent-")), // It writes its port into the current folder
    env: { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" }, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  let log = ""; // Some versions of xvfb-run join the two streams, others do not
  for (const stream of [window.stdout, window.stderr]) stream.on("data", (text) => { log += text; });
  const close = () => { process.kill(-window.pid); };

  async function port(name) {
    for (let i = 0; i < 300 && window.exitCode === null; i++) {
      const found = log.match(new RegExp(`\\[arcane\\] ${name} on http://localhost:(\\d+)`));
      if (found) return found[1];
      await sleep(100);
    }
    if (window.exitCode === null) close();
    throw new Error(`The window did not start:\n${log}`);
  }
  const http = `http://127.0.0.1:${await port("Inspector")}`;
  const mcp = `http://127.0.0.1:${await port("MCP server")}`;

  return {
    http, close, group: window.pid,
    get log() { return log; },
    get: async (path) => (await fetch(http + path)).json(),
    async post(path, body) {
      const response = await fetch(http + path, { method: "POST", body: JSON.stringify(body) });
      return { status: response.status, body: await response.json() };
    },
    async call(name, args = {}) {
      const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
      const { result } = await (await fetch(mcp, { method: "POST", body: JSON.stringify(request) })).json();
      const text = result.content.find(({ type }) => type === "text").text;
      return { isError: result.isError, body: JSON.parse(text), image: result.content.find(({ type }) => type === "image")?.data };
    },
  };
}
