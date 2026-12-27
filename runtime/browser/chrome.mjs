// Drives a real Chromium over its debugging protocol, with what Node has: no packages.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { gzipSync } from "node:zlib";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".wav": "audio/wav", ".ogg": "audio/ogg" };

/** Serve builds, each a Map of files under a path such as "/games/hunt/". Counts the bytes that it sent. */
export async function serve(builds) {
  const missing = [];
  let sent = 0;
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    const base = Object.keys(builds).find((base) => path.startsWith(base));
    const name = base && (path.slice(base.length) || "index.html");
    const content = base && builds[base].get(name);
    if (!content) {
      missing.push(path);
      response.writeHead(404).end();
      return;
    }
    const type = TYPES[extname(name)] ?? "application/octet-stream";
    const body = /^text|json/.test(type) ? gzipSync(content) : content;
    sent += body.length;
    response.writeHead(200, { "content-type": type, "cache-control": "no-store", ...(body !== content && { "content-encoding": "gzip" }) }).end(body);
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    url: `http://localhost:${server.address().port}`, missing,
    get sent() { return sent; }, reset() { sent = 0; },
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}

/** The Chromium to use: CHROME_PATH, or one in the usual places. */
export function findChrome() {
  const places = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...[process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].map((folder) => folder && join(folder, "Google/Chrome/Application/chrome.exe"))];
  return places.find((path) => path && existsSync(path));
}

/**
 * WebGPU on the CPU, for machines without a GPU. All parts have to use the same software driver: with only
 * the first flag, Chromium 159 loses its GPU process on a page that does no more than clear a canvas.
 */
export const SOFTWARE_GPU = ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader"];

/** Start a browser with a profile of its own. */
export async function launch(flags = []) {
  if (!findChrome()) throw new Error("There is no Chromium. Install one, or set CHROME_PATH");
  const profile = mkdtempSync(join(tmpdir(), "arcane-chrome-"));
  const child = spawn(findChrome(), [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
    "--disable-background-networking", "--disable-component-update", ...flags, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((found, failed) => {
    let log = "";
    child.stderr.on("data", (text) => {
      log += text;
      const match = /listening on (ws:\S+)/.exec(log);
      if (match) found(match[1]);
    });
    child.on("exit", () => failed(new Error(`Chromium ended:\n${log}`)));
  });

  const socket = new WebSocket(address);
  await new Promise((ready, failed) => { socket.onopen = ready; socket.onerror = failed; });
  const waiting = new Map();
  const listeners = new Map();
  let count = 0;
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (!id) return listeners.get(sessionId)?.(method, params);
    const { done, failed } = waiting.get(id);
    waiting.delete(id);
    if (error) failed(new Error(error.message));
    else done(result);
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((done, failed) => {
    waiting.set(++count, { done, failed });
    socket.send(JSON.stringify({ id: count, method, params, sessionId }));
  });

  return {
    version: (await send("Browser.getVersion")).product,
    /** Open an empty tab. Tabs behind it draw no more, except with `newWindow`. */
    async open({ width = 800, height = 600, scale = 1, touch = false, newWindow = false } = {}) {
      const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      const call = (method, params) => send(method, params, sessionId);
      const log = [];
      listeners.set(sessionId, (method, params) => {
        if (method === "Runtime.consoleAPICalled") log.push(`${params.type}: ${params.args.map(({ value, description }) => value ?? description).join(" ")}`);
        if (method === "Runtime.exceptionThrown") log.push(`exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
      });
      const resize = (width, height, scale = 1) =>
        call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
      // The computers of GitHub for macOS and Windows are set to move less
      const motion = call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
      await Promise.all([call("Page.enable"), call("Runtime.enable"), resize(width, height, scale), motion]);
      if (touch) {
        await call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      }

      const evaluate = async (expression) => {
        const { result, exceptionDetails } = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: false });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      };
      const until = async (expression, what = expression, seconds = 30) => {
        for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(20)) {
          const value = await evaluate(expression);
          if (value) return value;
        }
        throw new Error(`Waited ${seconds} s for: ${what}\n${log.join("\n")}`);
      };
      return {
        log, call, evaluate, until, resize,
        /** Go to an address, and wait for its document. */
        async go(url) {
          log.length = 0;
          await call("Page.navigate", { url });
          await until(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`, url, 90);
        },
        frames: (count) => evaluate(`new Promise((done) => {
          let left = ${count}; const next = () => left-- ? requestAnimationFrame(next) : done(true); next(); })`),
        /** Press a key, keep it down for some frames, and release it. */
        async key(key, { code = key, frames = 0 } = {}) {
          const text = key.length === 1 ? key : undefined;
          await call("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, text });
          if (frames) await this.frames(frames);
          await call("Input.dispatchKeyEvent", { type: "keyUp", key, code });
        },
        /**
         * A finger that goes down and up. The browser makes a mouse click of it, on a slow machine some
         * frames later. So wait for it, or the clicks of two taps can end up in one frame of the game.
         */
        async tap(x, y) {
          await this.evaluate(`void (window.clicked = new Promise((done) => addEventListener("mouseup", done, { once: true, capture: true })))`);
          await this.touches("touchStart", [{ x, y }]);
          await this.touches("touchEnd", []);
          await this.evaluate("window.clicked.then(() => true)");
        },
        touches: (type, points) => call("Input.dispatchTouchEvent", { type, touchPoints: points }),
        /** PNG bytes. */
        screenshot: async () => Buffer.from((await call("Page.captureScreenshot", { format: "png" })).data, "base64"),
        close: () => send("Target.closeTarget", { targetId }),
      };
    },
    async close() {
      const ended = new Promise((done) => (child.exitCode ?? child.signalCode) === null ? child.on("exit", done) : done());
      // Not awaited: on Windows a browser that closes can be gone before it answers
      send("Browser.close").catch(() => {});
      const timer = setTimeout(() => child.kill(), 10_000);
      await ended;
      clearTimeout(timer);
      socket.close();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
