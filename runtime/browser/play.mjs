// Node 24. Open a browser build in Chromium as a phone does, play it with fingers and keys, and take pictures.
//
//   node runtime/browser/play.mjs <folder of the build> [steps] [--size upright] [--pictures .arcane/page]
//                                 [--start level=3] [--reduced-motion]
//
//   npm run web && node runtime/browser/play.mjs dist/web '["title", {"tap":[195,500]}, {"wait":1}, "rooms"]'
//
// Steps happen in order. A text takes a picture with this name. Places are CSS pixels of the page:
//
//   {"tap": [x, y]}                       a finger, down and up
//   {"hold": [[x, y], …], "for": 1}       fingers that stay down for so many seconds. With "to": [[x, y], …] they slide there
//                                         first, and with "picture": "name" there is a picture before they are lifted
//   {"key": "Enter", "for": 0.5}          a key
//   {"wait": 2}                           seconds
//   {"frames": 60}                        stops the clock of the page, and plays so many frames of a 60th of a second. A slow
//                                         computer then loses none. From there on time only passes in these steps
//   {"reload": true}                      opens the page again. What it saved is still there
//   {"print": "document.title"}           prints the value of an expression. After a build with --debug it can ask the game:
//                                         "__arcaneAgent.observe()", and --start passes on what the game starts with
//
// Sizes: upright, sideways, small and tablet with touch, desk without, or 412x915. The first two have the notch of an iPhone.
// It ends with code 1 if the page has an error. A script of yours can import openPage() for more, such as a whole game.
//
// It draws on the processor, so no graphics card is needed, and its speed says nothing about a phone.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { launch, serve, SOFTWARE_GPU } from "./chrome.mjs";

/** Sizes of the page. `insets`: what the notch, the corners and the line at the bottom take. */
const SIZES = {
  upright: { width: 390, height: 844, scale: 2, touch: true, insets: { top: 47, bottom: 34 } },
  sideways: { width: 844, height: 390, scale: 2, touch: true, insets: { left: 47, right: 47, bottom: 21 } },
  small: { width: 360, height: 640, scale: 2, touch: true },
  tablet: { width: 820, height: 1180, scale: 1, touch: true },
  desk: { width: 1280, height: 720, scale: 1, touch: false },
};

function sizeOf(name) {
  if (Object.hasOwn(SIZES, name)) return SIZES[name];
  const [, width, height] = /^(\d+)x(\d+)$/.exec(name) ?? [];
  if (!width) throw new Error(`There is no size "${name}". Use ${Object.keys(SIZES).join(", ")}, or for example 412x915`);
  return { width: +width, height: +height, scale: 2, touch: true };
}

/** A little more than a tick at 60 a second, so that no tick is lost to rounding. In milliseconds. */
export const FRAME = 16.6668;

/** Lets the page run as it is, until `__stopClock()`. Then `__play(ms)` calls its frame once, so much later. */
const CLOCK = `{
  const real = requestAnimationFrame.bind(window);
  let calls = [], at = null, seen = 0;
  window.requestAnimationFrame = (call) => at === null ? real((now) => { seen = now; call(now); }) : calls.push(call);
  window.__stopClock = () => new Promise((done) => { at ??= 0; real(() => real(() => { at ||= seen; done(true); })); });
  // Chromium hands over a finger that moves only with the next real frame
  window.__play = (ms) => new Promise((done) => real(() => { at += ms; const now = calls; calls = []; for (const call of now) call(at); done(true); }));
}`;

/** Read a build from its folder. */
function filesOf(folder) {
  const root = resolve(folder);
  if (!existsSync(join(root, "index.html"))) throw new Error(`${root} has no index.html. Build the page first: npm run web`);
  return { get: (name) => { const path = join(root, name); return path.startsWith(root) && existsSync(path) && statSync(path).isFile() ? readFileSync(path) : undefined; } };
}

/**
 * Open a build, wait for its first frame, and return what a script needs to play it.
 *
 * @param {string | { get(name: string): Uint8Array | undefined }} build The folder, or the `files` of `buildBrowser()`.
 * @param {{ size?: string, query?: string, reducedMotion?: boolean }} [options] `query`: start options for a debug build, such as "level=3".
 *
 * @example
 * const page = await openPage("dist/web");
 * await page.stopClock();
 * for (const { touches, frames } of game) await page.play({ touches, frames });  // fingers as { id, x, y }
 * console.log(await page.evaluate("Object.entries(localStorage)"), page.problems);
 * await page.close();
 */
export async function openPage(build, { size = "upright", query = "", reducedMotion = false } = {}) {
  const { insets, touch, ...rest } = sizeOf(size);
  const server = await serve({ "/": typeof build === "string" ? filesOf(build) : build });
  let browser;
  try {
    browser = await launch([...SOFTWARE_GPU, "--mute-audio", "--hide-scrollbars"]);
    const tab = await browser.open({ ...rest, touch });
    if (insets) await tab.call("Emulation.setSafeAreaInsetsOverride", { insets });
    if (reducedMotion) await tab.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await tab.call("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
    const problems = [];
    /** Errors that the page has told so far, and what it says to the player if the game cannot go on. */
    const collect = async () => {
      problems.push(...tab.log.splice(0).filter((line) => /^(error|warning|exception)/.test(line)));
      const message = await tab.evaluate(`document.querySelector("#message")?.hidden === false && document.querySelector("#message").textContent`);
      if (message && !problems.includes(message)) problems.push(message);
      return problems;
    };
    const load = async () => {
      await tab.go(`${server.url}/${query && `?${query}`}`);
      await tab.until(`performance.getEntriesByName("arcane:first-frame").length > 0 || document.querySelector("#message")?.hidden === false`, "the first frame", 60);
      await collect();
    };
    await load();

    let before = [];
    let held = [];
    return {
      /** What went wrong in the page. Call `collect()` for the latest. */
      problems, collect,
      /** Any expression, in the page. */
      evaluate: tab.evaluate,
      /** Wait until an expression is true. */
      until: tab.until,
      /** What the DevTools protocol of Chromium offers. */
      call: tab.call,
      async reload() {
        before = held = [];
        await load();
      },
      /** The bytes of a PNG. */
      picture: tab.screenshot,
      stopClock: () => tab.evaluate("__stopClock()"),
      /**
       * Set the fingers `{ id, x, y }` and keys that are down now, and play so many frames. Whoever is not named any more is
       * lifted. Without `frames` the clock of the page goes on. With it, call `stopClock()` before.
       */
      async play({ touches = [], keys = [], frames = 0 }) {
        for (const key of held) if (!keys.includes(key)) await tab.call("Input.dispatchKeyEvent", { type: "keyUp", ...named(key) });
        for (const key of keys) if (!held.includes(key)) await tab.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...named(key) });
        held = [...keys];
        // Chromium wants to hear about those that are lifted, and then about all that are down
        const lifted = before.filter(({ id }) => !touches.some((finger) => finger.id === id));
        const isNew = touches.some(({ id }) => !before.some((finger) => finger.id === id));
        if (lifted.length) await tab.touches("touchEnd", lifted);
        if (touches.length && JSON.stringify(touches) !== JSON.stringify(before)) await tab.touches(isNew ? "touchStart" : "touchMove", touches);
        before = touches.map((finger) => ({ ...finger }));
        for (let i = 0; i < frames; i++) await tab.evaluate(`__play(${FRAME})`);
      },
      async close() {
        await collect();
        await browser.close();
        await server.close();
      },
    };
  } catch (error) {
    await browser?.close();
    await server.close();
    throw error;
  }
}

const named = (key) => ({ key: key === "Space" ? " " : key, code: key });

const STEPS = ["tap", "hold", "key", "wait", "frames", "reload", "print"];

/** Do what the steps say. `take` gets the pictures, and `print` the values. */
export async function playSteps(page, steps, { take, print }) {
  let isStopped = false;
  /** A moment, on whichever clock the page has. */
  const pass = async (seconds) => {
    if (!isStopped) return sleep(seconds * 1000);
    for (let i = 0; i < Math.round(seconds * 60); i++) await page.evaluate(`__play(${FRAME})`);
  };
  for (const step of steps) {
    if (typeof step === "string") {
      await take(step, await page.picture());
      continue;
    }
    const kind = STEPS.find((name) => step?.[name] !== undefined);
    if (!kind) throw new Error(`Nobody knows the step ${JSON.stringify(step)}. There are ${STEPS.join(", ")}, and a text for a picture`);
    const fingers = (places) => places.map(([x, y], i) => ({ id: i + 1, x, y }));
    if (kind === "tap") {
      await page.play({ touches: fingers([step.tap]) });
      await pass(0.1);
      await page.play({});
      await pass(0.2);
    } else if (kind === "hold") {
      await page.play({ touches: fingers(step.hold) });
      await pass(0.05);
      if (step.to) await page.play({ touches: fingers(step.to) });
      await pass(step.for ?? 0.3);
      if (step.picture) await take(step.picture, await page.picture());
      await page.play({});
      await pass(0.05);
    } else if (kind === "key") {
      await page.play({ keys: [step.key] });
      await pass(step.for ?? 0.1);
      await page.play({});
      await pass(0.05);
    } else if (kind === "wait") await pass(step.wait);
    else if (kind === "frames") {
      if (!isStopped) await page.stopClock();
      isStopped = true;
      await page.play({ frames: step.frames });
    } else if (kind === "reload") {
      isStopped = false;
      await page.reload();
    } else print(await page.evaluate(step.print));
  }
}

if (import.meta.main) {
  try {
    const { values, positionals: [folder, text = '["start"]', ...more] } = parseArgs({
      allowPositionals: true,
      options: { size: { type: "string" }, pictures: { type: "string" }, start: { type: "string" }, "reduced-motion": { type: "boolean" } },
    });
    if (!folder || more.length) throw new Error("Usage: node runtime/browser/play.mjs <folder of the build> [steps as JSON] [--size upright] [--pictures <folder>] [--start level=3] [--reduced-motion]");
    let steps;
    try {
      steps = JSON.parse(text);
    } catch (error) {
      throw new Error(`The steps are not JSON: ${error.message}`);
    }
    if (!Array.isArray(steps)) throw new Error("The steps have to be a list, such as '[\"start\"]'");
    const pictures = values.pictures ?? ".arcane/page";
    const page = await openPage(folder, { size: values.size, query: values.start, reducedMotion: values["reduced-motion"] });
    try {
      await playSteps(page, steps, {
        take(name, png) {
          const path = join(pictures, `${name}.png`);
          mkdirSync(join(path, ".."), { recursive: true });
          writeFileSync(path, png);
          console.log(path);
        },
        print: (value) => console.log(JSON.stringify(value)),
      });
    } finally {
      await page.close();
    }
    for (const problem of page.problems) console.error(`page: ${problem}`);
    if (page.problems.some((problem) => !problem.startsWith("warning"))) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
