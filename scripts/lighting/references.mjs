// The brute-force references of the balcony scene, kept in LIGHT_CACHE, by default a folder in the system's temporary folder.
// Delete it after changing the scene. All of them take about five minutes on two cores and 65 MB.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { threadId } from "node:worker_threads";
import { reference } from "./reference.ts";
import { HEIGHT, surfacesOf, WIDTH } from "./view.ts";

export const SAMPLES = 256;
const cache = process.env.LIGHT_CACHE ?? join(tmpdir(), "arcane-light-references");
const size = WIDTH * HEIGHT;

/** Frames that show the same have one reference, and so has a frame that only the camera changes. */
export const keyOf = ({ state: { torch, hero, variant } }, seed = 0) => `${variant}-${torch.x}-${hero.x}-${hero.y}-${SAMPLES}-${seed}.bin`;

export function loadReference(shot, seed = 0) {
  mkdirSync(cache, { recursive: true });
  const file = join(cache, keyOf(shot, seed));
  if (!existsSync(file)) {
    const { direct, bounce } = reference(surfacesOf(shot.state), shot.state, SAMPLES, seed);
    const both = new Float32Array(size * 2);
    both.set(direct);
    both.set(bounce, size);
    const unfinished = `${file}.${process.pid}.${threadId}`;
    writeFileSync(unfinished, both);
    renameSync(unfinished, file);
  }
  const bytes = readFileSync(file);
  const both = new Float32Array(bytes.buffer, bytes.byteOffset, size * 2);
  const [direct, bounce] = [both.slice(0, size), both.slice(size)];
  return { direct, bounce, light: direct.map((light, i) => light + bounce[i]) };
}
