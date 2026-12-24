// Node 24. The settings that a game would choose for the engine as it is, and the ambient light of each floor.
// node scripts/lighting/fit.mjs > scripts/lighting/fitted.json
//
// Both are fitted to the first frame with a closed floor. This is the best case for the simple methods, since
// a game has no reference to fit to.
import { play } from "./balcony.ts";
import { engineGi } from "./engine-gi.ts";
import { wrong } from "./measure.ts";
import { engine } from "./methods.ts";
import { reference } from "./reference.ts";
import { surfacesOf } from "./view.ts";

const [{ state }] = play("closed");
const surfaces = surfacesOf(state);
const { direct, bounce } = reference(surfaces, state, 576);
const right = direct.map((light, i) => light + bounce[i]);
const pixels = [...surfaces.pixels];

/** Change one setting at a time until nothing gets better. */
function fit(start, steps, error) {
  let best = { settings: start, error: error(start) };
  let scale = 1;
  while (scale > 1 / 16) {
    const next = Object.entries(steps).flatMap(([name, step]) => [-1, 1].map((sign) =>
      ({ ...best.settings, [name]: Math.max(0, best.settings[name] + sign * step * scale) })))
      .map((settings) => ({ settings, error: error(settings) })).sort((a, b) => a.error - b.error)[0];
    if (next.error < best.error) best = next;
    else scale /= 2;
  }
  return best;
}

const round = ({ settings, error }) => ({
  ...Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, Math.round(value * 1e4) / 1e4])), wrong: Math.round(error * 100) / 100,
});
const starts = [120, 200, 300].map((radius) => ({ radius, intensity: 1, ambient: 0.05, gi: 0 }));
const best = (found) => found.sort((a, b) => a.error - b.error)[0];
const plain = best(starts.map((start) => fit(start, { radius: 40, intensity: 0.4, ambient: 0.04 }, (settings) =>
  wrong(pixels, engine(surfaces, state, settings, "flat").light, right))));
const lit = best([...starts, plain.settings].map((start) => fit({ ...start, gi: 0.5 }, { radius: 40, intensity: 0.4, ambient: 0.04, gi: 0.4 }, (settings) =>
  wrong(pixels, engine(surfaces, state, settings, "flat", engineGi(state, settings).light).light, right))));

const sums = [[0, 0], [0, 0]];
surfaces.pixels.forEach((pixel, i) => {
  sums[surfaces.storeys[i]][0] += bounce[pixel];
  sums[surfaces.storeys[i]][1]++;
});
console.log(JSON.stringify({ engine: round(plain), engineWithGi: round(lit), ambient: sums.map(([sum, count]) => Math.round(sum / count * 1e5) / 1e5) }, null, 2));
