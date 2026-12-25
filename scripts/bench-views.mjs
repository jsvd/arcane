// Node 24. What does a look around cost, and how often does one figure see another that does not see it?
// node scripts/bench-views.mjs [radius, 8 if left out]
//
// It compares fieldOfView of the engine with the older view that the six-turn encounter of the roguelike keeps, from
// every free tile of dungeons and of the maps of bench-maps.mjs. The older one also fills two maps for the demo.
import { fieldOfView } from "../runtime/pathfinding/index.ts";
import { createRng } from "../runtime/state/index.ts";
import { blocksVision, generateDungeon } from "../demos/roguelike/dungeon.ts";
import { computeFOV } from "../demos/roguelike/fov.ts";
import { caves, maze, median, rooms, trees } from "./bench-maps.mjs";

const radius = Number(process.argv[2] ?? 8);
if (!(radius > 0)) throw new Error("Use: node scripts/bench-views.mjs [radius]");
const FLOOR = 1;
const WALL = 0;

const dungeon = (_size, rng) => generateDungeon(rng, 40, 30);
const tiled = (make) => (size, rng) => {
  const { open } = make(size, rng);
  return { width: size, height: size, rooms: [], tiles: Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => (open[y * size + x] ? FLOOR : WALL))) };
};
const looks = {
  "older": (map) => ({ x, y }) => { const { visible } = computeFOV(map, x, y, radius); return (tx, ty) => visible[ty][tx]; },
  "fieldOfView": (map) => {
    const grid = { width: map.width, height: map.height, blocksSight: (x, y) => blocksVision(map.tiles[y][x]) };
    return (from) => fieldOfView(grid, from, radius).has;
  },
};

console.log(`Radius ${radius}, 10 maps of each kind, Node ${process.version}\n`);
console.log("| Map | View | One look | Pairs of free tiles where at least one sees the other | One-sided |\n| --- | --- | --- | --- | --- |");
for (const [name, make] of Object.entries({ dungeon, caves: tiled(caves), rooms: tiled(rooms), trees: tiled(trees), maze: tiled(maze) })) {
  const maps = Array.from({ length: 10 }, (_, seed) => make(33, createRng(seed + 1)));
  for (const [view, lookIn] of Object.entries(looks)) {
    const times = [];
    let [pairs, oneSided] = [0, 0];
    for (const map of maps) {
      const look = lookIn(map);
      const free = map.tiles.flatMap((row, y) => row.flatMap((tile, x) => (blocksVision(tile) ? [] : [{ x, y }])));
      let seen;
      for (let run = 0; run < 6; run++) {
        const before = performance.now();
        seen = free.map(look);
        if (run > 0) times.push((performance.now() - before) * 1000 / free.length);
      }
      for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++) {
        const [there, back] = [seen[a](free[b].x, free[b].y), seen[b](free[a].x, free[a].y)];
        if (there || back) pairs++;
        if (there !== back) oneSided++;
      }
    }
    console.log(`| ${name} | ${view} | ${median(times).toFixed(1)} µs | ${pairs} | ${oneSided}, ${(100 * oneSided / pairs).toFixed(1)}% |`);
  }
}
