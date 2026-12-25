// Node 24. When many figures walk to one goal, what does one distance field cost, and a path for each of them?
// node scripts/bench-fields.mjs            4 and 8 directions, every tile costs the same
// node scripts/bench-fields.mjs --costs    tiles cost from 1 to 4
//
// 200 figures stand on random tiles of the maps of bench-maps.mjs. Both ways have to give the same total cost, or it
// stops. Times are medians of 15 runs after 5 to warm up.
import { distanceField, findPath } from "../runtime/pathfinding/index.ts";
import { createRng } from "../runtime/state/index.ts";
import { caves, largestPart, maze, median, rooms, trees } from "./bench-maps.mjs";

const FIGURES = 200;
const hasCosts = process.argv.includes("--costs");

/** The median time and the last result. */
function timed(work) {
  const times = [];
  let result;
  for (let run = 0; run < 20; run++) {
    const before = performance.now();
    result = work();
    if (run >= 5) times.push(performance.now() - before);
  }
  return { ms: median(times), result };
}

console.log(`${FIGURES} figures to one goal, ${hasCosts ? "tiles cost 1 to 4" : "all tiles cost the same"}, Node ${process.version}\n`);
console.log("| Map | Size | Directions | A path for each | One field | The field pays from |\n| --- | --- | --- | --- | --- | --- |");
for (const [name, make] of Object.entries({ caves, rooms, trees, maze })) for (const size of [32, 64, 128]) for (const diagonal of [false, true]) {
  const rng = createRng(1000 * size);
  const map = make(size, rng);
  const costs = map.open.map(() => rng.int(1, 4));
  const grid = {
    width: size, height: size, isWalkable: (x, y) => map.open[y * size + x] === 1,
    ...(hasCosts ? { cost: (x, y) => costs[y * size + x] } : {}),
  };
  const tiles = largestPart(map);
  const somewhere = () => { const tile = rng.pick(tiles); return { x: tile % size, y: Math.floor(tile / size) }; };
  const goal = somewhere();
  const figures = Array.from({ length: FIGURES }, somewhere);

  const paths = timed(() => figures.reduce((sum, figure) => sum + findPath(grid, figure, goal, { diagonal }).cost, 0));
  const field = timed(() => {
    const toGoal = distanceField(grid, [goal], { diagonal });
    return figures.reduce((sum, figure) => { toGoal.next(figure); return sum + toGoal.at(figure.x, figure.y); }, 0);
  });
  if (Math.abs(paths.result - field.result) > 1e-6) throw new Error(`${name} ${size}: the paths cost ${paths.result}, and the field says ${field.result}`);
  const pays = Math.ceil(field.ms / (paths.ms / FIGURES));
  console.log(`| ${name} | ${size} | ${diagonal ? 8 : 4} | ${paths.ms.toFixed(2)} ms | ${field.ms.toFixed(2)} ms | ${pays} figures |`);
}
