// Opens a game in a real window and talks to it over HTTP and MCP, for the checks beside this folder. On Linux the
// window is under Xvfb, elsewhere on the screen.
import { execFileSync, spawn } from "node:child_process";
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

/**
 * A picture of a whole window with `at` in the units of the game. The window is 800 of them wide, and the picture has
 * `scale` pixels for each: 2 on a Retina screen.
 */
export function decodeWindow(base64) {
  const { width, height, at } = decodePng(base64);
  const scale = width / 800;
  return { scale, width: width / scale, height: height / scale, at: (x, y) => at(Math.floor(x * scale), Math.floor(y * scale)) };
}

/** The tick that clock.ts and games like it draw, as 16 blocks. */
export function shownTick(base64) {
  const { at } = decodeWindow(base64);
  return Array.from({ length: 16 }, (_, bit) => (at(bit * 20 + 10, 10)[0] > 127 ? 1 << bit : 0)).reduce((a, b) => a + b);
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Large enough for a window of 800 by 600 with WINIT_X11_SCALE_FACTOR=2, which is a Retina screen for Linux
export const SCREEN = process.platform === "linux" ? ["xvfb-run", "-a", "-s", "-screen 0 2560x1600x24"] : [];
const WINDOWS = process.platform === "win32";

/** Start `arcane dev`. The caller has to `close()` it. */
export async function openWindow(entry) {
  const [command, ...args] = [...SCREEN, binary, "dev", entry, "--inspector", "0", "--mcp-port", "0"];
  const window = spawn(command, args, {
    cwd: mkdtempSync(join(tmpdir(), "arcane-agent-")), // It writes its port into the current folder
    env: { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" }, detached: !WINDOWS, stdio: ["ignore", "pipe", "pipe"],
  });
  let log = ""; // Some versions of xvfb-run join the two streams, others do not
  for (const stream of [window.stdout, window.stderr]) stream.on("data", (text) => { log += text; });
  // With its group, which xvfb-run and the game are in. Windows has no groups
  const close = () => { WINDOWS ? window.kill() : process.kill(-window.pid); };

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

  const game = {
    http, close,
    get log() { return log; },
    /** The memory that the game takes now, in MiB. */
    memory() {
      if (WINDOWS) {
        const [row] = execFileSync("tasklist", ["/FI", `PID eq ${window.pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" }).trim().split("\n");
        return Math.round(Number(row.split('","').at(-1).replace(/\D/g, "")) / 1024);
      }
      const processes = execFileSync("ps", ["-A", "-o", "pgid=,rss=,args="], { encoding: "utf8" });
      const [, , kilobytes] = [...processes.matchAll(/^ *(\d+) +(\d+) (.*)$/gm)]
        .find(([, group, , program]) => Number(group) === window.pid && program.startsWith(`${binary} dev`));
      return Math.round(Number(kilobytes) / 1024);
    },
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
  // Its first frame can take longer than it has for an answer, if a driver is slow to compile the shaders
  for (let i = 0; i < 6 && (await game.call("get_frame_stats")).isError; i++);
  return game;
}
