# Assets

> **No assets?** For procedural graphics without image files (backgrounds, UI, effects, prototyping), see [sdf.md](sdf.md). SDF shapes are resolution-independent and defined entirely in code.

> **Figures that turn and walk, and solid things?** A script can sculpt them and paint every frame, see [sculpting.md](sculpting.md).

## Finding Assets with Skills

Use the built-in skills to browse and setup game assets:

```
/sprite      # Open sprite catalog browser
/sound       # Open sound catalog browser
```

The skills will:
1. Launch `arcane catalog` which opens a visual browser UI
2. Let you get packs, browse, and select sprites/sounds
3. Generate ready-to-use TypeScript code from your selections
4. Copy assets from cache to your project's `src/assets/` directory

## Built-in Asset Catalog

Arcane includes a built-in catalog of CC0 (public domain) game assets, primarily from **Kenney.nl**. A pack is kept in `~/.cache/arcane/packs/` and what you choose is copied to your project.

**An agent cannot get a new pack.** The site gives them to browsers only. The catalog shows a person the page of the pack and takes the zip file that they download there. That is needed once for each pack.

All assets are CC0 — use freely in any project.

## Manual Asset Setup

If you prefer to set up assets manually:

### Sprites with Atlas Loader

```typescript
import { loadAtlasFromDef } from "@arcane/runtime/rendering";

// Define sprites (coordinates from catalog or measured manually)
const atlas = loadAtlasFromDef({
  id: "my-sprites",
  primarySheet: "spritesheet.png",
  sheetWidth: 512,
  sheetHeight: 512,
  sprites: {
    "player": { x: 0, y: 0, w: 32, h: 32 },
    "enemy": { x: 32, y: 0, w: 32, h: 32 },
    "coin": { x: 64, y: 0, w: 16, h: 16 },
  },
}, { basePath: "assets/" });

// Draw sprites (centered at position)
atlas.draw("player", { x: 100, y: 200, scale: 2 });
atlas.draw("enemy", { x: 300, y: 200 });
atlas.draw("coin", { x: 150, y: 180, layer: 5 });
```

### Individual Textures

```typescript
import { loadTexture, drawSprite } from "@arcane/runtime/rendering";

const playerTex = loadTexture("assets/player.png");

drawSprite({
  textureId: playerTex,
  x: 100, y: 200,
  w: 32, h: 32,
  layer: 1,
});
```

**PNG or WebP.** Both work in the window, in browsers and in a game made with `arcane build`. WebP is smaller, and without loss it has the same pixels. Browsers also show JPEG, GIF and AVIF, but the window does not, so `arcane check` refuses those that the game asks for until its first frame.

### Sounds

```typescript
import { loadSound, playSound, playMusic } from "@arcane/runtime/rendering";

const jumpSfx = loadSound("assets/sounds/jump.wav");
const bgMusic = loadSound("assets/music/theme.ogg");

playSound(jumpSfx, { volume: 0.8 });
playMusic("assets/music/theme.ogg", 0.5);
```

`arcane check` starts the game without a window, plays one frame, and says which images and sounds do not exist among those that it asked for by then. So load what you can at the start. Then a wrong name shows at once, also one that your code puts together.

### Data Files

A level or a list of places can be a file of its own. It is there at once, in a rule too:

```typescript
import { loadJson, loadText } from "@arcane/runtime/rendering";

function readLevel(n: number) {
  const { enemies } = loadJson<{ enemies: { x: number; y: number }[] }>(`assets/level-${n}.json`);
  return { enemies, rows: loadText(`assets/level-${n}.txt`).trim().split("\n") };
}
```

Nothing checks that a JSON file has the type that you name. A browser build takes files that end in `.json`, `.txt`, `.csv`, `.fnt`, `.wgsl` or `.md`. One that the game reads after its first two seconds needs `--include`.

## See Everything You Have

```bash
arcane gallery               # writes .arcane/assets.html, and says the same in words
arcane gallery --one-file    # with pictures and sounds in it, to send it to a phone
```

The page shows every picture, plays every animation of a built sheet and every sound, with its size, loudness, source and license. It plays five seconds of the game and names what is missing, what has no license, and what nobody names in the source. Tap something, write what should change, and copy that for the agent.

A license counts if it is in the `*.assets.json` of a sheet, if a script of the game made the sound, or if a file `LICENSE`, `License.txt` or `CREDITS` lies beside the file or in a folder above it. Files loaded only in a later level count as "named in the source, but not loaded".

## Say Once How It Looks

Pictures from several days drift apart: one has an outline and the next has none. So write it down in `src/assets/style.json`:

```json
{
  "edges": "smooth",
  "outline": { "color": "#22182c", "width": 2 },
  "exceptions": { "shadow.png": "Soft on purpose", "built/ground.05a7c15c842a.png": "Floor tiles have no outline" }
}
```

- **`sculpt()` takes edges and outline from it**, so that a new thing fits without being told. A script that says something else keeps that.
- **`arcane gallery --check`** names every picture that does not fit, and by what, and fails.
- `"edges": "hard"` is for pixel art, and allows a `palette`: a list of all colors, `["#1c1a2b", "#c8323c"]`.
- A picture that is different on purpose gets a line in `exceptions`, with the reason.

It checks what can be measured without doubt. Whether two pictures have the same light, size or spirit, only a look at the page tells.

## Building a Sheet from Sources

For a character with several animations, let the build make the sheet. It checks the art before the game sees it. It needs Node 24, no packages and no network:

```bash
arcane assets                           # every *.assets.json below this folder
arcane assets --check                   # write nothing, and fail if a build would
arcane assets --page .arcane/look.png   # also draw all sprites on one page, to look at
```

`src/assets/imp.assets.json` says where the pictures come from and what they mean. All positions are whole pixels from the top-left corner of a frame, with y down:

```json
{
  "format": "arcane.assets", "version": 1, "id": "imp",
  "frame": { "w": 16, "h": 16 }, "padding": 1, "pivot": { "x": 8, "y": 16 },
  "alpha": "hard",
  "requires": { "points": ["hand"], "shapes": ["body"] },
  "sources": {
    "drawn": { "file": "imp.png", "license": "CC0-1.0", "origin": "Drawn by Ana", "channels": { "emissive": "glow" } },
    "glow": { "file": "imp-glow.png", "license": "CC0-1.0", "origin": "Drawn by Ana" }
  },
  "sprites": {
    "walk": {
      "source": "drawn", "cells": [0, 1], "fps": 8, "loop": true, "grounded": true,
      "points": { "hand": [{ "x": 12, "y": 9 }, { "x": 13, "y": 8 }] },
      "shapes": { "body": { "x": 4, "y": 2, "w": 8, "h": 14 } }
    }
  }
}
```

The build writes `built/imp.ts` and the sheets beside it:

```typescript
import { loadAtlasFromDef, placeSprite } from "@arcane/runtime/rendering";
import { imp } from "./assets/built/imp.ts";

const atlas = loadAtlasFromDef(imp, { basePath: "assets/built/" });
const pose = { x: hero.x, y: hero.y, scale: 3, flipX: hero.facesLeft, frame };

atlas.draw("walk", pose);                                       // (x, y) is the pivot: the feet
const { points, shapes } = placeSprite(imp, "walk", pose);      // in the world, and without a window
```

- **Checks**: frame sizes, missing cells, empty frames, padding, positions outside the frame, missing points and shapes, and channels that do not fit the picture. `"grounded"` finds feet that leave the pivot line, and `"alpha": "hard"` finds half transparent pixels. If anything is wrong, the build lists all of it, fails and leaves the last valid build alone, so `arcane dev` does not reload
- **Only what changed**: a new emissive picture makes only the emissive sheet. Moving a point makes no sheet. Commit `built/` and `generated/`
- **Existing sheets**: `"grid": { "x": 19, "y": 18, "spacing": 2 }` skips a border and gaps, as in many catalog packs. Copy the pack below the manifest and name its license and page
- **Channels**: `normal` has red to the right, green **up** and blue toward the viewer. Turn green around if your tool writes it down. The build does not notice. Both channels are in `imp.channels`, and drawing ignores them
- **Loading the module needs no window**, so rules and tests can use the shapes

### Generated Images

A source can have a `generator` with a `version`, `inputs` and `params` in place of a `file`. The engine has two, and a build runs them again when an input changes:

| Generator | Makes |
| --- | --- |
| `pixel-text` 1 | Cells drawn as text, with one letter for each pixel. See [knight.txt](https://github.com/jsvd/arcane/blob/main/demos/knight/assets/knight.txt) |
| `interpolate` 1 | The frame between two others. Expect to replace most of them. See [the evaluation](https://github.com/jsvd/arcane/blob/main/docs/audits/sprite-interpolation.md) |

**Any other tool**, such as an image model, never runs in a build. Write an adapter, run it once and look at the result:

```javascript
// tools/painter.mjs
export default {
  name: "painter", version: "3", // as in the manifest
  async generate(inputs, params, frame) { /* ... */ return { width, height, data }; }, // RGBA
};
```

```bash
arcane assets --generate painted --adapter tools/painter.mjs src/assets/imp.assets.json
```

The picture stays in `generated/` with a record of the tool, its version, its settings and its inputs. Later builds use the picture. When one of these changes, the build stops and asks for a new run.

**To fix one cell by hand**, save it as a PNG and list it. The build says which hash to write in `replaces`:

```json
"fixes": [{ "cell": 2, "file": "fixes/painted-2.png", "replaces": "5724600850b5" }]
```

The fix stays when the generator runs again. If the cell below it changes, the build stops until you have compared the two. Do not edit files in `generated/`: a build refuses to overwrite such an edit, and cannot use it either.

## Pictures from Your Own Script

Scripts that make assets go into `tools/`, and what they write into `src/assets/`. They are no part of the game, so they can use all of Node 24:

```javascript
// tools/pot.ts. Run it with: arcane run tools/pot.ts
import { writeFileSync } from "node:fs";
import { encodePng } from "@arcane/runtime/assets/png.mjs";

const width = 32, height = 32;
const data = new Uint8Array(width * height * 4); // red, green, blue and alpha of each pixel
for (let y = 8; y < height; y++) for (let x = 4; x < 28; x++) data.set([180, 90, 50, 255], (y * width + x) * 4);
writeFileSync(new URL("../src/assets/pot.png", import.meta.url), encodePng({ width, height, data }));
```

- Commit the script and the picture. `arcane dev` does not run it, and shows a new picture after a restart.
- `arcane check` checks the types in `tools/` too. What comes from Node may be anything there, until you run `npm install --save-dev @types/node`. `arcane test` and `arcane dev` leave the folder alone.
- A script can import files of the game, such as `../src/level.ts`. Start it with `arcane run`, because Node alone does not know `@arcane/runtime`.
- Do not write a painter for figures or things: [there is one](sculpting.md).
- For a sheet with several frames, write the frames and let [the build](#building-a-sheet-from-sources) put them together.

## Path Resolution

Paths start at the folder of your entry file:

```
my-game/
└── src/
    ├── visual.ts      # Entry file
    └── assets/
        ├── sprites/player.png    # "assets/sprites/player.png"
        └── sounds/
```

A picture that is not there is drawn in pink, and the terminal says where it was looked for. Tests know nothing of this, because they read no pictures.

## Caching & Preloading

`loadTexture()` and `loadSound()` keep what they loaded: the same path gives the same number again.

`loadTexture()` has the picture there for the next frame. In the window, that frame waits for it, which nobody notices for a few small pictures. Large ones for a new level hold up the game, so load those while it goes on.

### A Loading Screen

```typescript
import { createGame } from "@arcane/runtime/game";
import { drawSprite, getLoadingProgress, loadTexture, preloadTextures } from "@arcane/runtime/rendering";
import { drawBar } from "@arcane/runtime/ui";

const HARBOR = ["assets/harbor.webp", "assets/crab.webp"];
const game = createGame();

preloadTextures(HARBOR); // When the player goes to the next level
game.onFrame(() => {
  const progress = getLoadingProgress();
  if (progress < 1) return drawBar(100, 280, 600, 24, progress, { screenSpace: true });
  drawSprite({ textureId: loadTexture("assets/harbor.webp"), x: 0, y: 0, w: 1024, h: 512 });
});
```

- **The numbers are true.** A picture counts when it can be drawn. One that is missing counts too, so that the screen always ends. `getFailedTextures()` names those, and they are drawn in pink.
- **Pass the same options** to both functions. Each filtering and format is a texture of its own.
- **Do not let a rule wait for it.** `step` has no loading in it, and tests, `arcane call` and `arcane test` find every picture there at once.
- **In a browser,** `loadTexture()` does not wait either, and a picture shows when it arrives.
- **For players,** `arcane build` and `npm run web` pack what the game asks for in its first moments. Name the pictures of later levels with `--include assets/harbor.webp`.

### Giving Memory Back

A picture stays in memory until the game ends, and takes four bytes for each pixel, however small its file is: 2048 by 2048 are 16 MB. `unloadTexture()` frees it. Do that between two levels, not in every frame.

```typescript
import { loadTexture, preloadTextures, unloadTexture } from "@arcane/runtime/rendering";

function goTo(next: string[], last: string[]): void {
  for (const path of last) if (!next.includes(path)) unloadTexture(loadTexture(path));
  preloadTextures(next); // Then a loading screen
}
```

- **It is gone for everybody**, because all who ask for a file get the same texture. Give back what no part of the game draws any more.
- **Do not keep the old number.** Loading the file again gives a new one. Call `loadTexture(path)` where you draw. That is fast, and always right.
- **Pink with a message in the terminal** means that something still draws with the old number, such as an atlas or a tilemap from the last level. Make those again.
- **One byte in place of four** is enough for a picture of values, such as heights or numbers of colors, that a shader of your own reads: `loadTexture(path, { format: "r8" })`. In the shader, `textureLoad(t_diffuse, at, 0).r` is the value in the file divided by 255. It holds no colors: without a shader it is red, and a missing file is not shown in pink. `getFailedTextures()` names it. **Do not save it as a gray PNG:** an iPhone changes the values of those. A lossless WebP, a PNG with a palette and one with RGB arrive as they are. `arcane frames` [makes such pictures](animation.md#large-drawn-figures) from drawings.
- **Render targets** have `destroyRenderTarget()`. What only `createMaterial()` loaded stays. A picture that `loadTexture()` gave too can be freed, and the material goes on without it.
