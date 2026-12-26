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
| `Connection` | A way such as stairs: an ID, a kind, the places it passes and whether it is one-way |
| `Spot` | A place for an actor: a tile, and the surface that its feet are level with |
| `Mover` | What an actor can do: its size, its steps and drops, the connections it uses, or that it flies |

**The top of a volume is its surface**, and both have one ID. So a bridge is a floor from above and a ceiling from below, and the two cannot disagree. A wall has a surface too. Whether an actor may stand there is for the rules to say.

**A volume can let something through.** `passes: ["sight"]` makes it glass for [lines](#lines-for-sight-and-projectiles). Nothing else looks at it.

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
| `pickSpots(volumes, px, py, view)` | The same as [spots](#picking), and counting the sides of volumes |

Each looks at every volume. With 1,000 of them, a query takes 4 to 11 µs and a pick 70 µs. Medians with Node 24 on a shared two-core machine.

## Movement

```ts
const ghoul: Mover = { height: 96, uses: ["stairs"] };

stepProblem(level, ghoul, from, to);            // null, or why the step is refused: '"guard" is in the way'
legalSteps(level, ghoul, from);                 // every spot for which stepProblem says null
findSpacePath(level, ghoul, from, goal).path;   // spots, each one a legal step from the last
inReach(level, ghoul, from, bodyAt(level, hero, at));   // whether the hero is in the way of one of its steps
```

**There is one definition of a step.** `stepProblem` answers from it, and `findSpacePath` searches with the same function. So a path that was found can be walked. `stepProblem` fits an action's `available`: `stepProblem(…) ?? true`.

A spot is plain data, `{ surface, gx, gy }`, so two actors on one tile and different floors have different spots. It belongs in the state and in saves.

### What a step is

An actor has a square body in the middle of its tile. It is as wide as the tile unless `width` is smaller.

- It goes to one of the four tiles beside its own. There are no diagonal steps.
- Its body goes up or down over the lower of the two tiles, and across at the greater height. Nothing may be in the space it passes through. So a wall between two tiles stops it, and climbing needs headroom over the lower tile.
- **A walker** needs one surface under the whole tile at both ends, and the spot must name it. The name of another surface is refused, even if that one is as high.
- **A walker never goes straight up or down.** The spots above and below each other on one tile are not joined, not even by a connection. A ladder ends beside its foot, through a hole.

| A walker may change its height | When |
| --- | --- |
| Not at all | Always. Floors that touch at the same height are one floor to walk on, whatever their IDs |
| Up or down, by up to `step` units | `step` is 0 if it is not given |
| Down, by up to `drop` units | `drop` is 0 if it is not given. The step ends on the first floor below. Fall damage is for the rules |
| By any amount, along a connection | Its kind is in `uses`, and both tiles lie in consecutive places. With `oneWay: true` only in the order of `path` |

Wide stairs join the tiles that are side by side, lane by lane. An actor whose `step` is as high as a stair does not need the connection, so removing the connection does not stop it.

**A flier** does one thing per step: to a tile beside its own at the same height, or straight up or down. It stops only at the heights of surfaces, and stays in the rectangle around all solids. That includes pits without a bottom. Over a hole its spot is still level with a surface, such as `{ surface: "upper", gx: 3, gy: 3 }`, but it is in the air. For a flier the surface only gives the height, so any surface of that height is accepted. It has landed when a walker of its size could stand there:

```ts
const landed = spotProblem(level, { ...bat, flies: false }, spot) === null;
```

### Other actors

Pass them as `obstacles`: `{ id: "guard", ...bodyAt(level, GUARD, guard) }`. They block, and nobody walks on their heads. A crate that can be walked on belongs in the solids. Movement does not read [`passes`](#sight-and-projectiles-differ-on-purpose), so glass blocks an actor, and so does smoke. Keep smoke in a list of its own and add it only for lines. Leave out the actor that moves. A path ends at a free spot, so leave out the target too and stop one step before it.

**`inReach` says who can hit whom.** A body is in reach if it blocks a step that the mover could make without it. So nobody hits through a wall, a floor, or up a ledge that it cannot climb. Do not use `stepProblem` to the spot of the other one for this. The head of someone on the stairs can be level with the floor above, and a flier there meets it, although none of its steps ends at the feet. Reach goes by the steps of one of the two: a bat over a pit reaches the hero at the edge, and by its own steps the hero does not reach the bat.

### Paths

- A path is a cheapest one. A step costs 1, up, down and across alike. `cost` gives a spot another cost of at least 1.
- `found: false` means that there is no way, unless `truncated` is true. That happens only with `maxIterations`. A blocked start or goal is not found either.
- Equally cheap paths are always decided in the same way. The order of the solids, connections and obstacles has no effect.
- Where two surfaces of the same height both carry a tile, both names are accepted. Paths use the smaller ID.

### When a path is out of date

A path is a list of spots and does not watch the level. Two checks tell what happened:

| Question | Check | Cost |
| --- | --- | --- |
| Can the next step still be made? | `stepProblem(space, mover, path[i], path[i + 1], obstacles)` is null | 2 µs in the ruin |
| Has the level changed since? | `space !== spaceOfThePath`. Rules never edit the state, so the same object is the same level | None |

The first finds steps that were blocked, or whose floor is gone. It cannot find a new way that is shorter. The second does, and is also true when a change is far away. It says nothing about other actors, because they are not part of the space. The simplest rule is to search again each turn, as the [hunt](../demos/two-storey-ruin/hunt.ts) does.

An actor whose floor broke is at a spot that no longer carries it. `spotProblem` says so and it has no legal step, except as a flier. The rule that breaks the floor must also move the actor, with `surfaceBelow`.

### Cost

| Level | Actor | Spots looked at | Time |
| --- | --- | ---: | ---: |
| The ruin, 7 solids | Walker | 28 | 0.13 ms |
| | Flier | 70 | 0.5 ms |
| Two floors of 32 × 32, 400 solids | Walker | 552 | 5 ms |
| | Flier | 1,394 | 15 ms |
| Two floors of 100 × 100, 1,000 solids | Walker | 5,271 | 41 ms |
| | Walker, no way to the goal | 9,510 | 64 ms |
| | Flier | 15,468 | 220 ms |

From one corner to the spot above it. CPU time, medians with Node 24 on a busy two-core machine. A flier has a spot on each tile for every different height in the level. In large levels search for few actors per turn, or set `maxIterations`.

`findPath` stays the right tool for a flat map. It is 20 to 30 times faster per tile and can move diagonally.

## Lines for sight and projectiles

`traceSegment(volumes, from, to)` lists everything a straight line goes through, nearest first. `checkLine(volumes, from, to, kind)` says what stops it. Both use the same volumes as movement and drawing.

```ts
import { checkLine, traceSegment } from "@arcane/runtime/spatial";

const eye = { x: 96, y: 96, z: 72 };
const aim = { x: 288, y: 96, z: 24 };
const bat = { id: "bat", area: tileArea(4, 1), bottom: 16, top: 48 };
const glass = { id: "glass", area: { x0: 160, y0: 64, x1: 164, y1: 128 }, bottom: 0, top: 96, passes: ["sight"] };
const all = [...level.solids, glass, bat];

checkLine(all, eye, aim, "sight").blocker?.id;     // "bat", so the eye sees it
checkLine(all, eye, aim, "projectile").reason;
// '"glass" stops projectile at (160, 96, 56), on a side facing west'

traceSegment(all, eye, aim).map((hit) => [hit.volume.id, hit.at.x]);   // [["glass", 160], ["bat", 256]]
```

A hit has the volume, where the line goes in (`at`) and comes out (`exit`), how far along that is (`t`, 0 to 1) and the `normal` of the face. A volume with holes can be hit more than once.

### What counts as a hit

**A line hits a volume if one of its points is in the volume.** Both ends of the line count. The rest follows from the [half-open intervals](#edges-ties-and-tolerance):

| The line | Hit? |
| --- | --- |
| Runs along the top of a floor or a wall, or ends on it | No |
| Runs along the underside, or ends on it | Yes |
| Runs along or touches the west or north face, `x0` or `y0` | Yes |
| Runs along or touches the east or south face, `x1` or `y1` | No |
| Runs along the seam between two walls | One of them, so nothing slips through |
| Runs straight down the edge of a hole | On the west and north edge it falls through. On the east and south edge it hits |
| Is a single point | Every volume that holds the point |

So a line from the eye to a spot on the floor is not stopped by that floor. A shot that should hit the floor must end below its top. A line hits the same volumes at the same points in both directions.

**Two crates that meet only at a corner have a gap on one diagonal.** If their tiles are `(0, 0)` and `(1, 1)`, a line through the shared corner meets the second one. If they are `(1, 0)` and `(0, 1)`, the corner belongs to neither, and an exact hit on it goes through. Movement has no such gap, because an actor has a width.

**The normal is null** where the line starts inside the volume, and where it goes in at an edge or a corner, because no single face is meant. The same corner gives the same answer whether a box or a hole makes it. `reason` says "right at the start" or "on an edge" there.

**Equal distances are sorted by ID,** and a volume that is only touched counts like any other.

### Sight and projectiles differ on purpose

`kind` is any name. A volume stops every kind that its `passes` does not list, so a new kind is stopped by everything, and a misspelled one too.

| Volume | `passes` |
| --- | --- |
| Wall, floor, crate | None |
| Glass, a grille, a force field | `["sight"]` |
| Smoke, a curtain, leaves | `["projectile"]` |

Actors have no rule of their own. If a guard should not hide what is behind them, pass them with `passes: ["sight"]`. Leave out whoever looks or shoots, because the line starts inside them. A target in the list is the blocker when it is hit.

### Precision

Coordinates are whole numbers, at most `TRACE_LIMIT` (2^25 units, half a million tiles) for the ends of a line. Volumes can be larger. A trace throws and names what does not fit, also when it is a volume that the line would miss. Round the position of an actor that moves by fractions before you trace.

A line crosses a face at the fraction `n / d` of its length. Within the limit `n` and `d` are at most 2^26. Two of them are compared by multiplying crosswise, and those products are at most 2^52, which a number holds exactly. So the order, the ties and what counts as a hit are never rounded.

Only results are rounded: each coordinate of `at` and `exit`, and `t`, by one division. The coordinate on the face that was crossed is exact. `t` keeps the order of the exact values and is equal only for equal distances, so hits of two traces of the same line can be compared by it.

### Seeing and inspecting a line

What `checkLine` returns is plain data. Keep it in the state or send it with an event. Then `arcane inspect game.ts shot.reason`, the HTTP inspector, agents and recordings show the first blocker and the reason. An agent sees it in a simulated action too.

`lineOverlay(line, volumes, view)` turns it into segments and points in pixels: the free part, the part behind the blocker, and the edges of the volumes that were met. It traces nothing again, so the picture cannot disagree with the rules. Press V in the [isometric dungeon](../demos/isometric-dungeon/isometric-dungeon.ts) to see it.

### Cost

A trace looks at every volume. With 1,000 boxes it takes about 30 µs when it hits few of them and 100 µs when it hits 62. With a hole in each it takes 60 and 200 µs. A line through the ruin takes 3 µs. Medians with Node 24 on a shared two-core machine. To fill a field of view with lines, trace against the volumes nearby.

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

### What is in front

```ts
const open = cutaway(level.solids, [body(hero)], VIEW);
const things = [...open.solids.flatMap(tileParts), body(hero), body(troll)];
drawOrder(things, VIEW).forEach((depth, i) => drawThing(things[i], { layer: 1, depth }));
```

`drawOrder(boxes, view)` gives each box a number, and a nearer one has a greater number. It is the [`depth`](architecture.md#masks-and-depth) of its sprite. Shapes have no depth, but take it as a layer.

| Thing | Its box | Its sprite |
| --- | --- | --- |
| Floor, wall, stairs | One for each of its `tileParts`, because a sprite has one depth | A tile with sides, or only the top |
| Actor | Stands on its feet, as wide as its body and as high as its sprite | Any image. What sticks out of the box is ordered like the rest |
| Tall prop, such as a tree or a gate | Its foot on the ground, and its full height. Cut it if it is longer than a tile | Pixels that are left out show what is behind |
| Mark on a floor | Flat: `bottom` and `top` are the height of the floor | Translucent, so it is blended over the floor |

- **Two boxes are compared only if a pixel shows both.** The box that a line from the viewer meets first is in front. So height, row and place within a tile all count, and an actor can be between two tiles.
- **The camera is not an input.** Moving or zooming it cannot change the order.
- Boxes that share space, such as an actor in a doorway curtain, are ordered by their middles.
- Three long boxes can hide each other in a circle. No order is right then, and one of them is drawn wrong. The parts of floors and walls are too short for that in practice. It did not happen in the random worlds of the tests.
- Text, shapes and the HUD go on a layer above, or in screen space, which is above every layer.

### Cutaway

`cutaway(solids, show, view)` takes out each part that hides one of the boxes in `show`. `solids` has holes in those places and the same IDs. `cut` has the parts, to be drawn faded or not at all. The space of the rules does not change.

**Name the hero in the last argument,** as in `cutaway(solids, [hero, guard], view, [hero])`, when it can stand before something that has to be seen. The part under its feet then stays, and hides a piece of what is behind it. Without it the hero can stand on a floor that is drawn faded and that clicks go through. Tiles beside the hero can still open. The [gatehouse](../demos/two-storey-encounter/encounter-view.ts) does not ask for its stairs to be shown while the hero is upstairs, for that reason.

The box decides how much is opened. A larger one opens more around the actor, and the upper half of a body leaves low walls alone.

### Picking

| | `pickSpots` | `pickSurfaces` |
| --- | --- | --- |
| Gives | Spots, `{ surface, gx, gy }`, for `stepProblem` and `findSpacePath` | Surfaces, and the exact point |
| Counts | Everything that is drawn: tops, sides and the inside of holes | Only tops. A pixel on the side of a wall gives the floors behind it |

Both list all candidates, nearest first. The first is what the player sees. For a floor that the player chose, look for its ID in the list. A spot can be a place where nobody can stand, such as the top of a wall. `spotProblem` says so.

**Pick from what is drawn.** Give `pickSpots` the solids of the cutaway, and clicks go through what was taken out. To keep something clickable that is only faded, such as stairs, add its parts from `cut`. The [ruin](../demos/two-storey-ruin/ruin-view.ts) does that.

The edge between two tiles belongs to one of them, as in [every query](#edges-ties-and-tolerance). A side is found by going back in whole units, so its outline can be off by one unit, which is half a pixel with tiles 64 wide.

### Light

`addPointLight` knows no height, so a lamp upstairs also lights the room below. `lightSpace` gives lamps a height, and solids stop their light:

```ts
const { boxes, leftOut } = lightSpace({
  solids: [...level.solids, body(hero)], view: VIEW, shadows: "rays", ambient: { r: 0.1, g: 0.1, b: 0.2 },
  lights: [{ x: 96, y: 96, z: 280, radius: 640, r: 1, g: 0.7, b: 0.4, intensity: 3 }],
});
drawSprite({ ...floorSprite, inSpace: part });                         // a part of a solid
drawSprite({ ...heroSprite, inSpace: { ...body(hero), upright: true } }); // a figure
```

- **It is off** until a frame calls it, and lasts for that frame. Only sprites with `inSpace` are lit by it. The others look as before.
- **`inSpace` is the box that a sprite shows**, the same one that `drawOrder` gets. With that box each pixel is a point on the top or on one of the two sides. The image has to be where `spaceToPixels` puts the box. A figure is `upright`: a flat picture on the middle of its box, lit from all sides.
- **`shadows: "rays"`** tests the line from each pixel to each lamp against every box. **`"floors"`** only tests whether that line crosses a floor. Light then goes through walls and actors. It saves only the boxes that it leaves out: with the same boxes it was 16 to 19% faster on a phone. The result repeats which one is used, so that the game can show it.
- **A frame takes 8 lamps and 256 boxes.** A solid with openings is several boxes, and one that no lamp reaches is none. What does not fit is left out, counted in `leftOut` and named once in the console.
- **Give it the whole level**, not the solids of a cutaway. A roof that was taken out of the picture still keeps the light off, and the light does not jump when the view opens.
- **Each pixel of the image is lit as one place**, so shadows have the pixels of the art at any zoom.
- **Hang lamps well above heads.** Whoever stands right under a low one throws a shadow over the whole room.
- A lamp inside a solid lights nothing. An intensity of 1 is full light at a distance of one tile.

**What a phone can take.** The time goes with the pixels, times the tests for each: one for every lamp that reaches a sprite and every box that can stand between the two. The others are skipped, without a change in the picture.

| | Tests for a pixel | 4 ms on an iPhone allow |
| --- | --- | --- |
| Ground drawn as one large sprite | *lamps × boxes*. Everything is over it | 4 on its whole screen: 1 lamp and 4 boxes, or 16 boxes with floors. 64 at 1280 × 720 |
| A level drawn tile by tile, a sprite for each of `tileParts` | About 2 with 16 boxes and 4 lamps that reach 8 tiles, 3 with 64 boxes, 1 in the gatehouse | **4 lamps and 16 boxes on its whole screen: 3.4 ms.** With 64 boxes it is 5.0 ms, and 1 lamp fits. At 1280 × 720, 8 lamps and 64 boxes fit |

- **Draw floors and walls in tiles** and give lamps a radius that ends. A sprite is one unit: a box that can shade a corner of it is tested for all of it.
- **Let the player switch it off.** On phones, start with it only in a level that is drawn in tiles and stays within the table. One iPhone was timed, and one Mac with an M1 Max, which takes 8 lamps and 64 boxes in such a level in 3.0 ms, 5.0 ms while it does other things on battery, and 4 lamps and 16 boxes over ground as one sprite in the same time.
- `setMaxPixelRatio(1)` lets a page draw 2 to 9 times fewer pixels on a phone, with softer edges. See [Phones](browser.md#phones).
- The [audit](audits/lighting-elevation.md#the-second-run-on-the-same-iphone) has all numbers, and a page to time another device.

**Light decides nothing.** It is a picture, rounded, and not there in a test without a window. Whether a guard sees the hero is for [`checkLine`](#lines-for-sight-and-projectiles) to say. `lightSpace` throws in a rule. The [gatehouse](../demos/two-storey-encounter/README.md) uses it, with T to change or switch it off. How it works and what it was compared with is in [Architecture](architecture.md#light-in-space).

### Mist

`drawMist()` lays mist over a part of a floor. It opens before whoever walks through it, closes behind them within a few seconds, and flows around walls.

```ts
drawMist({
  view: VIEW, area: tileArea(0, 0, 5, 5), solids: level.solids, layer: 0,
  movers: heroes.map(({ id, x, y }) => ({ id, x, y })),       // where they are drawn in this frame
  gusts: strike ? [{ x: strike.x, y: strike.y }] : [],        // blows as long as it is in the list
});
```

- **What hides it comes from the sprites.** Those that say where they are with [`inSpace`](#light) do, floor, wall or figure, pixel by pixel. Sprites without it do not, and neither do those in `withMask()`. Mist in front of an `upright` figure is half as thick, so that nobody gets lost in it.
- **It is a draw on a `layer`**, over all kinds of draws there and below. Bubbles over heads go on a higher one.
- **It finds out the speed** of a mover by its `id`, from where it was a frame before. So give it the position that you draw, with the way between two tiles. A figure that is put on the next tile at once leaves no trail. [The gatehouse](../demos/two-storey-encounter/ground-mist.ts) has rules that do that, and lets the mist glide after them.
- **It takes the light of `lightSpace()`** with its shadows, and without that the ambient light. More lamps and boxes make it more expensive.
- **It decides nothing**, and `drawMist` throws in a rule. It follows the time that frames take, so it is another one in each run. For a guard who does not see through mist, count tiles.
- **One for each frame, in the window.** Its air is worked out for the whole `area`, seen or not. There are at most 256 cells along a side. Up to 10 tiles a cell has 2⅔ units, as in the demo, and above that they get larger and the trails coarser. So lay it in a room, and not over a world.
- **Another `area` or `floor` starts it again**, full of mist. So leave them alone while it is in the picture. Walls can come and go.

**On an iPhone** the demo that it came from took 0.10 ms to move the air of 5 by 5 tiles and 0.16 ms to draw them, with 2 lamps and 14 boxes. The air costs four times as much for twice the side, up to 10 tiles. The picture goes with the part of the screen that the mist covers. The gatehouse with rays and mist ran there at 59 to 60 frames a second, with 3 to 6 slow ones in five seconds. A page counts no more than 60, and nobody has looked how many are slow without mist.

### Cost of drawing

| Level | Parts | `tileParts` | `drawOrder` | `cutaway` | `pickSpots` |
| --- | ---: | ---: | ---: | ---: | ---: |
| The ruin and an actor | 57 | 0.04 ms | 0.05 ms | 0.03 ms | 0.01 ms |
| Two floors of 20 × 20, 40 walls | 833 | 0.2 ms | 1.2 ms | 0.2 ms | 0.01 ms |
| Two floors of 32 × 32, 64 walls | 2,105 | 0.5 ms | 4 ms | 0.5 ms | 0.02 ms |

CPU time, medians with Node 24 on a busy two-core machine. In a large level, order only the parts that are in view.

## From pixel elevation

`IsoTile.elevation` is a number of pixels and says nothing about what is underneath. To convert a map, choose `tileZ` and give each tile a volume:

```ts
top = elevation * TILE_UNITS / view.tileZ;
```

With `tileZ: 64` a unit is one pixel, so every whole elevation converts. With `tileZ: 32`, 24 pixels are 48 units. The sprite position stays the same: `spaceToPixels` of the middle of the tile at `top` is where `drawIsoTilemap` puts the middle of the tile's sprite. Decide on `bottom` too. It is what someone below hits their head on.

`isoDepthLayer` and `drawIsoTilemap` sort by row and know no height. They are enough for a flat map and have not changed. A flat map that is drawn with `drawOrder` instead has the same pixels.

## The two-storey ruin

[ruin.ts](../demos/two-storey-ruin/ruin.ts) is a 5 by 5 level, written [as data](world-authoring.md#levels-as-data), with two floors, stairs, a stairwell, a hole and a low wall. Navigation, sight, rendering and authoring use this one level, so that their answers can be compared. Its tests for [space](../demos/two-storey-ruin/ruin.test.ts) and for [lines](../demos/two-storey-ruin/sight.test.ts) have the expected values written out, and [navigation.test.ts](../demos/two-storey-ruin/navigation.test.ts) has the lengths of paths counted by hand.

[hunt.ts](../demos/two-storey-ruin/hunt.ts) is a small game on it. [hunt-visual.ts](../demos/two-storey-ruin/hunt-visual.ts) is played in a window with the keys or the mouse. It is drawn from the space in its state, and what hides an actor or the stairs is faded. Tab chooses a floor. The hero walks, drops through holes and breaks floors. The ghoul hunts it over the stairs. The raven flies and gets in the way.

The queries are also compared with a [second implementation](../runtime/spatial/reference.test.ts) that counts unit cubes, in 400 random worlds. Movement is compared with [one](../runtime/spatial/movement-reference.test.ts) that pushes bodies through cubes in 200 random levels: every step, every reachable place and every path. Lines are compared with [another one](../runtime/spatial/trace-reference.test.ts) that only asks whether single points are inside, with whole numbers of any size: 6,000 lines in 500 small worlds, and 500 lines at the limit whose crossings almost coincide. The [parity check](simulation.md#the-same-result-in-every-host) runs them in Node and embedded V8.

Drawing order, cutaway and picking are compared with [lines of sight in small steps](../runtime/spatial/iso-stack-reference.test.ts) through 80 random worlds. [ruin-view.test.ts](../demos/two-storey-ruin/ruin-view.test.ts) does the same for the ruin, whole and cut open. [bridge.ts](../demos/two-storey-ruin/bridge.ts) has two people who cross at one tile, over and under a bridge. Its [three reference frames](../demos/two-storey-ruin/bridge-frames.ts) are text, made by lines of sight. `node scripts/check-stacked-floors.mjs` finds them in a real window with three cameras each. It also compares a flat map with `drawIsoTilemap` pixel by pixel, and clicks through the ruin.

## Limits

- Volumes are boxes with rectangular holes. There are no slopes. Stairs are steps.
- `surfaceBelow` looks at one point and does not check for room. A point inside a wall gives the floor under the wall.
- `spaceProblems` does not report overlapping solids or stairs that nobody can climb. [`compileLevel`](world-authoring.md#levels-as-data) does. To test stairs for another actor, call `stepProblem` along them.
- Actors are at most one tile wide and stand in the middle of tiles.
- A tile that two floors share by halves carries nobody.
- Lines are straight and have no width. A thrown arc is several lines. A thick projectile needs more than one line too.
- There is no field of view for a whole level. For a flat grid there is [`fieldOfView`](../templates/default/docs/grids.md#what-a-figure-sees), by its own rules: walls fill their tile up to the middle, and everything is as high as everything else.
- Only the diamond isometric view has a projection.
- One depth for a sprite means that an image wider than its box can cover a neighbor wrongly.
- Neighboring sprites can show hairlines when a pixel of the window falls exactly on the edge between two pixels of the image. That depends on the zoom: the ruin has some at 1.7 and none at 1.8. A whole zoom with the camera at whole numbers has none.
