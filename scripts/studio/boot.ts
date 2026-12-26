/** Starts the page. The host of the engine has to exist before anything of the engine is loaded, so page.ts comes later. */
import { start } from "../../runtime/browser/start.ts";

const { document, window } = globalThis as any;
void start({
  load: () => import("./page.ts"),
  // The images, sounds and texts of the game, which only the local server has
  files: `${document.baseURI.replace(/[^/]*$/, "")}files/`, texts: JSON.parse(document.body.dataset.texts ?? "[]"),
  layout: { touchControls: { buttons: [], directions: {}, diagonals: false, stick: null }, minViewport: { width: 0, height: 0 }, maxPixelRatio: null, background: { r: 0.1, g: 0.1, b: 0.16 } },
  debug: (page) => { window.__arcanePage = page; },
});
