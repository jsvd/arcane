/**
 * Mist that makes way for people, on the gatehouse. A demo outside the engine, for docs/audits/2d-techniques.md.
 *
 *   node runtime/browser/build.mjs scripts/papers/mist/index.ts --out dist/mist --title "Mist in the gatehouse"
 */
import { onFrame } from "../../../runtime/rendering/index.ts";
import { showPage } from "./page.ts";
import { createScene, PICTURE } from "./scene.ts";

if ("document" in globalThis) showPage();
else {
  // The build plays this without a window. There is no mist in a native window either
  const scene = createScene();
  onFrame(() => {
    scene.step(1 / 60);
    scene.draw({ x: PICTURE.x, y: PICTURE.y, zoom: 2 });
  });
}
