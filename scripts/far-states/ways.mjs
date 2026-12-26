/** Three ways to play the same number of steps. Each calls `look` with every new state, in order. */
import { registerHooks } from "node:module";
import { checkRandomPlay } from "../../runtime/testing/index.ts";
import { playFar } from "./far.ts";

/**
 * @typedef {{ game: any, options?: unknown, cell(state: any): string, seed: number, steps: number, length: number }} Play
 * `length` is the longest random game.
 * @typedef {(before: any, after: any) => void} Look
 */

/** `checkRandomPlay` as it is, with as many games as it takes. An invariant looks on, and nothing else is promised. */
function random({ game, options, seed, steps, length }, look) {
  let looked = 0;
  for (let runs = Math.ceil(steps / length); looked < steps; runs = Math.ceil(runs * Math.max(1.2, 1.1 * steps / looked))) {
    let taken = 0;
    const watched = { ...game, invariants: [{
      id: "look", description: "Looks on",
      step({ before, after }) {
        // With more runs the same games come again first
        if (++taken > looked && looked < steps) { looked++; look(before, after); }
        return true;
      },
    }] };
    checkRandomPlay(watched, { seed, options, runs, steps: length });
  }
}

function far({ game, options, cell, seed, steps }, look) {
  playFar(game, { seed, options, cell, steps, look });
}

// `sampleGame` has one seed and one number of steps, so load it once for each seed with others. The rest is as it is.
const SAMPLE = new URL("../../runtime/testing/sample.ts", import.meta.url).href;
registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    const [file, query] = url.split("?");
    if (file !== SAMPLE || !query) return loaded;
    const wanted = new URLSearchParams(query);
    let source = String(loaded.source);
    for (const [from, to] of [
      ["SEED = 1, STEPS = 6000,", `SEED = ${wanted.get("seed")}, STEPS = ${wanted.get("steps")},`],
      ["LIMIT_MS = 5000", "LIMIT_MS = Infinity"],
      ["world = _runStep(watching, world, actions).world;", "{ const was = world.state; world = _runStep(watching, world, actions).world; globalThis._look(was, world.state); }"],
    ]) {
      if (source.split(from).length !== 2) throw new Error(`sample.ts changed: it no longer has "${from}" once`);
      source = source.replace(from, to);
    }
    return { ...loaded, source };
  },
});

async function sample({ game, options, seed, steps }, look) {
  const { sampleGame } = await import(`${SAMPLE}?seed=${seed}&steps=${steps}`);
  globalThis._look = look;
  const played = sampleGame(game, { seed, options }).steps;
  if (played !== steps) throw new Error(`sampleGame played ${played} of ${steps} steps`);
}

/** @type {Record<"random" | "far" | "sample", (play: Play, look: Look) => void | Promise<void>>} */
export const ways = { random, far, sample };
