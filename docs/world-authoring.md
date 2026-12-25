# World Authoring

## Code-Defined Scenes

Arcane has no visual scene editor. No `.tscn` files. No drag-and-drop. Scenes are TypeScript code.

**Implemented APIs today:**
- **Tilemaps**: `createTilemap()`, `setTile()`, `drawTilemap()` from `@arcane/runtime/rendering`
- **Scene manager**: `createScene()`, `pushScene()`, `popScene()` from `@arcane/runtime/scenes`
- **Procedural generation**: Wave Function Collapse (WFC) from `@arcane/runtime/procgen`
- **Levels as data**: `compileLevel()` from `@arcane/runtime/spatial`, for rooms with height, named places and stairs

## Levels as Data

`compileLevel` turns plain data into a level that rules, drawing and agents share. It refuses a level that is broken and says where.

```typescript
import { compileLevel, TILE_UNITS as T } from "@arcane/runtime/spatial";

export const crypt = compileLevel({
  legend: {
    ".": "floor",
    "o": "hole",
    "#": { name: "wall", height: 2 * T },
  },
  rooms: [
    { id: "crypt", map: ["######", "#....#", "#....#", "####.#"] },
    { id: "gallery", at: [0, 4], z: T, map: ["......", "..oo.."] },
  ],
  blocks: [{ id: "step", room: "crypt", at: [4, 3], height: T / 2 }],
  connections: [{ id: "stairs", kind: "stairs", path: [{ room: "crypt", at: [4, 2] }, "step", { room: "gallery", at: [4, 0] }] }],
  walker: { height: 96, uses: ["stairs"] },
  entrance: { id: "hero", room: "crypt", at: [1, 1] },
  exits: [{ id: "balcony", room: "gallery", at: [0, 1] }],
  places: [{ id: "ghoul", room: "gallery", at: [5, 1] }],
  decoration: [{ id: "moss", room: "crypt", density: 0.4 }],
});
```

| Part of the source | What it becomes |
| --- | --- |
| `rooms` | One floor for each, with the ID of the room. `at` is its first tile in the level and `z` its height in units |
| `legend` | `"floor"`, `"hole"`, or a named kind of wall. All tiles of one kind in a room are one solid, here `crypt.wall`, so its ID stays when the map changes |
| `blocks` | One solid each, for what rules or stairs refer to. `at` and `size` count in tiles and allow fractions, for thin walls |
| `connections` | Ways such as stairs, over blocks and parts of floors |
| `entrance`, `exits`, `places` | A [spot](spatial.md#data) for each ID, such as `crypt.places.ghoul`. A mistyped ID is a type error |
| `decoration` | Pieces to draw. The rules never see them |

**Positions count from the upper left corner of the map of their room.** So a room moves with everything in it.

The result has three parts. `space` is a [`Space`](spatial.md#data): keep it in the state, and rules, paths, lines, the picture and `arcane inspect game.ts space.solids` all use the same one. `places` says where actors start. `decoration` is for drawing, so leave it out of the state.

```typescript
setup: (rng) => ({ space: crypt.space, hero: crypt.places.hero, ghoul: { ...crypt.places.ghoul, hp: rng.roll("2d6") } }),
```

[ruin.ts](../demos/two-storey-ruin/ruin.ts) is a level like this. [hunt-visual.ts](../demos/two-storey-ruin/hunt-visual.ts) plays it in a window.

### What Is Checked

`levelProblems(source)` lists everything wrong, and `compileLevel` throws the same list. Here a crate hangs over the step:

```
The level has 3 problems:
  crypt (4, 3), "stairs": No way from place 0 to place 1: "crate" is in the way
  gallery (4, 0), "stairs": No way from place 1 to place 2: "crate" is in the way
  gallery (0, 1), "balcony": The walker cannot get there from "hero"
```

Each problem has a `code`, the `room`, the `object`, the tile `at` in the map of that room, and a `message`.

| Code | Meaning |
| --- | --- |
| `unknown-id` | A room or block that does not exist. If a path names a missing block, the tile is that of the place beside it in the path |
| `duplicate-id` | All IDs of a level are different, also between a room and a place |
| `bad-map` | An empty map, rows of different lengths, or a character that is not in the legend |
| `bad-number` | Not in whole units or tiles, no size, or a negative density |
| `overlap` | Two solids share space. Touching is fine, and so is standing in a hole. The later one in the source is reported, at the first shared tile |
| `bad-place` | No floor under the whole tile, or something is in the way. The walker has to fit at the entrance and the exits. At other places only the middle has to be free |
| `bad-connection` | A place that is not on its floor, places that are not side by side, or no room to pass. Wide stairs need one lane that works |
| `unreachable-exit` | The `walker` has no path from the entrance, by the [rules of movement](spatial.md#movement) |

**The key can be had if its place is in `exits`.** An exit is any place that the walker has to reach, so list the key there and not in `places`. The [gatehouse](../demos/two-storey-encounter/level.ts) lists its guard, who has the key. Each exit is checked from the entrance, with the level as it is written. So this does not show that the way on from the key exists, if the walker can drop or a connection is one-way. A door that is a solid is always shut. For locks that depend on each other, search the game with [`checkReachableStates`](simulation.md#every-reachable-state).

The first four are checked first. The others need a level that can be built, so they appear once those are fixed.

A connection is checked with the size of the walker if the walker can use its kind. Otherwise it only has to let something through.

### Decoration

- `density` is the number of pieces for each floor tile of the map. A tile holds at most one piece of a layer. Pieces keep away from walls, blocks, holes, named places and the ends of connections.
- **It always ends.** Each tile is looked at once. If the space runs out, `pieces` is shorter than `wanted`.
- **It cannot change the game.** Each layer has a random stream made from its ID and its `seed`. The dice of the world are not used, and nothing in `space` or `places` depends on it.
- A higher density adds pieces and moves none. A new object removes only the pieces under it.
- If rules can break a floor, check it before drawing: `supports(floor, tileArea(piece.gx, piece.gy))`.

### Cost and Limits

Compiling the ruin takes about 0.6 ms. Two floors of 100 × 100 tiles with 500 blocks take about 170 ms, with checks. CPU time, medians with Node 24 on a busy two-core machine. Compile once and not every frame.

- A room is one floor at one height. Stairs are blocks.
- A place is on the floor of a room and not on a block.
- Only the walker's way from the entrance to each exit is checked. A one-way drop can still trap it. Use [`checkReachableStates`](simulation.md#every-reachable-state) for that.
- Two places can be on the same tile.
- Decoration is spread evenly at random, without clusters or distances.

## Procedural Generation (Wave Function Collapse)

Arcane provides a Wave Function Collapse (WFC) algorithm for tile-based level generation. WFC takes a tileset with adjacency rules and collapses a grid of possibilities into a valid layout.

### Defining a Tileset

A tileset declares which tiles can be neighbors in each direction. The `TileSet` type has two properties:
- `tiles`: Map of tile ID to adjacency rules (required)
- `weights`: Map of tile ID to selection weight (optional, defaults to 1)

```typescript
import { generate, reachability, minCount, maxCount } from "@arcane/runtime/procgen";
import type { TileSet } from "@arcane/runtime/procgen";

const FLOOR = 0, WALL = 1, DOOR = 2, WATER = 3;

const tileset: TileSet = {
  tiles: {
    [FLOOR]: { north: [FLOOR, WALL, DOOR], east: [FLOOR, WALL, DOOR], south: [FLOOR, WALL, DOOR], west: [FLOOR, WALL, DOOR] },
    [WALL]:  { north: [FLOOR, WALL, WATER], east: [FLOOR, WALL, WATER], south: [FLOOR, WALL, WATER], west: [FLOOR, WALL, WATER] },
    [DOOR]:  { north: [FLOOR], east: [FLOOR], south: [FLOOR], west: [FLOOR] },
    [WATER]: { north: [FLOOR, WATER], east: [FLOOR, WATER], south: [FLOOR, WATER], west: [FLOOR, WATER] },
  },
  weights: {
    [FLOOR]: 20,  // More common
    [WALL]: 3,
    [DOOR]: 1,    // Rare
    [WATER]: 2,
  },
};
```

Each tile's adjacency rule specifies which tile IDs are valid neighbors in each cardinal direction. Higher weights make tiles more likely to be chosen during collapse.

### Generating a Level

```typescript
const result = generate({
  tileset,
  width: 20,
  height: 15,
  seed: 42,             // Deterministic via PRNG seed
  constraints: [
    reachability((id) => id === FLOOR || id === DOOR),  // Walkable tiles must be connected
    minCount(DOOR, 2),                                   // At least 2 door tiles
    maxCount(WATER, 20),                                 // Not too much water
  ],
  maxRetries: 100,      // Retry on contradiction or constraint failure (default: 100)
  maxBacktracks: 1000,  // Max backtrack steps per WFC run (default: 1000)
});

if (result.success && result.grid) {
  // result.grid.tiles is a 2D array: number[][] (tile IDs), accessed as tiles[y][x]
  for (let y = 0; y < result.grid.height; y++) {
    for (let x = 0; x < result.grid.width; x++) {
      setTile(tilemapId, x, y, result.grid.tiles[y][x]);
    }
  }
  console.log(`Generated in ${result.retries} retries, ${result.elapsed}ms`);
}
```

### Constraints

Constraints validate a generated grid and reject invalid ones. They do not steer the generator, so a constraint that hardly any level meets by chance, such as `border()` with tiles that also fit elsewhere, uses up all retries and gives no level. Put a wall around the finished level yourself instead:

| Constraint | Description |
|---|---|
| `reachability(predicate)` | All cells matching `(tileId) => boolean` must be flood-fill connected |
| `exactCount(tileId, n)` | Exactly `n` cells must contain this tile |
| `minCount(tileId, n)` | At least `n` cells must contain this tile |
| `maxCount(tileId, n)` | At most `n` cells may contain this tile |
| `border(tileId)` | All border cells must be this tile |
| `custom(fn)` | Arbitrary validation function `(grid: WFCGrid) => boolean` |

Additional helpers:
- `countTile(grid, tileId)` - Count occurrences of a tile
- `findTile(grid, tileId)` - Get all `{x, y}` positions of a tile

### Replacing Bad Levels

`regenerate()` works with any generator. It tries other seeds until a level has no problem, at most `attempts` times, and keeps the original seed and every reason:

```typescript
import { regenerate } from "@arcane/runtime/procgen";

const { found, rejected } = regenerate(17, {
  attempts: 5,
  generate: (seed) => createDungeon(seed),
  problem: (dungeon) => (hasWayOut(dungeon) ? null : "no way to the stairs"),
});
// found: { seed, level }, or null after five bad levels. rejected[0] is { seed: 17, reason }
```

### Batch Generation and Testing

For quality assurance, use `generateAndTest()` to batch-generate levels and run a test function on each:

```typescript
import { generateAndTest, reachability, minCount, findTile } from "@arcane/runtime/procgen";

const result = generateAndTest({
  wfc: {
    tileset,
    width: 30,
    height: 20,
    seed: 123,
    constraints: [reachability((id) => id === FLOOR), minCount(DOOR, 3)],
  },
  iterations: 100,    // Generate 100 levels
  testFn: (grid) => {
    // Custom test: exactly one entrance
    const entrances = findTile(grid, ENTRANCE);
    return entrances.length === 1;
  },
});

console.log(`${result.passed}/${result.total} levels passed`);
// result.failed = passed test function but failed
// result.generationFailures = WFC contradiction or constraint failure
```

### Validation

You can also validate a hand-authored or modified grid:

```typescript
import { validateLevel, reachability, exactCount } from "@arcane/runtime/procgen";

const isValid = validateLevel(myGrid, [
  reachability((id) => id !== WALL),
  exactCount(ENTRANCE, 1),
]);
```

Procedural and hand-authored content use the same grid format. You can generate a dungeon, then hand-tweak specific cells, then re-validate.

## Testing Worlds

Worlds are data, so they're testable. Arcane provides three testing strategies:

### Unit Tests with the Test Harness

```typescript
import { describe, it, assert } from "@arcane/runtime/testing";
import { generate, reachability } from "@arcane/runtime/procgen";

describe("dungeon generation", () => {
  it("all floor tiles are connected", () => {
    const result = generate({
      tileset,
      width: 20,
      height: 15,
      seed: 42,
      constraints: [reachability((id) => id === FLOOR)],
    });
    assert.ok(result.success);
  });
});
```

### Recordings — Save a Run and Play It Again

A game built with `defineGame` can record what was played. A replay reports the first tick that differs:

```typescript
import { createTASSession } from "@arcane/runtime/testing";
import { decodeRecording, encodeRecording, replay } from "@arcane/runtime/sim";

const session = createTASSession(skirmish, { seed: 7 });
session.play([[{ type: "hit" }], [{ type: "hit" }]]);
const json = encodeRecording(session.recording());

const { divergence } = replay(skirmish, decodeRecording<typeof skirmish>(json));
assert.equal(divergence?.message, undefined);
```

See [simulation](simulation.md#recordings).

### Random Play — Test Invariants Across Random Actions

A game made with [`defineGame`](simulation.md#invariants) declares what must always hold. Random play then tries to break it:

```typescript
import { assertPassed, checkRandomPlay } from "@arcane/runtime/testing";

// 100 games of up to 50 steps. A failing game is shortened and printed.
assertPassed(checkRandomPlay(game, { seed: 1, runs: 100, steps: 50 }));
```

### Every State — Test That a Puzzle Cannot Get Stuck

A level with few states can be searched completely. This fails if there is no solution, or if the player can get into a state without one:

```typescript
import { assertPassed, checkReachableStates } from "@arcane/runtime/testing";

assertPassed(checkReachableStates(puzzle, { seed: 1, options: { chest: "key" }, goal: (state) => state.escaped }));
```

See [every reachable state](simulation.md#every-reachable-state) for its limits.
