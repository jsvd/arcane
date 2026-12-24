/**
 * The benchmark in a native window, where a script cannot ask the graphics chip. It draws the picture so often on top of
 * itself in a render target that the display has to wait, and takes the time between frames.
 */
import { beginRenderTarget, createRenderTarget, drawSprite, drawText, endRenderTarget, getDeltaTime, onFrame, setBackgroundColor } from "../../../runtime/rendering/index.ts";
import { measure } from "./measure.ts";
import type { Job, Meter } from "./measure.ts";
import { nameOf, reportText, sentence } from "./report.ts";
import { loadScene, LIGHTS } from "./scene.ts";
import type { Light } from "./scene.ts";

export const WINDOW_SIZE = { name: "1280 × 720", width: 1280, height: 720, viewport: { width: 1280, height: 720 } };
/** Frames that began before the work changed. Up to two wait in the queue of the display. */
const SETTLE = 3;
const FRAMES = 5;
/** The engine reports no longer frame. */
const LONGEST_FRAME = 0.25;

/** Drives frames: `draw` runs in each, and `time` waits for them. */
export function createWindowMeter(size: { width: number; height: number }) {
  const draw = loadScene();
  const target = createRenderTarget(size.width, size.height);
  let waiting: { light: Light; copies: number; frame: number; seconds: number; done: (ms: number) => void } | null = null;
  /** Seconds that the measurement ran. */
  let clock = 0;

  const meter: Meter & { frame(): void; now(): number } = {
    overhead: true, maxCopies: 1000, target: 20,
    // Well below the longest frame. Near it only the lucky frames would count, and the result would be too small
    longest: 150,
    time: ({ light }, copies) => new Promise((done) => { waiting = { light, copies, frame: 0, seconds: 0, done }; }),
    now: () => clock,
    frame() {
      const dt = getDeltaTime();
      clock += dt;
      if (!waiting) return;
      if (waiting.frame++ > SETTLE) waiting.seconds += dt;
      const tooSlow = waiting.frame > SETTLE + 1 && dt >= LONGEST_FRAME;
      if (tooSlow || waiting.frame > SETTLE + FRAMES) {
        const { done, seconds, frame } = waiting;
        waiting = null;
        done(tooSlow ? NaN : seconds / (frame - SETTLE - 1) * 1000);
        return;
      }
      beginRenderTarget(target);
      draw(waiting.light, size, waiting.copies);
      endRenderTarget();
      // The window shows a small copy, so that nobody can leave the target out
      drawSprite({ textureId: target, x: 10, y: 60, w: 320, h: 180 });
    },
  };
  return meter;
}

/** Global illumination is worked out once for a window, however much is drawn, so it cannot be timed this way. */
const lights = LIGHTS.filter(({ kind }) => kind !== "gi");

export function showWindow(): void {
  const meter = createWindowMeter(WINDOW_SIZE);
  let lines = ["Timing the light"];
  onFrame(() => {
    meter.frame();
    setBackgroundColor({ r: 0.1, g: 0.1, b: 0.16 });
    lines.forEach((line, i) => drawText(line, 10, 10 + i * 20, { scale: 1, screenSpace: true }));
  });
  void measure(lights.map((light): Job => ({ size: 0, light })), meter, {
    seconds: 90, now: meter.now, random: Math.random, stopped: () => false,
    progress(part, { light }, round) {
      lines = [`${Math.round(Math.min(part, 0.99) * 100)}%  ${round ? `Round ${round}` : "Warming up"}: ${nameOf(light)}`];
    },
  }).then((run) => {
    lines = ["Done. The numbers are in the terminal.", sentence(run, 0)];
    console.log(reportText(run, {
      device: "not told", gpu: "not told", browser: "none, a native window", sizes: [WINDOW_SIZE], stopped: false, interruptions: 0,
      method: "Time between frames that are too full for the display, as the extra time for extra pictures. Less exact than in a browser.",
    }));
  }, (error) => {
    lines = ["It did not work. See the terminal."];
    console.error(String(error));
  });
}
