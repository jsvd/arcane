# Procedural Generation

## Wave Function Collapse

Generate tile-based levels with adjacency and structural constraints.

```typescript
import { generate } from "@arcane/runtime/procgen";
import { reachability, minCount, maxCount } from "@arcane/runtime/procgen";

// Tile IDs (numeric)
const FLOOR = 0, WALL = 1, DOOR = 2, CHEST = 3;
const ANY = [FLOOR, WALL, DOOR, CHEST];

const result = generate({
  tileset: {
    tiles: {
      // For each side: which tiles may be there
      [FLOOR]: { north: ANY, east: ANY, south: ANY, west: ANY },
      [WALL]:  { north: [FLOOR, WALL, DOOR], east: [FLOOR, WALL, DOOR], south: [FLOOR, WALL, DOOR], west: [FLOOR, WALL, DOOR] },
      [DOOR]:  { north: [FLOOR], east: [WALL], south: [FLOOR], west: [WALL] }, // a gap in a wall
      [CHEST]: { north: [FLOOR], east: [FLOOR], south: [FLOOR], west: [FLOOR] },
    },
    weights: { [FLOOR]: 60, [WALL]: 15, [DOOR]: 6, [CHEST]: 1 }, // how often each is chosen, 1 if left out
  },
  width: 30,
  height: 20,
  constraints: [
    reachability((tileId) => tileId !== WALL),  // all non-wall tiles must be connected
    minCount(DOOR, 2),
    maxCount(CHEST, 5),
  ],
  seed: 42,
  maxRetries: 100, // levels to throw away before it gives up. These rules take about 7
});

if (result.success && result.grid) {
  for (let y = 0; y < result.grid.height; y++) {
    for (let x = 0; x < result.grid.width; x++) {
      const tileId = result.grid.tiles[y][x];
    }
  }
}
```

### How large a level can be

A level is made in one call, so the game stands still until it is done. These are times on one computer with Node 24, for tiles where nearly always one fits:

| Cells | 4 kinds of tiles | 16 kinds | 60 kinds |
| --- | --- | --- | --- |
| 64×64 | 5 ms | 10 ms | 0.14 s |
| 128×128 | 26 ms | 48 ms | 0.35 s |
| 256×256 | 0.19 s | 0.3 s | 1.5 s |

- **Anything above a few milliseconds belongs behind a loading screen** or at the start of a level, not into a turn.
- **Every retry costs a whole level.** A constraint is checked when the level is complete, and a level that fails is thrown away. `result.retries` says how often that happened. Constraints that hardly any level meets by chance, such as `border(WALL)` or exactly two doors where ten are usual, use up `maxRetries` and give no level. Change the weights, or do it yourself afterwards: put the level inside a frame of walls.
- **Tiles that rarely fit together get worse with size.** When no tile is left for a cell, the generator takes back its last choices, at most `maxBacktracks` times (1000). With 24 random kinds of tiles and five kinds of edges, 32×32 mostly worked and 64×64 never did. Add tiles that join the others, or make several small levels and put them side by side.

## Constraints

- `border(tile)` -- throws away levels where an edge is another tile. It does not set the edges, so nearly no level passes if other tiles can be there
- `reachability(walkableFn)` -- all cells matching predicate must be connected via flood fill
- `minCount(tile, n)` -- at least n instances
- `maxCount(tile, n)` -- at most n instances
- `exactCount(tile, n)` -- exactly n instances

## Validation

Run gameplay-specific checks after generation:

```typescript
import { validateLevel, generateAndTest } from "@arcane/runtime/procgen";

// validateLevel checks constraints against a generated grid
const valid = validateLevel(result.grid!, [
  (grid) => {
    let doors = 0;
    for (const row of grid.tiles) for (const t of row) if (t === DOOR) doors++;
    return doors >= 2;
  },
]);

// generateAndTest runs multiple generations and tests each one
const testResult = generateAndTest({
  wfc: { tileset: { tiles: { /* ... */ } }, width: 30, height: 20, seed: 42 },
  iterations: 50,
  testFn: (grid) => { /* return true if level passes */ return true; },
});
// testResult.passed, testResult.failed, testResult.generationFailures
```

## Replacing bad levels

`regenerate` works with any generator, also your own. It tries other seeds until a level has no problem, or the attempts run out.

```typescript
import { regenerate } from "@arcane/runtime/procgen";

const { found, rejected } = regenerate(42, {
  attempts: 5,
  generate: (seed) => createDungeon(seed),
  problem: (dungeon) => (hasWayOut(dungeon) ? null : "no way to the stairs"),
});
const dungeon = found?.level ?? FALLBACK_LEVEL;   // found is null when all five were bad
// rejected lists the levels that were thrown away, the original seed first: [{ seed, reason }]
```
