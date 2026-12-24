/**
 * Starts a game in a web page: `node scripts/build-browser.mjs` writes a page that calls {@link start}.
 * No engine module may be imported here that needs a host, because the host is made first.
 */
import type { FrameInput, Host } from "../host/types.ts";
import { createAudioPlayer } from "./audio.ts";
import type { AudioPlayer } from "./audio.ts";
import { createPageHost } from "./host.ts";
import { PageInput } from "./input.ts";
import { createRenderer } from "./renderer.ts";
import type { Shaders } from "./renderer.ts";
import { createWebStorage } from "./storage.ts";
import { UNSUPPORTED } from "./unsupported.ts";
import type { Unsupported } from "./unsupported.ts";

export type Game = {
  /** Load the entry module of the game. */
  load(): Promise<unknown>;
  /** Address of the folder with the files of the game. */
  files: string;
  /** Text files to fetch before the game starts. */
  texts: readonly string[];
  shaders: Shaders;
  /** The built-in font as hexadecimal digits, 8 bytes for each glyph. */
  glyphs: string;
  /** Only in debug builds: gets everything that a tool may want to look at. */
  debug?: (page: DebugPage) => void;
};

export type DebugPage = {
  host: Host; audio: AudioPlayer; gpu: string;
  readonly unsupported: readonly Unsupported[];
  readonly problems: readonly string[];
  /** Milliseconds since the page was opened when the game was loaded, and when its first frame was drawn. */
  readonly loaded: number; readonly firstFrame: number;
  /** Milliseconds of script in each of the last frames. */
  readonly scriptTimes: readonly number[];
};

/** Longest time that one frame may take for the game, as in the native window. */
const MAX_FRAME = 0.25;

export async function start({ load, files, texts, shaders, glyphs, debug }: Game): Promise<void> {
  const { document, navigator, window, performance, fetch, AudioContext, createImageBitmap, URL } = globalThis as any;
  const canvas = document.querySelector("canvas");
  const message = document.querySelector("#message");
  const problems: string[] = [];
  const unsupported: Unsupported[] = [];
  let stopped = false;

  /** For the player: the game cannot go on. */
  const stop = (text: string) => {
    if (stopped) return;
    stopped = true;
    problems.push(text);
    message.textContent = text;
    message.hidden = false;
  };
  /** For the developer: something is missing, and the game goes on without it. */
  const fail = (text: string) => {
    problems.push(text);
    console.error(`[arcane] ${text}`);
  };
  const report = (what: Unsupported) => {
    unsupported.push(what);
    console.warn(`[arcane] Not supported in a browser: ${what.feature}. ${what.effect}`);
  };
  window.addEventListener("gamepadconnected", () => report({ feature: "gamepads", effect: UNSUPPORTED.gamepads }), { once: true });
  window.addEventListener("error", ({ message: text }: any) => stop(`The game stopped. ${text}`));
  window.addEventListener("unhandledrejection", ({ reason }: any) => stop(`The game stopped. ${reason}`));

  if (!window.isSecureContext) return stop("This game needs WebGPU, which browsers only offer on https pages.");
  if (!navigator.gpu) return stop("This game needs WebGPU, which this browser does not have.");
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return stop("This game needs WebGPU, and this browser found no graphics device for it.");
  const device = await adapter.requestDevice();
  device.lost.then(({ message: text }: any) => stop(`The graphics device was lost. Reload the page to go on. ${text}`));
  device.addEventListener("uncapturederror", ({ error }: any) => fail(error.message));

  const fetchFile = async (path: string) => {
    const response = await fetch(files + path.split("/").map(encodeURIComponent).join("/"));
    if (!response.ok) throw new Error(`${response.status} for "${path}". Was it built with --include ${path}?`);
    return response;
  };

  const input = new PageInput();
  let dt = 0;
  const readInput = (): FrameInput => {
    const scale = window.devicePixelRatio;
    // A hidden page can have no size, which no GPU texture can
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    return input.read(dt, { width, height, scale });
  };

  const audio = createAudioPlayer(new AudioContext(), fail);
  const host = createPageHost({
    readInput, audio, fail, fetchFile,
    renderer: createRenderer(navigator.gpu, device, canvas, shaders, fail),
    // Asked for each time, because a browser that forbids storage throws here
    storage: createWebStorage(() => window.localStorage, `arcane:${new URL(".", document.baseURI).pathname}:`),
    glyphs: Uint8Array.from(glyphs.match(/../g)!, (byte) => parseInt(byte, 16)),
    texts: new Map<string, string>(await Promise.all(texts.map(async (path) => [path, await (await fetchFile(path)).text()] as const))),
    decodeImage: (blob) => createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" }),
    unsupported: report,
  });
  listen(window, canvas, input, audio);
  // runtime/host/index.ts takes it from here
  window.__arcaneHost = host;
  await load();
  delete window.__arcaneHost;

  const loaded = performance.now();
  let firstFrame = 0;
  const scriptTimes: number[] = [];
  let last: number | null = null;
  const frame = (now: number) => {
    if (stopped) return;
    dt = last === null ? 0 : Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const before = performance.now();
    try {
      window.__frameCallback?.();
    } catch (error) {
      console.error(error);
      return stop(`The game stopped. ${error}`);
    }
    if (!firstFrame) {
      firstFrame = performance.now();
      performance.mark("arcane:first-frame");
    }
    if (debug) {
      scriptTimes.push(performance.now() - before);
      if (scriptTimes.length > 600) scriptTimes.shift();
    }
    window.requestAnimationFrame(frame);
  };
  window.requestAnimationFrame(frame);

  debug?.({
    host, audio, unsupported, problems, loaded, scriptTimes, get firstFrame() { return firstFrame; },
    gpu: [adapter.info.vendor, adapter.info.architecture, adapter.info.description].filter(Boolean).join(" "),
  });
}

/** Pass the events of the page on. A tap also clicks, because browsers turn it into mouse events. */
function listen(window: any, canvas: any, input: PageInput, audio: AudioPlayer): void {
  const box = () => canvas.getBoundingClientRect();
  const touch = (event: any) => input.touch(event.targetTouches, box());
  window.addEventListener("keydown", (event: any) => {
    audio.unlock();
    if (input.keyDown(event)) event.preventDefault();
  });
  window.addEventListener("keyup", (event: any) => input.keyUp(event));
  window.addEventListener("mousemove", (event: any) => input.mouseMove(event, box()));
  window.addEventListener("mouseup", (event: any) => input.mouseUp(event.button));
  canvas.addEventListener("mousedown", (event: any) => {
    audio.unlock();
    input.mouseMove(event, box());
    input.mouseDown(event.button);
  });
  canvas.addEventListener("contextmenu", (event: any) => event.preventDefault());
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) canvas.addEventListener(type, touch, { passive: true });
  canvas.addEventListener("touchend", () => audio.unlock());
  window.addEventListener("blur", () => input.releaseAll());
}
