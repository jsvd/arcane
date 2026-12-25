// The maps of bench-paths.mjs, bench-fields.mjs and bench-views.mjs. A map is { size, open }, where open has a 1 for
// every free tile, row by row. The same random stream gives the same map.

const grid = (size, fill) => ({ size, open: new Uint8Array(size * size).fill(fill) });

/** Half of the tiles are filled at random and then smoothed five times. */
export function caves(size, rng) {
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
export function rooms(size, rng) {
  const map = grid(size, 1);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (x % 8 === 0 || y % 8 === 0) map.open[y * size + x] = 0;
  for (let y = 0; y + 8 < size; y += 8) for (let x = 0; x + 8 < size; x += 8) {
    if (x > 0 && rng.float() < 0.7) map.open[(y + rng.int(1, 7)) * size + x] = 1;
    if (y > 0 && rng.float() < 0.7) map.open[y * size + x + rng.int(1, 7)] = 1;
  }
  return map;
}

/** Open ground where every eighth tile has a tree. */
export function trees(size, rng) {
  const map = grid(size, 1);
  map.open.forEach((_, i) => { map.open[i] = +(rng.float() > 0.125); });
  return map;
}

/** Ways one tile wide, with exactly one way between any two places. */
export function maze(size, rng) {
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
export function largestPart({ size, open }) {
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

/** The middle of a list of times or counts, which it sorts. */
export const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
