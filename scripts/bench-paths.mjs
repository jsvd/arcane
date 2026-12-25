// Node 24. How many paths take longer than a frame can spare?
// node scripts/bench-paths.mjs            200 paths on each kind of map and size
// node scripts/bench-paths.mjs --four     without diagonal steps
//
// It makes its own maps from fixed seeds, so every run searches the same paths between random tiles that are
// connected. Each path is timed five times, and the fastest counts, which other programs disturb least.
import { findPath } from "../runtime/pathfinding/index.ts";
import { createRng } from "../runtime/state/index.ts";

const LIMIT_MS = 2;
const PATHS = 200;
const diagonal = !process.argv.includes("--four");

const grid = (size, fill) => ({ size, open: new Uint8Array(size * size).fill(fill) });

/** Half of the tiles are filled at random and then smoothed five times. */
function caves(size, rng) {
  let map = grid(size, 0);
  map.open.forEach((_, i) => { map.open[i] = +(rng.float() > 0.45); });
  for (let round = 0; round < 5; round++) {
    const next = grid(size, 0);
    for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
      let open = 0;
      for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) open += map.open[(y + dy) * size + x + dx];
      next.open[y * size + x] = +(open >= 5);
    }
    map = next;
  }
  return map;
}

/** Rooms of 7 × 7 in rows, with walls one tile thick and a door in most of them. */
function rooms(size, rng) {
  const map = grid(size, 1);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (x % 8 === 0 || y % 8 === 0) map.open[y * size + x] = 0;
  for (let y = 0; y + 8 < size; y += 8) for (let x = 0; x + 8 < size; x += 8) {
    if (x > 0 && rng.float() < 0.7) map.open[(y + rng.int(1, 7)) * size + x] = 1;
    if (y > 0 && rng.float() < 0.7) map.open[y * size + x + rng.int(1, 7)] = 1;
  }
  return map;
}

/** Open ground where every eighth tile has a tree. */
function trees(size, rng) {
  const map = grid(size, 1);
  map.open.forEach((_, i) => { map.open[i] = +(rng.float() > 0.125); });
  return map;
}

/** Ways one tile wide, with exactly one way between any two places. */
function maze(size, rng) {
  const map = grid(size, 0);
  const way = [[1, 1]];
  map.open[size + 1] = 1;
  while (way.length > 0) {
    const [x, y] = way.at(-1);
    const next = [[2, 0], [0, 2], [-2, 0], [0, -2]].filter(([dx, dy]) =>
      x + dx > 0 && y + dy > 0 && x + dx < size - 1 && y + dy < size - 1 && !map.open[(y + dy) * size + x + dx]);
    if (next.length === 0) { way.pop(); continue; }
    const [dx, dy] = rng.pick(next);
    map.open[(y + dy / 2) * size + x + dx / 2] = map.open[(y + dy) * size + x + dx] = 1;
    way.push([x + dx, y + dy]);
  }
  return map;
}

/** Tiles that belong together, the largest group first found. Paths between them exist. */
function largestPart({ size, open }) {
  const seen = new Uint8Array(size * size);
  let best = [];
  for (let first = 0; first < open.length; first++) {
    if (!open[first] || seen[first]) continue;
    const part = [first];
    seen[first] = 1;
    for (const tile of part) for (const next of [tile % size > 0 ? tile - 1 : -1, tile % size < size - 1 ? tile + 1 : -1, tile - size, tile + size]) {
      if (open[next] && !seen[next]) { seen[next] = 1; part.push(next); }
    }
    if (part.length > best.length) best = part;
  }
  return best;
}

const at = (list, share) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
let slow = 0;
let all = 0;
console.log(`${PATHS} paths each, ${diagonal ? "8" : "4"} directions, Node ${process.version}. Tiles: how many the search looked at\n`);
console.log("| Map | Size | Tiles, half of the paths | Half of the paths | 99 in 100 | Slowest | Over 2 ms |\n| --- | --- | --- | --- | --- | --- | --- |");
for (const [name, make] of Object.entries({ caves, rooms, trees, maze })) for (const size of [64, 128, 256]) {
  const times = [];
  const explored = [];
  for (let path = 0; path < PATHS; path++) {
    const rng = createRng(1000 * size + Math.floor(path / 20)); // 10 maps with 20 paths each
    const map = make(size, rng);
    const tiles = largestPart(map);
    const ends = createRng(path);
    const [from, to] = [ends.pick(tiles), ends.pick(tiles)].map((tile) => ({ x: tile % size, y: Math.floor(tile / size) }));
    const level = { width: size, height: size, isWalkable: (x, y) => map.open[y * size + x] === 1 };
    let fastest = Infinity;
    for (let again = 0; again < 5; again++) {
      const before = performance.now();
      const result = findPath(level, from, to, { diagonal });
      fastest = Math.min(fastest, performance.now() - before);
      if (!result.found) throw new Error(`No path on ${name} ${size}, path ${path}`);
      if (again === 0) explored.push(result.explored);
    }
    times.push(fastest);
  }
  times.sort((a, b) => a - b);
  explored.sort((a, b) => a - b);
  const over = times.filter((ms) => ms > LIMIT_MS).length;
  slow += over;
  all += PATHS;
  console.log(`| ${name} | ${size} | ${at(explored, 0.5)} | ${at(times, 0.5).toFixed(2)} ms | ${at(times, 0.99).toFixed(2)} ms | ${times.at(-1).toFixed(2)} ms | ${over} |`);
}
console.log(`\n${slow} of ${all} paths take over ${LIMIT_MS} ms.`);
