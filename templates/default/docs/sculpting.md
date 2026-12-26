# Sculpting Figures and Things

Say in a script what a thing is made of, and get a sheet with every direction and frame of it. "Make the pot taller" is then a change of one number. The script needs Node 24, no packages and no network. The game only loads the finished sheet.

**It is the right tool** for figures that turn and walk, and for solid things: animals, robots, pots, lamps, furniture, vehicles, trees like toys. They look like painted clay, with smooth edges or as pixels.

**It is the wrong tool** for:

- Pixel art that looks placed by hand, and anything below about 16 pixels. Draw it [as text](assets.md#generated-images), one letter for each pixel.
- Flat cartoons, line art, brush strokes, and faces of people that have to look real. Use a pack or an artist.
- Shapes that glow, shine or change size while the game runs. See [sdf.md](sdf.md).
- Hair, grass, cloth and smoke. Solids look like plastic there.
- Floors and backgrounds in one large picture. They take minutes. Tiles are fine: a `box` that is half a tile long and wide, with its top at 0.
- Towns seen at an angle from the front, as in old role-playing games. There are only the three views below.

## From Start to Finish

A mole that walks with a lantern in eight directions, and a pot:

```typescript
// tools/mole.ts. Run it with: node tools/mole.ts
import { ball, clay, cos, lathe, limb, part, sculpt, sin, without } from "../runtime/assets/sculpt.ts";
import type { Color, Part, Vec } from "../runtime/assets/sculpt.ts";

const FUR: Color = [98, 88, 122], CREAM: Color = [244, 224, 196], PINK: Color = [240, 146, 150], DARK: Color = [30, 24, 40];
const TIN: Color = [150, 160, 176], LIGHT: Color = [255, 226, 130], CLAY: Color = [206, 112, 72];

/** Where the lantern hangs. It swings a little. */
const lantern = (angle: number): Vec => [13, 12 + sin(angle), 13];

/** Looks along +x and stands on (0, 0, 0). A walk is one turn of `angle`, and `long` is how far the feet go. */
const mole = (angle = 0, long = 0): Part[] => {
  const up = long * 0.15 * Math.abs(cos(angle));
  const [lx, ly, lz] = lantern(angle);
  return [
    part(clay(6, ball([0, 0, 15 + up], [11, 12, 13]), ball([4, 0, 29 + up], [11, 11, 10])), (x, _y, z) => (x > 7 ? CREAM : FUR)),
    part(clay(3, ball([15, 0, 27 + up], [6, 5, 4]), ball([20, 0, 28 + up], 3)), PINK),
    ...[-1, 1].flatMap((side) => {
      const ahead = side * long * sin(angle), lift = long * 0.5 * Math.max(0, side * cos(angle));
      const hand: Vec = side > 0 ? [lx, ly, lz + 8] : [4 - ahead * 0.6, -16, 14];
      return [
        part(ball([ahead + 3, side * 6, 3 + lift], [7, 5, 3]), PINK),
        part(limb([2, side * 10, 21 + up], hand, 4, 3), FUR),
        part(ball(hand, 3.5), PINK),
        part(ball([12, side * 5.5, 33 + up], [2, 2.5, 3]), DARK, { shine: 1 }),
      ];
    }),
    part(lathe([lx, ly, lz - 6], [[0, 4], [1, 5], [2, 4]]), TIN, { shine: 0.6 }),
    part(ball([lx, ly, lz], [4, 4, 5]), LIGHT, { glow: 1 }),
    part(lathe([lx, ly, lz + 4], [[0, 4.5], [3, 1.5]]), TIN, { shine: 0.6 }),
  ];
};

const pot = (): Part[] => [
  part(without(lathe([0, 0, 0], [[0, 8], [14, 13], [15, 15], [20, 15]]), ball([0, 0, 24], 12)), (_x, _y, z) => (z > 14 ? [230, 140, 92] : CLAY)),
  part(ball([0, 0, 14], [12, 12, 3]), [70, 46, 40]),
];

await sculpt(import.meta.url, {
  id: "mole",
  view: { from: "slanted", tileW: 64, tileH: 32, tileZ: 40 }, // the VIEW of the game
  outline: { color: [34, 26, 44] },
  sprites: {
    stand: { directions: 8, make: () => mole() },
    walk: {
      directions: 8, frames: 8, fps: 12, loop: true, // t goes from 0 to 1 once
      make: (t) => mole(t * 2 * Math.PI, 7),
      points: { lantern: (t) => lantern(t * 2 * Math.PI) },
    },
    pot: { make: pot },
  },
});
```

Run it, draw everything on one page, and **look at the page**:

```bash
node tools/mole.ts                                                # 73 frames, a few seconds 
node runtime/assets/build.mjs --page .arcane/look.png src/assets  # small sheets enlarged, and below in their own size
```

The game loads what was built, and draws the point (0, 0, 0) of the figure where it stands:

```typescript
import { loadAtlasFromDef, placeSprite } from "@arcane/runtime/rendering";
import { mole } from "./assets/built/mole.ts";

const atlas = loadAtlasFromDef(mole, { basePath: "assets/built/" });

// In onFrame. It goes toward `dx` and `dy` on the floor, and (x, y) is where spaceToPixels() or worldToIso() draws its place
const side = (Math.round((Math.atan2(dy, dx) / (2 * Math.PI)) * 8) + 8) % 8;
// Feet that do not slide: one round of this walk covers four times `long`, 28 units. `walked` is how far it has gone
const pose = { x, y, frame: Math.floor((walked / 28) * 8) };
atlas.draw(moving ? `walk.${side}` : `stand.${side}`, pose);
atlas.draw("pot", { x: potX, y: potY });
const { lantern } = placeSprite(mole, `walk.${side}`, pose).points; // for a light, also without a window
```

In a slanted view the arrow keys go along the diagonals of the grid, and each of the eight ways has its painted direction:

```typescript
const right = Number(isKeyDown("ArrowRight")) - Number(isKeyDown("ArrowLeft"));
const down = Number(isKeyDown("ArrowDown")) - Number(isKeyDown("ArrowUp"));
const dx = down + right, dy = down - right; // on the floor. Divide by Math.hypot(dx, dy) before you multiply by a speed
```

A shadow makes it stand on the floor. Draw one below the sprite: `drawEllipse(x, y, 13, 6, { color: { r: 0, g: 0, b: 0, a: 0.3 }, layer: 0 })`. What stands in front of what is the `depth` of the sprites, from [`drawOrder()`](grids.md).

Commit the script, `mole.assets.json`, `generated/` and `built/`. They are [a sheet like every other](assets.md#building-a-sheet-from-sources), with its checks. The script writes the manifest, so change the script and not the manifest. It paints only if it, or a file of yours that it imports, has changed. So give each figure a script of its own, and put what they share into a third file. `node runtime/assets/build.mjs --check` fails if someone forgot to run one.

## What There Is

Units are those of [space](grids.md): 64 are a tile. x runs ahead, y to the right hand of a figure, z up. It stands on (0, 0, 0).

| Solid | Is |
| --- | --- |
| `ball([x, y, z], 8)`, `ball(at, [8, 6, 9])` | A ball, or an egg with a radius for each axis |
| `limb(from, to, 4, 2)` | A stick with round ends, here thinner at the second one: legs, arms, tails |
| `box(middle, [8, 6, 10], 2)` | A box with **half** its length along each axis, and round edges |
| `lathe(foot, [[0, 6], [9, 12], [20, 5]])` | Turned on a wheel, from heights and radii: pots, hats, wheels, columns |
| `clay(5, a, b, c)` | One soft body out of several. The number says how far they flow into each other |
| `both(a, b)`, `without(a, b)` | Only where both are, and `a` with a hole where `b` is |
| `moved(solid, { at, turn, tilt, tip })` | A solid somewhere else. A sword that is made lying along x: `tilt` lifts its point, `turn` turns it around, `tip` leans it to the side. In that order: `tip`, `tilt`, `turn`, `at` |

`part(solid, paint, { shine, glow })` gives it a color. `placed(parts, { at, turn, tilt, tip })` moves finished parts together with their paint, such as a hat that you have made once. Angles are in radians.

**Paint** is `[red, green, blue]` from 0 to 255, or a function of the place, for stripes, spots, a belly or a label: `(x, y, z) => (sin(z * 1.2) > 0 ? RED : CREAM)`. It gets the place from before `moved` and `placed`. `atan2(y, x)` is the angle around a pot.

Take `sin`, `cos` and `atan2` from `sculpt.ts`, and `x * x` in place of `x ** 2`. Those of `Math` have another last digit on another computer, and then the sheet has other pixels there.

| Option of `sculpt()` | |
| --- | --- |
| `view` | `{ from: "side", tile: 32 }`, `{ from: "above", tile: 32 }`, or `{ from: "slanted", tileW, tileH, tileZ }` with the numbers of the game |
| `edges` | `"smooth"`, or `"hard"` for pixel art: no pixel is half transparent, and there are few shades |
| `outline` | `{ color, width }`, or [once for all scripts](assets.md#say-once-how-it-looks). Without it a dark figure gets lost on a dark floor |
| `light` | `"studio"` paints a lamp at the upper left. `"plain"` has only the colors, for games that light their sprites |
| `maps` | `true` also makes a normal map, and a glow map if something glows |
| `folder` | Where the manifest goes, seen from the script. Default: `../src/assets` |

| Of a sprite | |
| --- | --- |
| `make: (t, frame) => parts` | `t` is the time from 0 up to 1, which it does not reach, so frame 0 follows after the last |
| `frames`, `fps`, `loop` | As in every sheet. Default: one frame |
| `directions` | 8 makes `walk.0` to `walk.7`, clockwise from +x. For a side view take 2: to the right and to the left |
| `points` | Places by name, for `placeSprite()` |

## Make It Look Good

- **Look at the page after every change**, at both sizes. What nobody sees in the small one is not there.
- **Begin with the outline of the figure**: two or three large solids in `clay`, that one knows without a face. Then feet and hands, a face last.
- **Large heads, hands and feet.** A detail needs two pixels: 4 units if a tile is 32 pixels wide. An eye that is smaller is a speck.
- **Light against dark.** Dark eyes need a light face, and legs another color than the body. Five or six colors are enough.
- **A foot on the floor** goes back at an even speed, as fast as the figure goes ahead, or it slides. Only the one in the air swings.
- **A walk** has feet that go ahead with `sin` and up with `cos`, one against the other, and a body that goes up twice. Then arms against the legs.
- Check the back and the sides. A thing that sticks out only ahead, such as a nose, hides behind the head in half of the pictures.

**For large screens** paint twice as large and draw half as large: double all numbers of `view`, then `loadAtlasFromDef(mole, { basePath, filtering: "linear" })` and `scale: 0.5`. Do that only with smooth edges.

**In the light of the game** use `light: "plain"` and `maps: true`:

```typescript
const base = "assets/built/";
const materialId = createMaterial({ normal: base + mole.channels.normal, emissive: base + mole.channels.emissive });
atlas.draw("pot", { x, y, materialId }); // a lamp from addPointLight() now lights the side where it stands
```

With `light: "studio"` the glow map works too, for a lamp in a dark room: leave out `normal`.

If you flip a sprite, its relief is flipped with it. See [Materials](rendering.md#materials-normal-maps-and-glow).

## Good to Know

- **Time:** a frame of 40 pixels takes about 0.1 seconds on one processor, one of 100 pixels 0.5 seconds. All processors work. Large pictures and many parts make it slower.
- **All frames of a sheet have one size.** Put a small coin and a large tree into two scripts, or two calls of `sculpt()` in one.
- Every processor runs the script again, so do nothing else in it.
- `"slanted"` is for diamond tiles. Shadows on the floor are not painted. Draw them in the game.
- To test a pose, export it from a file without `sculpt()`, and import that in the script and the test.
