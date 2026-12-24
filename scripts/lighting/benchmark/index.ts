/**
 * What light costs a real graphics chip, for docs/audits/lighting-elevation.md.
 *
 *   node runtime/browser/build.mjs scripts/lighting/benchmark/index.ts --out dist/light --title "Light benchmark"
 *   arcane dev scripts/lighting/benchmark/index.ts
 */
import { showPage } from "./page.ts";
import { showWindow } from "./window-meter.ts";

if ("document" in globalThis) showPage();
else showWindow();
