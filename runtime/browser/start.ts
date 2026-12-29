/**
 * Starts a game in a web page: `node runtime/browser/build.mjs` writes a page that calls {@link start}.
 * No engine module may be imported here that needs a host, because the host is made first.
 */
import type { FrameInput, FrameOutput, Host } from "../host/types.ts";
import { createAudioPlayer } from "./audio.ts";
import type { AudioPlayer } from "./audio.ts";
import { createControls } from "./controls.ts";
import { PageGamepads } from "./gamepad.ts";
import { createPageHost } from "./host.ts";
import { fitViewport, PageInput, takesText } from "./input.ts";
import type { Box } from "./input.ts";
import { glyphs } from "./native.ts";
import { createRenderer } from "./renderer.ts";
import { createWebStorage } from "./storage.ts";
import { STRANGE_GAMEPAD } from "./unsupported.ts";
import type { Unsupported } from "./unsupported.ts";
import { chooseLanguage, ENGLISH } from "./words.ts";
import type { AllWords } from "./words.ts";

type Layout = Pick<FrameOutput, "touchControls" | "minViewport" | "maxPixelRatio" | "background" | "fullscreen">;

export type Game = {
  /** Load the entry module of the game. */
  load(): Promise<unknown>;
  /** Address of the folder with the files of the game. */
  files: string;
  /** Text files to fetch before the game starts. */
  texts: readonly string[];
  /** What surrounds the picture in the first frame, so that nothing moves when it is drawn. */
  layout: Layout;
  /** What the page itself says, by language. English if left out. */
  words?: AllWords;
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

/** Milliseconds until the player is told that the browser does not answer. Some never do, without a graphics card. */
const PATIENCE = 5000;

/** Longest time that one frame may take for the game, as in the native window. */
const MAX_FRAME = 0.25;

export async function start({ load, files, texts, layout, words, debug }: Game): Promise<void> {
  const { document, navigator, window, performance, fetch, AudioContext, createImageBitmap, URL } = globalThis as any;
  const canvas = document.querySelector("canvas");
  const message = document.querySelector("#message");
  const problems: string[] = [];
  const unsupported: Unsupported[] = [];
  let stopped = false;

  const root = document.documentElement;
  // Without words of its own, a page may have set its language itself
  if (words) root.lang = chooseLanguage(words, navigator.languages ?? []);
  const spoken = words ?? { en: ENGLISH };
  // A game that lets the player choose sets the language of the page, so ask for it each time
  const say = () => spoken[chooseLanguage(spoken, [root.lang])];
  if (words) document.querySelector("nav").setAttribute("aria-label", say().controls);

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
  window.addEventListener("gamepadconnected", ({ gamepad }: any) => {
    if (gamepad.mapping !== "standard" && !unsupported.includes(STRANGE_GAMEPAD)) report(STRANGE_GAMEPAD);
  });
  window.addEventListener("error", ({ message: text }: any) => stop(`${say().stopped} ${text}`));
  window.addEventListener("unhandledrejection", ({ reason }: any) => stop(`${say().stopped} ${reason}`));

  if (!window.isSecureContext) return stop(say().notSecure);
  if (!navigator.gpu) return stop(say().noWebGPU);
  const slow = window.setTimeout(() => {
    if (stopped) return;
    message.textContent = say().noAnswer;
    message.hidden = false;
  }, PATIENCE);
  const adapter = await navigator.gpu.requestAdapter();
  const device = await adapter?.requestDevice();
  window.clearTimeout(slow);
  message.hidden = !stopped;
  if (!device) return stop(say().noDevice);
  device.lost.then(({ message: text }: any) => stop(`${say().deviceLost} ${text}`));
  device.addEventListener("uncapturederror", ({ error }: any) => fail(error.message));

  const fetchFile = async (path: string) => {
    const response = await fetch(files + path.split("/").map(encodeURIComponent).join("/"));
    if (!response.ok) throw new Error(`${response.status} for "${path}". Was it built with --include ${path}?`);
    return response;
  };

  const input = new PageInput();
  const gamepads = new PageGamepads();
  const connectedPads = () => {
    try {
      return navigator.getGamepads();
    } catch {
      return []; // The page is in a frame that must not ask
    }
  };
  const find = (selector: string) => document.querySelector(selector);
  const controls = createControls({ root: find("nav"), cross: find("#cross"), stick: find("#stick"), buttons: find("#buttons") }, (finger, keys) => {
    audio.unlock();
    input.hold(finger, keys);
  }, (axes) => input.push(axes));
  let { minViewport, maxPixelRatio } = layout;
  const arrange = (next: Layout) => {
    controls.show(next.touchControls);
    ({ minViewport, maxPixelRatio } = next);
    // The frame runs so soon after a key or a tap that the browser still counts it as the wish of the player
    if (next.fullscreen === true) document.documentElement.requestFullscreen?.().catch(() => {});
    if (next.fullscreen === false && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const { r, g, b } = next.background;
    // Around the picture: beside the notch, and behind the buttons
    document.documentElement.style.background = `rgb(${r * 255} ${g * 255} ${b * 255})`;
  };
  arrange(layout);

  let dt = 0;
  /** The frame that runs now is the one in which the player leaves. */
  let leaving = false;
  /** CSS pixels for each logical pixel of the game. */
  let pictureScale = 1;
  const wholeScreen = window.matchMedia("(display-mode: fullscreen)");
  const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const readInput = (): FrameInput => {
    // A hidden page can have no size, which no GPU texture can
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    const { viewport, scale, picture } = fitViewport({ width, height }, minViewport, window.devicePixelRatio, maxPixelRatio);
    if (canvas.width !== picture.width) canvas.width = picture.width;
    if (canvas.height !== picture.height) canvas.height = picture.height;
    pictureScale = scale;
    const gamepad = gamepads.read(connectedPads());
    if (gamepad.pressed.length) audio.unlock();
    const touchDevice = document.body.classList.contains("touch");
    return { ...input.read(dt, viewport, gamepad), touchDevice, reducedMotion: lessMotion.matches, leaving, fullscreen: !!document.fullscreenElement || wholeScreen.matches };
  };

  const audio = createAudioPlayer(new AudioContext(), fail);
  const host = createPageHost({
    readInput, arrange, audio, fail, fetchFile,
    renderer: createRenderer(navigator.gpu, device, canvas, fail),
    // Asked for each time, because a browser that forbids storage throws here
    storage: createWebStorage(() => window.localStorage, `arcane:${new URL(".", document.baseURI).pathname}:`),
    glyphs: Uint8Array.from(glyphs.match(/../g)!, (byte) => parseInt(byte, 16)),
    texts: new Map<string, string>(await Promise.all(texts.map(async (path) => [path, await (await fetchFile(path)).text()] as const))),
    decodeImage: (blob) => createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" }),
    unsupported: report,
  });
  const box = (): Box => {
    const { left, top } = canvas.getBoundingClientRect();
    return { left, top, scale: pictureScale };
  };
  const release = () => {
    controls.release();
    input.releaseAll();
  };
  listen(window, canvas, input, audio, box, release);
  // runtime/host/index.ts takes it from here
  window.__arcaneHost = host;
  // For whoever tests a debug build, as `--set` of the commands. Players cannot choose
  const given = debug ? Object.fromEntries(new URL(window.location.href).searchParams) : {};
  window.__arcaneStart = { given, known: [] };
  await load();
  delete window.__arcaneHost;
  const { known } = window.__arcaneStart;
  delete window.__arcaneStart;
  for (const name of Object.keys(given)) if (!known.includes(name)) fail(`The game has no start option "${name}". It has ${known.join(", ") || "none"}`);

  const loaded = performance.now();
  let firstFrame = 0;
  const scriptTimes: number[] = [];
  let last: number | null = null;
  const play = () => {
    try {
      window.__frameCallback?.();
    } catch (error) {
      console.error(error);
      stop(`${say().stopped} ${error}`);
    }
  };
  // Browsers say the one, the other, or both. A hidden page gets no frames, so this one runs at once
  let away = false;
  const leave = () => {
    if (away || stopped || last === null) return;
    away = leaving = true;
    dt = 0;
    release();
    play();
    leaving = false;
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) leave(); });
  window.addEventListener("pagehide", leave);
  const frame = (now: number) => {
    if (stopped) return;
    away = false;
    dt = last === null ? 0 : Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const before = performance.now();
    play();
    if (stopped) return;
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
function listen(window: any, canvas: any, input: PageInput, audio: AudioPlayer, box: () => Box, release: () => void): void {
  const { document } = window;
  // Controls for fingers are only for screens that are touched
  const useTouch = () => document.body.classList.add("touch");
  if (window.matchMedia("(pointer: coarse)").matches) useTouch();
  else window.addEventListener("touchstart", useTouch, { once: true, passive: true });
  const touch = (event: any) => input.touch(event.targetTouches, box());
  window.addEventListener("keydown", (event: any) => {
    audio.unlock();
    // Inside a shadow tree, the window only hears about its host
    if (!takesText(event.composedPath()[0]) && input.keyDown(event)) event.preventDefault();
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
  // A page that is not in front does not hear about releases
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
}
