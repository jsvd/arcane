// Plays a game for a few seconds without a window and prints the images and sounds that it asked for. For gallery.mjs.
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import "../node.mjs";

const path = resolve(process.argv[2]);
process.chdir(dirname(path)); // Assets are relative to the entry file
const { headless } = await import("../host/index.ts");
const { playFrame } = await import("../testing/frames.ts");
const KEYS = ["Enter", "Space", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
let stopped = null;
try {
  await import(pathToFileURL(path).href);
  for (let i = 0; i < 300; i++) {
    const key = KEYS[Math.floor(i / 20) % KEYS.length];
    playFrame({ keysDown: [key], keysPressed: i % 20 === 0 ? [key] : [] });
  }
} catch (error) {
  stopped = String(error?.message ?? error).split("\n")[0];
}
process.stdout.write(`\n${JSON.stringify({ files: [...headless.files], stopped })}\n`);
process.exit(0); // A game may have started a timer
