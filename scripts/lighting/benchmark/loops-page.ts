/** The benchmark as a page that compares the loops over boxes. See loops.ts. */
import { drawText, onFrame } from "../../../runtime/rendering/index.ts";
import { showLoops } from "./page.ts";

if ("document" in globalThis) showLoops();
else onFrame(() => drawText("Only a page can change its shader. Build it with runtime/browser/build.mjs", 20, 20));
