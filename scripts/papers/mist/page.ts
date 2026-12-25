/** The page of the demo: the gatehouse drawn by the engine, the mist over it, and a switch to judge the difference. */
import { createRenderer } from "../../../runtime/browser/renderer.ts";
import { NO_GAMEPAD } from "../../../runtime/browser/input.ts";
import { host } from "../../../runtime/host/index.ts";
import type { FrameInput, FrameOutput } from "../../../runtime/host/types.ts";
import { _finishFrame } from "../../../runtime/rendering/loop.ts";
import { createMist, STEP } from "./mist.ts";
import type { Gust, Image, Kind, Look, Mist } from "./mist.ts";
import { createScene, PICTURE } from "./scene.ts";
import type { Cover, Point } from "./scene.ts";

const KINDS: [Kind, string][] = [["flows", "Makes way"], ["plain", "Ignores you"], ["none", "No mist"]];
const LOOKS: [Look, string][] = [["soft", "Smooth"], ["pixels", "Pixel art"]];

const STYLE = `
#mist { position: fixed; inset: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; background: #15161f; font: 400 15px/1.35 system-ui, sans-serif; color: #f4efe2;
  padding: env(safe-area-inset-top, 0) env(safe-area-inset-right, 0) env(safe-area-inset-bottom, 0) env(safe-area-inset-left, 0); }
#mist .stage { position: relative; min-width: 0; min-height: 0; }
#mist canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
#mist .panel { padding: 10px 12px 12px; display: grid; gap: 10px; max-width: 520px; width: 100%; box-sizing: border-box; margin: 0 auto; }
#mist p { margin: 0; }
#mist .small { font-size: 13px; color: #b9b5c9; min-height: 1.35em; font-variant-numeric: tabular-nums; }
#mist .row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
#mist button { min-height: 48px; padding: 0 6px; border: 0; border-radius: 8px; font: 600 15px/1.15 system-ui, sans-serif; color: #f4efe2; background: #2c2e42; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
#mist button[aria-pressed=true] { background: #f1c27a; color: #1b1a22; }
#mist button:focus-visible { outline: 3px solid #f4efe2; outline-offset: 2px; }
#mist button:disabled { opacity: 0.5; }
#mist .error { position: absolute; inset: 0; display: grid; place-content: center; padding: 2em; text-align: center; }
@media (orientation: landscape) and (max-height: 560px) {
  #mist { grid-template: minmax(0, 1fr) / minmax(0, 1fr) 250px; }
  #mist .panel { align-content: center; }
  #mist .row { grid-auto-flow: row; }
}`;

const { document, window, navigator, performance, ResizeObserver } = globalThis as any;

function make(tag: string, attributes: Record<string, unknown> = {}, ...children: any[]): any {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "function") element[name] = value;
    else element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

export function showPage(): void {
  const stage = make("div", { class: "stage" });
  const note = make("p", { class: "small", role: "status" });
  const fail = (error: unknown) => {
    console.error(String(error));
    stage.append(make("p", { class: "error", role: "alert" }, error instanceof Error ? error.message : String(error)));
  };
  document.head.append(make("style", {}, STYLE));
  document.querySelector("main").replaceChildren();
  void run(stage, note, fail).catch(fail);
}

async function run(stage: any, note: any, fail: (error: unknown) => void): Promise<void> {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("This browser found no graphics device.");
  const device = await adapter.requestDevice();
  device.addEventListener("uncapturederror", ({ error }: any) => fail(error.message));
  device.lost.then(({ reason, message }: any) => { if (reason !== "destroyed") fail(`The graphics device was lost. Reload the page. ${message}`); });

  // --- The engine draws the scene into a texture instead of the canvas ---

  const canvas = make("canvas");
  stage.append(canvas);
  const context = canvas.getContext("webgpu");
  const format = navigator.gpu.getPreferredCanvasFormat();
  // Both in linear light, as the renderer of the engine does it
  const seen = `${format}-srgb`;
  const surface = { width: 0, height: 0, texture: null as any, getContext: () => ({ configure() {}, getCurrentTexture: () => surface.texture }) };
  const renderer = createRenderer(navigator.gpu, device, surface, fail);
  const images = new Map<string, Image>();
  const load = host.load.bind(host);
  host.load = (asset) => {
    const id = load(asset);
    if (asset.type === "pixels") {
      renderer.addPixels(id, asset, { smooth: false, srgb: !asset.raw });
      images.set(asset.name, asset);
    } else if (asset.type === "color") renderer.addPixels(id, { width: 1, height: 1, rgba: new Uint8Array([asset.r, asset.g, asset.b, asset.a]) }, { smooth: false, srgb: true });
    else fail(`The demo cannot load a ${asset.type}`);
    return id;
  };
  let frame: FrameOutput | null = null;
  host.submitFrame = (shown) => { frame = shown; };

  // --- What the player sees ---

  const scene = createScene();
  let kind: Kind = "flows";
  let gust: (Gust & { left: number }) | null = null;
  let scale = 1, ratio = 1;
  let camera: Point = { x: 0, y: 0 };
  const resize = () => {
    ratio = Math.min(window.devicePixelRatio, 3);
    const [w, h] = [Math.max(Math.round(stage.clientWidth * ratio), 1), Math.max(Math.round(stage.clientHeight * ratio), 1)];
    if (surface.texture && w === surface.width && h === surface.height) return;
    Object.assign(canvas, { width: w, height: h });
    surface.texture?.destroy();
    const texture = device.createTexture({ size: [w, h], format, usage: 16 | 4, viewFormats: [seen] });
    Object.assign(surface, { width: w, height: h, texture });
    context.configure({ device, format, viewFormats: [seen], alphaMode: "opaque", usage: 16 });
    // Whole numbers of pixels for each pixel of the art, or it gets uneven
    scale = Math.max(1, Math.floor(Math.min(w / PICTURE.w, h / PICTURE.h) + 0.1));
    camera = { x: Math.round(PICTURE.x - (w / scale - PICTURE.w) / 2), y: Math.round(PICTURE.y - (h / scale - PICTURE.h) / 2) };
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  const drawScene = (): Cover[] => {
    const input: FrameInput = {
      dt: STEP, viewport: { width: surface.width / ratio, height: surface.height / ratio, scale: ratio }, keysDown: [], keysPressed: [], typedText: "",
      mouse: { x: 0, y: 0, down: [], pressed: [] }, gamepad: NO_GAMEPAD, touches: [],
    };
    const covers = scene.draw({ ...camera, zoom: scale / ratio });
    _finishFrame();
    renderer.render(frame!, input);
    return covers;
  };
  scene.step(STEP);
  // The first picture loads the images. The mist needs the outlines of those that can hide it
  const names = new Set(drawScene().map(({ image }) => image));
  const outlines = new Map([...images].filter(([name]) => names.has(name)));
  const mist = createMist(device, outlines, seen, fail);

  const step = () => {
    scene.step(STEP);
    if (gust && (gust.left -= STEP) <= 0) gust = null;
    if (kind === "flows") mist.step(scene.bodies, gust);
    else mist.pass();
  };
  const show = () => {
    const covers = drawScene();
    mist.set(kind, frame!.lighting, covers);
    const encoder = device.createCommandEncoder();
    mist.show(encoder, surface.texture.createView({ format: seen }), context.getCurrentTexture().createView({ format: seen }), camera, scale, kind);
    device.queue.submit([encoder.finish()]);
  };
  const swing = () => { gust = { x: scene.hero.x, y: scene.hero.y, reach: 34, power: 16, left: 0.14 }; };

  // --- Fingers, mouse and keys ---

  const pixelOf = ({ clientX, clientY }: any): Point => {
    const { left, top } = canvas.getBoundingClientRect();
    return { x: camera.x + (clientX - left) * ratio / scale, y: camera.y + (clientY - top) * ratio / scale };
  };
  canvas.addEventListener("pointerdown", (event: any) => {
    canvas.setPointerCapture(event.pointerId);
    scene.goTo(pixelOf(event));
  });
  canvas.addEventListener("pointermove", (event: any) => { if (event.buttons) scene.goTo(pixelOf(event)); });
  const held = new Set<string>();
  const steer = () => {
    const axis = (less: string, more: string) => Number(held.has(more)) - Number(held.has(less));
    const way = { x: axis("ArrowLeft", "ArrowRight"), y: axis("ArrowUp", "ArrowDown") };
    if (way.x || way.y) scene.goTo(null);
    scene.steer(way);
  };
  window.addEventListener("keydown", (event: any) => {
    if (event.key.startsWith("Arrow")) { held.add(event.key); steer(); event.preventDefault(); }
    if (event.key === " " && event.target.tagName !== "BUTTON") { swing(); event.preventDefault(); }
  });
  window.addEventListener("keyup", (event: any) => { held.delete(event.key); steer(); });
  window.addEventListener("blur", () => { held.clear(); steer(); });

  const buttons = KINDS.map(([name, text]) => make("button", { "aria-pressed": String(name === kind), onclick: () => choose(name) }, text));
  const choose = (name: Kind) => {
    kind = name;
    buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(KINDS[i][0] === name)));
  };
  const looks = LOOKS.map(([name, text], i) => make("button", { "aria-pressed": String(i === 0), onclick: () => {
    mist.setLook(name);
    looks.forEach((button, k) => button.setAttribute("aria-pressed", String(k === i)));
  } }, text));
  let timing = false;
  const measure = make("button", { onclick: async () => {
    timing = measure.disabled = true;
    note.textContent = "Timing the graphics chip";
    try {
      const [air, picture] = [await time(mist.run), await time(mist.paint)];
      note.textContent = `On this device: ${air.toFixed(2)} ms to move the air, ${picture.toFixed(2)} ms to draw the mist`;
    } finally {
      timing = measure.disabled = false;
    }
  } }, "Time it");
  document.querySelector("body").append(make("section", { id: "mist" }, stage, make("div", { class: "panel" },
    make("p", {}, "Drag to walk: the mist opens before you, closes behind you and flows around walls."),
    make("div", { class: "row", role: "group", "aria-label": "Mist" }, ...buttons),
    make("div", { class: "row", role: "group", "aria-label": "Look of the mist" }, ...looks),
    make("div", { class: "row" }, make("button", { onclick: swing }, "Swing the sword"), measure), note)));
  resize();

  // --- What it costs ---

  /**
   * Milliseconds of the graphics chip for one piece of work. Three times as many cost more by twice as many, so the
   * time that every submit takes does not count.
   */
  async function time(work: (encoder: any) => void, repeats = 7): Promise<number> {
    const once = async (copies: number) => {
      const encoder = device.createCommandEncoder();
      for (let i = 0; i < copies; i++) work(encoder);
      const commands = encoder.finish();
      await device.queue.onSubmittedWorkDone();
      const start = performance.now();
      device.queue.submit([commands]);
      await device.queue.onSubmittedWorkDone();
      return performance.now() - start;
    };
    let copies = 1;
    while (copies < 256 && await once(copies) < 12) copies *= 2;
    const costs: number[] = [];
    for (let i = 0; i < repeats; i++) {
      const few = await once(copies);
      costs.push((await once(copies * 3) - few) / (copies * 2));
    }
    return costs.sort((a, b) => a - b)[Math.floor(repeats / 2)];
  }

  // --- The loop: steps of the same length, whatever the display does ---

  let last = performance.now(), waiting = 0;
  let byHand = false;
  const loop = (at: number) => {
    window.requestAnimationFrame(loop);
    // At most three steps, so that a slow device gets slow mist and not a slower one still
    waiting = Math.min(waiting + (at - last) / 1000, STEP * 3);
    last = at;
    if (timing || byHand) return;
    for (; waiting >= STEP; waiting -= STEP) step();
    show();
  };
  window.requestAnimationFrame(loop);

  /** For check.mjs: play by hand, read the grid, and try other sizes. */
  window.mistDemo = {
    scene, mist, device, time, choose, swing,
    byHand() { byHand = true; },
    play(steps: number) { for (let i = 0; i < steps; i++) step(); show(); },
    createMist: (options: object) => createMist(device, outlines, seen, fail, options),
    prepare(other: Mist) {
      other.step(scene.bodies, null);
      other.set("flows", frame!.lighting, drawScene());
      return other;
    },
  };
}
