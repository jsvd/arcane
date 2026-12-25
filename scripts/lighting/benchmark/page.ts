/** The benchmark in a browser: one tap, a minute, a table to copy. Nothing leaves the page. */
import { createBrowserMeter, sizesOf } from "./browser-meter.ts";
import type { BrowserMeter, Method } from "./browser-meter.ts";
import { measure } from "./measure.ts";
import type { Job, Run } from "./measure.ts";
import { ALLOWED, costAt, formatMs, nameOf, reportText, ROWS, sentence, warnings } from "./report.ts";
import type { About } from "./report.ts";
import { LAMPS, LIGHTS, NO_LIGHT, TYPICAL } from "./scene.ts";

const SECONDS = 55;

const STYLE = `
#light { position: fixed; inset: 0; overflow: auto; background: #19192a; font: 400 15px/1.4 system-ui, sans-serif;
  padding: max(12px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left)); }
#light > div { max-width: 460px; min-height: 100%; margin: auto; display: flex; flex-direction: column; justify-content: center; gap: 10px; }
#light h1, #light p { margin: 0; }
#light h1 { font-size: 21px; line-height: 1.25; text-wrap: balance; }
#light .small { font-size: 13px; color: #b9b5c9; }
#light .warning { color: #ffc46b; }
#light button { min-height: 48px; padding: 0 16px; border: 0; border-radius: 8px; font: 600 16px system-ui, sans-serif; color: #f4efe2; background: #34344f; }
#light button.main { color: #19192a; background: #ffc46b; }
#light button:focus-visible { outline: 3px solid #f4efe2; outline-offset: 2px; }
#light .row { display: flex; gap: 8px; }
#light .row button { flex: 1; }
#light .sizes button { min-height: 40px; font-size: 14px; }
#light .sizes button[aria-pressed=true] { background: #6b6ba8; }
#light progress { width: 100%; height: 12px; accent-color: #ffc46b; }
#light table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.2; font-variant-numeric: tabular-nums; }
#light th, #light td { padding: 3px 4px; text-align: right; font-weight: 400; white-space: nowrap; }
#light th:first-child { padding-left: 0; text-align: left; }
#light thead th { color: #b9b5c9; font-size: 13px; }
#light tbody tr { border-top: 1px solid #34344f; }
#light td i { font-style: normal; font-size: 11px; color: #b9b5c9; }
#light td.much { color: #ffc46b; }
#light textarea { width: 100%; height: 9em; box-sizing: border-box; font: 12px ui-monospace, monospace; }
@media (max-width: 380px) {
  #light table { font-size: 13px; }
  #light th, #light td { padding: 3px 2px; }
  #light td i { font-size: 10px; }
}
@media (orientation: landscape) and (max-height: 560px) {
  #light > .result { max-width: 860px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); gap: 4px 20px; align-content: center; }
  #light .result .numbers { grid-area: 1 / 2 / span 9; align-self: center; }
  #light .result h1 { font-size: 18px; }
  #light .result th, #light .result td { padding: 1.5px 4px; }
}`;

const { document, window, navigator, performance, location, URLSearchParams } = globalThis as any;

/** An element with attributes and children. Text is never read as HTML. */
function make(tag: string, attributes: Record<string, unknown> = {}, ...children: any[]): any {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "onclick") element.onclick = value;
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false) element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

async function deviceName(): Promise<string> {
  try {
    const { model, platform, platformVersion } = await navigator.userAgentData.getHighEntropyValues(["model", "platform", "platformVersion"]);
    return [model, [platform, platformVersion].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  } catch {
    return "not told, see the browser"; // Only Chromium has this
  }
}

/** `?method=slope` or `?method=timestamps` forces a way to take the time, and `?seconds=20` a shorter test. */
export function showPage(): void {
  const query = new URLSearchParams(location.search);
  const asked = query.get("method");
  const wanted: Method | undefined = asked === "slope" || asked === "timestamps" ? asked : undefined;
  const seconds = Number(query.get("seconds")) || SECONDS;

  const box = make("section", { id: "light", "aria-live": "polite" });
  document.head.append(make("style", {}, STYLE));
  // The canvas stays below, because its size is what a game gets
  document.body.append(box);
  const show = (kind: string, ...children: any[]) => {
    box.replaceChildren(make("div", { class: kind }, ...children));
    box.scrollTop = 0;
  };

  const showStart = () => show("start",
    make("h1", {}, "What does light cost this device?"),
    make("p", {}, `Arcane draws ground and rooms in ${LIGHTS.length} kinds of light and times the graphics chip. This takes about a minute.`),
    make("p", {}, "Keep the page in front, and do not charge the phone. It may get warm."),
    make("button", { class: "main", onclick: () => void run() }, "Start"),
    make("p", { class: "small" }, "Nothing is sent anywhere. At the end you can copy the result."));

  const showError = (error: unknown) => show("error",
    make("h1", {}, "It did not work"), make("p", { class: "warning" }, error instanceof Error ? error.message : String(error)),
    make("p", { class: "small" }, navigator.userAgent), make("button", { onclick: showStart }, "Back"));

  async function run(): Promise<void> {
    let stopped = false;
    const failures: string[] = [];
    const bar = make("progress", { max: 1, value: 0, "aria-label": "Progress" });
    const doing = make("p", { class: "small", "aria-live": "off" }, "Getting ready");
    show("running", make("h1", {}, "Timing the light"), bar, doing, make("button", { onclick: () => { stopped = true; } }, "Stop"));
    // Without this a phone may switch its screen off, which pauses the page
    const awake = await navigator.wakeLock?.request("screen").catch(() => null);
    let meter: BrowserMeter | undefined;
    try {
      const { width, height } = document.querySelector("canvas").getBoundingClientRect();
      const sizes = sizesOf({ width, height }, window.devicePixelRatio);
      meter = await createBrowserMeter(sizes, (message) => failures.push(message), wanted);
      const jobs = sizes.flatMap((_, size) => LIGHTS.map((light): Job => ({ size, light })));
      if ((await meter.picture({ size: 0, light: TYPICAL })).every((value, i) => i % 4 === 3 || value < 20)) {
        throw new Error("The picture stayed black, so there is nothing to time.");
      }
      let shown = 0;
      const result = await measure(jobs, meter, {
        seconds, now: () => performance.now() / 1000, random: Math.random, stopped: () => stopped || failures.length > 0,
        progress(part, { light }, round) {
          // Drawing the page takes the same chip, so not too often
          if (performance.now() - shown < 500) return;
          shown = performance.now();
          bar.value = Math.min(part, 0.99);
          doing.textContent = `${round ? `Round ${round}` : "Warming up"}: ${nameOf(light)}`;
        },
      });
      if (failures.length) throw new Error(failures[0]);
      if (!result.rounds.length) return showStart();
      show("result", ...resultView(result, {
        device: await deviceName(), gpu: meter.gpu, browser: navigator.userAgent, sizes, method: methodOf(meter), stopped,
        interruptions: meter.interruptions,
      }, () => void run()));
    } catch (error) {
      showError(failures[0] ?? error);
    } finally {
      awake?.release();
      meter?.close();
    }
  }

  showStart();
}

/** What a run found, as the children of the page. */
export function resultView(result: Run, about: About, again: () => void): any[] {
  const numbers = make("div", { class: "numbers" });
  const answer = make("h1");
  const sizes = make("div", { class: "row sizes" }, ...about.sizes.map(({ name }, size) => make("button", { onclick: () => choose(size) }, name)));
  const choose = (size: number) => {
    answer.textContent = sentence(result, size);
    [...sizes.children].forEach((button, i) => button.setAttribute("aria-pressed", i === size));
    numbers.replaceChildren(tableOf(result, size));
  };
  choose(0);
  const copy = make("button", { class: "main" }, "Copy result");
  copy.onclick = async () => {
    const text = reportText(result, about);
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "Copied";
    } catch {
      // Some browsers forbid it. The text can still be copied by hand
      const area = make("textarea", { readonly: true, "aria-label": "Result" }, text);
      copy.replaceWith(area);
      area.select();
    }
  };
  return [answer, ...(about.sizes.length > 1 ? [sizes] : []), numbers,
    make("p", { class: "small" }, `Milliseconds that light adds to a frame, and how much they vary. Orange: more than ${ALLOWED} ms.`),
    ...warnings(result, about).map((text) => make("p", { class: "small warning" }, text)),
    make("p", { class: "small" }, about.method),
    make("div", { class: "row" }, copy, make("button", { onclick: again }, "Again"))];
}

function methodOf({ method, reason, rounded }: BrowserMeter): string {
  return method === "timestamps"
    ? `Timed by the graphics chip itself${rounded ? ", which the browser rounds to 0.1 ms" : ""}.`
    : `Timed from outside, as the extra time for extra pictures (${reason}).`;
}

function tableOf(run: Run, size: number): any {
  const cell = (light: (typeof LIGHTS)[number], span = 1) => {
    const { ms, spread } = costAt(run, size, light);
    return make("td", { class: ms > ALLOWED ? "much" : "", colspan: span },
      formatMs(ms), ...(Number.isNaN(ms) ? [] : [make("i", {}, ` ±${formatMs(spread)}`)]));
  };
  return make("table", {},
    make("thead", {}, make("tr", {}, make("th", {}, "Kind, boxes"), ...LAMPS.map((lamps) => make("th", { scope: "col" }, `${lamps} lamp${lamps > 1 ? "s" : ""}`)))),
    make("tbody", {}, ...ROWS.map(({ title, lights }) => make("tr", {}, make("th", { scope: "row" }, title),
      ...(lights.length === 1 ? [make("td"), cell(lights[0]), make("td")] : lights.map((light) => cell(light))))),
    make("tr", {}, make("th", { scope: "row" }, "The picture alone"), cell(NO_LIGHT, LAMPS.length))));
}
