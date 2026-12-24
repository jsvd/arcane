# Height and Stacked Surfaces

[`runtime/spatial`](../runtime/spatial/index.ts) describes levels where one place can have several floors: bridges, balconies, stairs and holes. It is plain data and pure functions, so it works in [rules](simulation.md), saves and tests, without a camera or a window. It is opt-in. A flat isometric game does not need it.

To use it in a game, read the [guide for game authors](../templates/default/docs/grids.md#height-and-stacked-floors). This page records what the engine promises.

```ts
import { clearance, surfaceBelow, tileArea, TILE_UNITS as T } from "@arcane/runtime/spatial";
import type { Space } from "@arcane/runtime/spatial";

const level: Space = {
  solids: [
    { id: "yard", area: tileArea(0, 0, 8, 8), bottom: -16, top: 0 },
    { id: "bridge", area: tileArea(3, 0, 1, 8), bottom: 2 * T - 16, top: 2 * T },
  ],
  connections: [],
};

surfaceBelow(level.solids, 3.5 * T, T, 2 * T)?.id;   // "bridge"
surfaceBelow(level.solids, 3.5 * T, T, T)?.id;       // "yard", under the bridge
surfaceBelow(level.solids, 9 * T, T, T);             // null: no floor, which is not a floor at height 0
clearance(level.solids, tileArea(3, 1), 0)?.height;  // 112, so an actor 113 high is blocked
```

## Coordinates

| Axis | Direction | In the isometric view |
| --- | --- | --- |
| `x` | East | Down and right, like `gx` |
| `y` | South | Down and left, like `gy` |
| `z` | Up | Up |

A tile is `TILE_UNITS` wide, which is 64, and height uses the same unit. Three tile widths of height are 192 units. Tile `(gx, gy)` covers `64 * gx` up to `64 * (gx + 1)`, so its middle is at `64 * gx + 32`.

Coordinates of a space are whole numbers. `spaceProblems` reports the ones that are not.

## Data

| Type | What it is |
| --- | --- |
| `Volume` | Something that takes up space: an ID, an area, `bottom`, `top` and optional holes. Floors, walls and actors are all volumes |
| `Space` | The fixed volumes of a level, called `solids`, and its connections |
| `Connection` | A way such as stairs: an ID, a kind and the places it passes |

**The top of a volume is its surface**, and both have one ID. So a bridge is a floor from above and a ceiling from below, and the two cannot disagree. A wall has a surface too. Whether an actor may stand there is for the rules to say.

**A hole goes through the whole volume.** Breaking a floor tile adds a hole and keeps the ID. Paths, saves and selections that name the surface stay valid.

**Keep the space in the state if it can change.** Otherwise a constant is enough.

## Edges, ties and tolerance

| Question | Answer |
| --- | --- |
| Which end belongs to an interval? | The lower one: `x0 <= x < x1`, `y0 <= y < y1` and `bottom <= z < top`. An edge shared by two floors belongs to one of them |
| Do things that touch collide? | No. An actor exactly as high as the clearance fits, and two crates can stand side by side |
| Is something at the height of a floor on it? | Yes. `surfaceBelow` includes `z` itself |
| Which of two equal answers wins? | The one with the smaller ID, by character code. The order of the data has no effect |
| What is the tolerance? | None. The queries compare numbers and round nothing. The only sum is the distance that `clearance` returns, which is exact for whole numbers |

## Queries

They take a list of volumes, so solids and actors can be asked together: `occupants([...level.solids, ...guards], hero)`. The hero must not be in the list.

| Query | Answer |
| --- | --- |
| `surfaceBelow(volumes, x, y, z)` | The highest surface at or below a point, or null |
| `occupants(volumes, box)` | Everything that shares space with a box, by ID |
| `clearance(volumes, area, z)` | The free height above an area and what limits it, or null under the open sky |
| `supports(volume, area)` | Whether an area lies fully on a surface |
| `pickSurfaces(volumes, px, py, view)` | The surfaces drawn at a pixel, nearest first |

Each looks at every volume. With 1,000 of them, a query takes 4 to 11 µs and a pick 70 µs. Medians with Node 24 on a shared two-core machine.

## Drawing

`spaceToPixels(x, y, z, view)` gives the pixel for `drawSprite`. The view is an `IsoConfig` with one more number, `tileZ`: the pixels by which one tile width of height moves a sprite up.

```
gx = x / 64 - 0.5
gy = y / 64 - 0.5
px = (gx - gy) * tileW / 2
py = (gx + gy) * tileH / 2 - z / 64 * tileZ
```

The half tile is there because `isoToWorld(gx, gy)` is the middle of a tile. At height 0 the two agree exactly.

`pixelsToSpace(px, py, z, view)` goes back for a known height and rounds down to whole units. When `tileW` and `tileH` are powers of two, it returns the point that was drawn. Otherwise it can be one unit lower. Every pixel still belongs to exactly one tile at each height, the same one that `worldToGrid` gives on the ground.

Pixels here are the ones that `drawSprite` and `getMouseWorldPosition()` use. The camera is applied after them, so it has no effect on any answer.

`pickSurfaces` lists all candidates, so a game can take the first or let the player choose a floor. A higher surface is nearer to the viewer. Only tops count: a pixel on the side of a wall gives the floors behind it.

## From pixel elevation

`IsoTile.elevation` is a number of pixels and says nothing about what is underneath. To convert a map, choose `tileZ` and give each tile a volume:

```ts
top = elevation * TILE_UNITS / view.tileZ;
```

With `tileZ: 64` a unit is one pixel, so every whole elevation converts. With `tileZ: 32`, 24 pixels are 48 units. The sprite position stays the same: `spaceToPixels` of the middle of the tile at `top` is where `drawIsoTilemap` puts the middle of the tile's sprite. Decide on `bottom` too. It is what someone below hits their head on.

Drawing order is not part of this module. `isoDepthLayer` still sorts by row and knows no height. Stacked rendering is [#32](https://github.com/jsvd/arcane/issues/32).

## The two-storey ruin

[ruin.ts](../demos/two-storey-ruin/ruin.ts) is a 5 by 5 level with two floors, stairs, a stairwell, a hole and a low wall. Navigation, sight, rendering and authoring use this one level, so that their answers can be compared. Its [tests](../demos/two-storey-ruin/ruin.test.ts) have the expected values written out.

The queries are also compared with a [second implementation](../runtime/spatial/reference.test.ts) that counts unit cubes, in 400 random worlds. The [parity check](simulation.md#the-same-result-in-every-host) runs them in Node and embedded V8.

## Limits

- Volumes are boxes with rectangular holes. There are no slopes. Stairs are steps.
- `surfaceBelow` looks at one point and does not check for room. A point inside a wall gives the floor under the wall.
- A connection says what it joins. Who can use it, how high a step may be and whether it goes both ways are rules for navigation ([#30](https://github.com/jsvd/arcane/issues/30)).
- `spaceProblems` does not report overlapping solids or stairs that nobody can climb.
- Only the diamond isometric view has a projection.
