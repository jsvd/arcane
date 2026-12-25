# Isometric & Hex Grids

## Isometric Grids

Diamond-projection coordinate transforms for isometric 2.5D games.

```typescript
import {
  isoToWorld, worldToGrid, screenToIso,
  isoDepthLayer, isoMapBounds, isoNeighbors,
  createIsoTilemap, setIsoTile, setIsoTileTexture, drawIsoTilemap,
  type IsoConfig,
} from "@arcane/runtime/rendering";
import { getCamera, getViewportSize, setCameraBounds } from "@arcane/runtime/rendering";

const ISO: IsoConfig = { tileW: 64, tileH: 32 };
```

### Grid to World

```typescript
const worldPos = isoToWorld(3, 5, ISO);
// worldPos = { x: (3-5)*32, y: (3+5)*16 } = { x: -64, y: 128 }
```

### Mouse Picking (Screen to Grid)

```typescript
const cam = getCamera();
const { width: VPW, height: VPH } = getViewportSize();
const cell = screenToIso(mouseScreenX, mouseScreenY, cam, ISO, VPW, VPH);
```

### Depth Sorting

Use `isoDepthLayer(gy)` as the sprite layer. Higher gy = closer to camera = drawn on top.

```typescript
const world = isoToWorld(gx, gy, ISO);
drawSprite({
  textureId: TEX, x: world.x, y: world.y - 16,  // offset Y for objects above ground
  w: 64, h: 48, layer: isoDepthLayer(gy),
});
```

### Iso Tilemap

```typescript
const map = createIsoTilemap({ width: 20, height: 20, ...ISO });
setIsoTileTexture(map, 1, grassTexture); // One texture per tile ID
setIsoTile(map, 3, 5, 1);
drawIsoTilemap(map, getCamera()); // Skips tiles outside the window

// Camera bounds for the map
const bounds = isoMapBounds(20, 20, ISO);
setCameraBounds(bounds);
```

## Height and Stacked Floors

For bridges, balconies, stairs and holes, where one tile has several floors. A flat map does not need this.

```typescript
import {
  clearance, cutaway, drawOrder, occupants, pickSpots, spaceProblems, spaceToPixels, surfaceBelow, tileArea, tileParts,
  TILE_UNITS as T,
} from "@arcane/runtime/spatial";
import type { IsoView, Space, Volume } from "@arcane/runtime/spatial";

// tileZ: how many pixels one tile width of height moves a sprite up.
const VIEW: IsoView = { tileW: 64, tileH: 32, tileZ: 32 };

const level: Space = {
  solids: [
    { id: "yard", area: tileArea(0, 0, 8, 8), bottom: -16, top: 0 },
    // The top is a floor, the bottom is a ceiling. A hole goes all the way through.
    { id: "bridge", area: tileArea(3, 0, 1, 8), bottom: 2 * T - 16, top: 2 * T, holes: [tileArea(3, 6)] },
    { id: "step", area: tileArea(2, 0), bottom: 0, top: T },
  ],
  connections: [{
    id: "stairs", kind: "stairs",
    path: [
      { surface: "yard", area: tileArea(1, 0) },
      { surface: "step", area: tileArea(2, 0) },
      { surface: "bridge", area: tileArea(3, 0) },
    ],
  }],
};
```

A tile is 64 units wide and height uses the same unit. `x` runs like `gx`, `y` like `gy` and `z` up. Use whole numbers. The point `0, 0, 0` is the north corner of the first tile, but the pixel `0, 0` is the middle of that tile, so `spaceToPixels(0, 0, 0, VIEW)` is `{ x: 0, y: -16 }`. Keep `level` in the state of a `defineGame` game if it can change.

```typescript
const onTile = (id: string, gx: number, gy: number, feet: number, height: number): Volume =>
  ({ id, area: tileArea(gx, gy), bottom: feet, top: feet + height });

const hero = onTile("hero", 3, 2, 0, 80);
const guard = onTile("guard", 3, 2, 2 * T, 80);           // Same tile, on the bridge
occupants([...level.solids, guard], hero);                // [] : nothing in the way

surfaceBelow(level.solids, 3.5 * T, 2.5 * T, 2 * T)?.id;  // "bridge"
surfaceBelow(level.solids, 3.5 * T, 6.5 * T, 2 * T)?.id;  // "yard", through the hole
surfaceBelow(level.solids, -1, 0, 0);                     // null: no floor. A floor at height 0 has top 0
clearance(level.solids, tileArea(3, 2), 0)?.height;       // 112. A troll 120 high is blocked
```

Things that only touch do not collide, so an actor 112 high fits. When two answers are equal, the smaller ID wins.

`occupants(…).length === 0` asks whether a place is free. It takes well under a microsecond with a dozen solids in Node. If you ask hundreds of times in a frame, look walls up in your map first, and give it only the other solids: walls with rooms as holes in them are the dearest ones to compare.

Draw and click:

```typescript
// Take out what hides the hero, cut the rest into tiles, and let drawOrder say what is in front.
const { solids, cut } = cutaway(level.solids, [hero], VIEW);
const things = [...solids.flatMap(tileParts), ...cut, hero, guard];
drawOrder(things, VIEW).forEach((depth, i) => {
  const { area, top, bottom } = things[i];
  if (things[i] === hero || things[i] === guard) {
    const feet = spaceToPixels((area.x0 + area.x1) / 2, (area.y0 + area.y1) / 2, bottom, VIEW);
    drawSprite({ textureId: TEX, x: feet.x - 16, y: feet.y - 48, w: 32, h: 48, layer: 1, depth });
  } else {
    // An image of a tile with its sides. Its upper corner is the north corner of the tile.
    const corner = spaceToPixels(area.x0, area.y0, top, VIEW);
    drawSprite({ textureId: TILE, x: corner.x - 32, y: corner.y, w: 64, h: 40, layer: 1, depth, opacity: cut.includes(things[i]) ? 0.2 : 1 });
  }
});

const mouse = getMouseWorldPosition();
const spots = pickSpots(solids, mouse.x, mouse.y, VIEW);  // What is drawn there, nearest first
const target = spots[0];                                  // { surface: "bridge", gx: 3, gy: 2 }
const onGround = spots.find(({ surface }) => surface === "yard");  // If the player chose a floor
```

- The box of an actor stands on its feet and is as high as its sprite. For a tall prop it is the same.
- Holes and soft edges in an image show what is behind.
- To show others besides the hero, use `cutaway(solids, [hero, guard], VIEW, [hero])`. The last list keeps the floor under the hero, also if the guard is behind it.
- Clicks go through what `cutaway` took out, because `pickSpots` gets the solids that are left.
- The camera has no effect on the order. The HUD in screen space is always above.

Sight and projectiles, as straight lines between two points:

```typescript
import { checkLine, lineOverlay } from "@arcane/runtime/spatial";
import { drawLine, rgb } from "@arcane/runtime/ui";

const eye = { x: 3.5 * T, y: 2.5 * T, z: 72 };
const aim = { x: 6.5 * T, y: 2.5 * T, z: 40 };
const glass: Volume = { id: "glass", area: tileArea(5, 2), bottom: 0, top: 96, passes: ["sight"] };
const troll = onTile("troll", 6, 2, 0, 80);
const all = [...level.solids, glass, troll];                // Not the one who looks or shoots

checkLine(all, eye, aim, "sight").blocker?.id;              // "troll": it is seen
const shot = checkLine(all, eye, aim, "projectile");
shot.reason;                                                // '"glass" stops projectile at (320, 160, 56), on a side facing west'

const COLORS = { clear: rgb(90, 255, 120), blocked: rgb(255, 80, 80), edge: rgb(255, 200, 80) };
for (const { role, from, to } of lineOverlay(shot, all, VIEW).segments) {
  drawLine(from.x, from.y, to.x, to.y, { color: COLORS[role], layer: 9000 });
}
```

- A line along the top of a wall, or down to a spot on the floor, is free. Something exactly at eye height does not block.
- `blocker` is null when nothing is in the way. Keep the result in the state, and `arcane inspect` shows it.
- `passes` takes any names. A volume stops every kind that it does not list.
- The points and volumes must be in whole numbers. Use `Math.round` for an actor that moves by fractions.
- `traceSegment(volumes, from, to)` lists everything on the line, for a shot that goes through several things.

Keep in mind:

- Do not store a surface as a height or a list position. Store its ID.
- `isoDepthLayer` knows no height. Use `drawOrder` as soon as a level has more than one floor.
- Check a level in a test: `assert.deepEqual(spaceProblems(level), [])`.

### Levels from Maps

Write a level as data, and `compileLevel` makes the `Space` from it. It throws if something is wrong and names the room, the object and the tile.

```typescript
import { compileLevel, TILE_UNITS as T } from "@arcane/runtime/spatial";

const { space, places, decoration } = compileLevel({
  legend: { ".": "floor", "o": "hole", "#": { name: "wall", height: 2 * T } },
  rooms: [
    { id: "crypt", map: ["######", "#....#", "#....#", "####.#"] },
    { id: "gallery", at: [0, 4], z: T, map: ["......", "..oo.."] },
  ],
  blocks: [{ id: "step", room: "crypt", at: [4, 3], height: T / 2 }],
  connections: [{ id: "stairs", kind: "stairs", path: [{ room: "crypt", at: [4, 2] }, "step", { room: "gallery", at: [4, 0] }] }],
  walker: { height: 96, uses: ["stairs"] },                 // Has to get from the entrance to every exit
  entrance: { id: "hero", room: "crypt", at: [1, 1] },
  exits: [{ id: "balcony", room: "gallery", at: [0, 1] }],
  places: [{ id: "ghoul", room: "gallery", at: [5, 1] }],
  decoration: [{ id: "moss", room: "crypt", density: 0.4 }],
});

places.ghoul;                                               // { surface: "gallery", gx: 5, gy: 5 }
```

- Keep `space` in the state of the game. Start actors at `places`. Every `at` counts from the upper left corner of the map of its room.
- **The walls of a room are one solid.** Its `area` is the whole room, and the floor is its `holes`. Take `tileParts(solid)` before you look at an `area`.
- Draw `decoration` and keep it out of the state. Each piece has a point `x, y, z` for `spaceToPixels`. Its density can change at any time without an effect on rules or dice.
- `levelProblems(source)` gives the problems as a list, for a test or an editor.

### Moving and Pathfinding

`findPath` works on one flat grid. For several floors, say what each actor can do and use `findSpacePath`.

```typescript
import { bodyAt, findSpacePath, legalSteps, stepProblem } from "@arcane/runtime/spatial";
import type { Mover, Spot } from "@arcane/runtime/spatial";

const HERO: Mover = { height: 80, uses: ["stairs"], drop: 2 * T };  // Also jumps down from the bridge
const TROLL: Mover = { height: 110, uses: ["stairs"] };
const BAT: Mover = { height: 32, width: 32, flies: true };          // Goes through holes and over pits

// A spot is a tile and a surface. Keep it in the state instead of x, y and a floor number.
const start: Spot = { surface: "yard", gx: 3, gy: 2 };
const goal: Spot = { surface: "bridge", gx: 3, gy: 2 };             // Same tile, on the bridge

const { found, path } = findSpacePath(level, TROLL, start, goal);   // Over the stairs. path[0] is the start
findSpacePath(level, BAT, start, goal).path;                        // Up beside the bridge, in 3 steps
```

Whether one actor can hit another is `inReach(level, BAT, bat, bodyAt(level, HERO, hero))`: the hero is in the way of a step of the bat. It sees walls, floors and heads that reach up to the next floor.

The rules of a game use the same check as the path, so an actor can walk every path it finds:

```typescript
actions: {
  walk: {
    description: "Walk to a tile beside yours",
    args: { surface: "string", gx: "int", gy: "int" },
    choices: ({ level, hero }) => legalSteps(level, HERO, hero),
    available: ({ level, hero, troll }, to) =>
      stepProblem(level, HERO, hero, to, [{ id: "troll", ...bodyAt(level, TROLL, troll) }]) ?? true,
    run: (state, { surface, gx, gy }): State => ({ ...state, hero: { surface, gx, gy } }),
  },
},
```

- An actor can do only what its `Mover` lists. Without `uses: ["stairs"]` it cannot use the stairs. `step: 16` lets it take steps of up to 16 units anywhere.
- Other actors go in the list of obstacles. To hunt an actor, leave the target out and stop one step before it.
- A path does not notice changes. Search again each turn, or check the next step with `stepProblem` before taking it.
- If the floor under an actor breaks, move the actor yourself. `surfaceBelow` says where it lands.
- Fliers stop only at the heights of surfaces. Over a hole they are in the air: `{ surface: "bridge", gx: 3, gy: 6 }`.
- Click to walk: give a spot from `pickSpots` to `findSpacePath`, and walk to `path[1]`. The path is empty if nobody can stand there.

### Bodies That Jump or Move Freely

A cat that stands anywhere and lands where its jump takes it knows no tiles. Say what a place is and which steps lead away from it, with the functions of your rules, and `findPlacePath` finds the cheapest way:

```typescript
import { findPlacePath } from "@arcane/runtime/pathfinding";

type Perch = { x: number; y: number; z: number; jumped: boolean };

const { found, path } = findPlacePath<Perch>({ ...cat, jumped: false }, {
  key: ({ x, y, z }) => `${x},${y},${z}`,            // places with the same key are one place
  isGoal: ({ z }) => z === SHELF_TOP,
  steps: (from) => [
    ...walksFrom(from).map((to) => ({ to: { ...to, jumped: false }, cost: 1 })),
    ...landingsFrom(from).map((to) => ({ to: { ...to, jumped: true }, cost: 3 })),
  ],
});
```

- **Round positions to a raster,** such as a quarter of a tile. Otherwise every place is new and the search never ends. `maxIterations` stops it.
- What a place says beside its key, here `jumped`, is that of the cheapest way. So the path tells how to make each step.
- A cost can be the time that a step takes, and more for places where a guard looks. `Infinity` means never.

## Hex Grids

Cube-coordinate system where q + r + s = 0. Supports pointy-top and flat-top orientations.

```typescript
import {
  hex, hexNeighbors, hexDistance, hexToWorld, worldToHex,
  screenToHex, hexRange, hexRing, hexLineDraw,
  createHexTilemap, setHexTile, setHexTileTexture, drawHexTilemap,
  type HexConfig,
} from "@arcane/runtime/rendering";
import { getCamera, getViewportSize } from "@arcane/runtime/rendering";

const HEX: HexConfig = { hexSize: 24, orientation: "pointy" };
```

### Coordinates

```typescript
const origin = hex(0, 0);    // { q: 0, r: 0, s: 0 } -- s computed automatically
const target = hex(3, -1);   // { q: 3, r: -1, s: -2 }
```

### Neighbors & Distance

See `types/rendering.d.ts` for full hex utility functions: `hexNeighbors`, `hexDistance`, `hexRing`, `hexRange`, `hexLineDraw`.

### Hex Tilemap

```typescript
const worldPos = hexToWorld(target, HEX);

// Mouse picking: screen -> hex
const cam = getCamera();
const { width: VPW, height: VPH } = getViewportSize();
const clicked = screenToHex(mouseX, mouseY, cam, HEX, VPW, VPH);

const map = createHexTilemap({ width: 15, height: 15, ...HEX });
setHexTileTexture(map, 2, grass);   // what tile 2 looks like
setHexTile(map, 3, 1, 2);           // column 3, row 1
drawHexTilemap(map, cam);
```

## Grid Pathfinding (A*)

Rectangular grid pathfinding:

```typescript
import { findPath } from "@arcane/runtime/pathfinding";

const grid = {
  width: 40, height: 30,
  isWalkable: (x: number, y: number) => !isWall(x, y),
  cost: (x: number, y: number) => isSwamp(x, y) ? 3 : 1,
};

const result = findPath(grid, { x: 0, y: 0 }, { x: 35, y: 25 }, { diagonal: true });
if (result.found) {
  for (const step of result.path) { /* step.x, step.y */ }
}
```

- **A diagonal step costs √2 times what its tile costs.** So a way around a swamp is weighed the same in all directions.
- **`corners` says what a diagonal step may do at walls.** `"cut"` is the default: past the corner of one wall, but not between two that touch. `"around"` never touches a corner, which a body as wide as a tile needs. `"squeeze"` also goes between two walls.
- **No path is the most expensive answer,** because the search has to look at every tile that can be reached. If a click on an island is common, look first whether both tiles belong to the same part of the map. `maxIterations` limits the time, and then `truncated` says that a path may still exist.
- **How long it takes:** on maps of 128 × 128 with caves, rooms, trees or a maze, 98 of 100 paths took less than 2 ms on one computer with Node 24. On 256 × 256 a third took longer, and up to 12 ms. `node scripts/bench-paths.mjs` in the repository of the engine measures it.

### Many figures, one goal

When everybody walks to the same place, search once from there. A field knows the way from every tile:

```typescript
import { distanceField } from "@arcane/runtime/pathfinding";

const toExit = distanceField(grid, [exit], { diagonal: true });
toExit.at(enemy.x, enemy.y);  // what the way costs, the same as findPath. Infinity if there is none
toExit.next(enemy);           // the tile to go to, or null at the exit and without a way
```

| Take | When |
| --- | --- |
| `findPath` | One or a few figures, or everybody goes somewhere else |
| `distanceField` | Many figures have one goal. It paid from 2 to 19 figures on, depending on the map: soonest in mazes and rooms, latest in caves. For 200 on 128 × 128 it took about 1 ms in place of 18 to 200. Also for questions about the whole map: which tile is furthest from the hero, is every room connected, would this wall close the way? |

- **Several goals** are fine, and everybody goes to the nearest: `[exit, { ...stairs, cost: 5 }]`. One with a `cost` counts as that much further away.
- **`maxCost` keeps it small.** `distanceField(grid, [hero], { maxCost: 8 })` looks only at the tiles around the hero, whatever the size of the map.
- **It does not notice changes,** so make a new one when a door closes. Do not put it into the state of a game, which cannot hold `Infinity` anyway. Rules can work it out again whenever they need it, or keep it with the map it belongs to:

```typescript
const fields = new WeakMap<Cells, DistanceField>(); // The same map gives the same field
function wayOut({ cells, exit }: State): DistanceField {
  const field = fields.get(cells) ?? distanceField(gridOf(cells), [exit]);
  fields.set(cells, field);
  return field;
}
```

- **Would a tower here close the way?** Make a field of the map with the tower, and look whether `at` is still a number at the entrance and for everybody who is on the way. `demos/tower-defense` in the repository of the engine does it, and refuses the tower with the reason.
- **They walk in one line and stand on each other,** because each looks only at the map. Who may enter a tile is a rule of your game.
- **Fleeing** is the other way around: of the neighbors that can be entered, take the one with the largest number of a field around the hunter.
- **It takes** 0.8 ms for 128 × 128 with 4 directions and 1.3 ms with 8, and with tile costs 2 and 3.3 ms, measured on one computer with Node 24.

## What a figure sees

```typescript
import { fieldOfView } from "@arcane/runtime/pathfinding";

const grid = { width: 40, height: 30, blocksSight: (x: number, y: number) => isWall(x, y) };
const seen = fieldOfView(grid, hero, 8);       // 8 tiles far, as a circle
if (seen.has(goblin.x, goblin.y)) { }          // draw it. The goblin sees the hero as well
for (const { x, y } of seen.tiles) explored.add(`${x},${y}`);   // what was explored is up to your game
```

- **Two free tiles see each other, or neither does.** So nobody is shot from a place that they cannot see, and one view answers for both sides: if the hero has 8 tiles of sight and the goblin too, `seen` is all that the goblin's turn needs.
- **Walls are seen when any part of them is in view,** so that rooms look complete. The promise is not about them. On a tile that blocks sight nobody can look around, and the call throws. For a torch on a wall, take the free tile before it.
- **It costs little:** 0.01 ms for a radius of 8 on one computer, so every figure can look around in every turn. It says the same on every computer and in recordings.

Take `fieldOfView` for everything that a figure sees on a flat map, in tiles. Take [`checkLine`](#height-and-stacked-floors) for one line between two points, on stacked floors, over low walls or through glass, and when a player wants to know what is in the way. The two do not agree about every tile, so do not decide the same question once with one and once with the other.

## Hex Pathfinding

```typescript
import { findHexPath, hexReachable, reachableToArray } from "@arcane/runtime/pathfinding";
import { hex } from "@arcane/runtime/rendering";

const grid = {
  isWalkable: (q: number, r: number) => getTerrain(q, r) !== "water",
  cost: (q: number, r: number) => getTerrain(q, r) === "forest" ? 2 : 1,
};

// Shortest path
const result = findHexPath(grid, hex(0, 0), hex(5, -3));
if (result.found) {
  for (const step of result.path) { /* step.q, step.r */ }
}

// Movement range: all cells reachable within 4 movement points
const reachable = hexReachable(grid, hex(0, 0), 4);
const cells = reachableToArray(reachable);
```
