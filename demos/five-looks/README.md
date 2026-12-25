# Five looks

**How flexible in aesthetics is this engine? Can the same game have five very different looks?** Yes. This is one small turn-based game with one file of rules, and five looks that share nothing but those rules. A button changes the look in the middle of a turn, and the turn goes on.

```sh
arcane dev demos/five-looks/five-looks.ts        # --set look=paper starts with another look, and --set room=1 in another room
node runtime/browser/build.mjs demos/five-looks/five-looks.ts --out dist/looks --title "Five Looks"
```

**To play:** take the key out of the chest and reach the stairs. Tap a tile beside you to go there or to hit who stands there, or swipe. Tap yourself to wait. Foes show where they will hit one turn before they do: step aside. The lamp can be put out, and in the dark nobody sees further than two tiles. Keys: arrows, Space to wait, `1` to `5` for the looks, `n` for a new game.

## The looks

| | Seen from | A step | A hit | HP | Letters |
| --- | --- | --- | --- | --- | --- |
| [**Ink**](looks/ink.ts) | Straight above, a painted sheet | Pulled by a brush that leaves a stroke, which dries | A cut in red, and drops. The dead run out into a blot | Blossoms on a branch | Painted |
| [**Tube**](looks/tube.ts) | A camera in real perspective, that drifts | Glides, and the glass glows on behind it | The picture loses its hold. The dead fall apart into their lines | A heartbeat with a peak for each | One line of light |
| [**Pixel**](looks/pixels.ts) | Slanted tiles, 130 pixels wide | Four pictures, four pixels each | White for a moment, digits jump up | Hearts | 3 by 5 pixels |
| [**Clay**](looks/clay.ts) | A slanted tray on a table | A hop between held pictures, twelve a second | Squeezed, crumbs come off. The dead are pressed flat | Hearts that a thumb flattens | Rolled |
| [**Paper**](looks/paper.ts) | The seats of a theatre: each row is a strip behind the next | Carried on a stick | Turns around its stick, scraps fly. The dead tip over behind the strip | Stars on strings | Cut out |

Each has five sounds, its own words for the end, and its own six buttons. **The sounds were never heard**, only measured.

## What a look is

`draw(scene)`, `placeOf(cell)` and `cellAt(x, y)`: [look.ts](look.ts). A scene is the world before the last turn, the world after it, its events and the seconds since. **A look keeps no state of the game**, which is why another one can take over in the middle of a jump. `tell()` works out when in a turn each thing happens. How it happens is up to the look. For a sixth, write one file and add it to [looks/index.ts](looks/index.ts).

| | Lines | Drawn with | Draw calls | Made before |
| --- | ---: | --- | ---: | --- |
| Rules: [game.ts](game.ts) | 283 | Nothing | | |
| Shared: page, scene, line letters | 423 | `withMask()` for the change of the look | | Sounds, 114 lines |
| Ink | 620 | Meshes with moving vertices, three shaders, `multiply` | 57 | Nothing |
| Tube | 514 | Meshes with moving vertices, one shader, `additive`, its own perspective | 64 | Nothing |
| Pixel | 634, of which 247 are pictures as text | A texture made at the start, two render targets, two shaders | 3 | Nothing |
| Clay | 319 | Sprites from sculpted sheets, `depth`, `multiply`, `additive`, one shader | 54 | 4.5 MB of pictures, 808 lines |
| Paper | 376 | Sprites from a cut sheet, one shader | 5 | 0.6 MB of pictures, 246 lines |

The draw calls are those of one frame in the first room, from `get_frame_stats`. Ink, Tube, Clay and Paper take one render pass and one shader over the whole screen. Pixel takes three passes, of which two are 130 pixels wide.

**No picture was downloaded and no image model was used.** Two looks load pictures, and scripts here make them: [tools/clay.ts](tools/clay.ts) sculpts solids of formulas and photographs them with light and shadows, in two to three minutes, and [tools/paper.ts](tools/paper.ts) cuts polygons in seconds.

## What was easy

- **The rules never got in the way.** `step` returns the events of a turn with who, where and how much. All five looks are made of those alone, and none asked for a change of a rule.
- **Vertices of your own.** `drawMesh()` with new positions in every frame carries two looks that no picture file could: strokes that tremble, and lines in perspective.
- **Shaders on any sprite or mesh**, with the position in the world. Paper, the grain, the glass and the light on the stage are a few lines each.
- **`withMask()` holds two whole looks at once.** The circle that brings in a new look is three lines.
- **Pictures from a script.** A PNG written by Node is all that the engine needs, so everything that a script can work out can be a look.

## What the engine made hard

| Limit | Where | What this demo does |
| --- | --- | --- |
| `arcane call` takes pictures of 800 by 600 pixels only. Nobody can look at an upright phone, or at its sharper pixels | `cli/src/commands/call.rs`, `Camera::open` | Every picture for this work came out of Chromium |
| A mesh has one color, and always draws all of its vertices | `runtime/rendering/mesh.ts` | `createSwarm()` keeps each mesh in several sizes, and one call for each color and brightness |
| A shader reads one set of numbers for each draw call, so what differs between sprites costs a call each | `runtime/rendering/shader.ts` | Clay works out the light for each figure in TypeScript and gives it as `tint` |
| Lamps with shadows need the isometric view of the engine. Another camera gets none | `runtime/rendering/space-light.ts` | The light of the lamp in Clay is a picture of its own that is added. Its shadows are real, but do not move |
| A render target is always enlarged softly | `core/src/renderer/texture.rs`, `register_render_target` | Pixel has a shader that picks the middle of each pixel |
| There are two fonts, and no tool for others | `runtime/rendering/text.ts` | Three alphabets were made by hand |
| Opacity mixes light, so black ink with 90% comes out grey | [Colors](../../templates/default/docs/rendering.md#colors) | The shader of the brush bends the curve |
| Effects such as `bloom` go over the whole frame, so two looks cannot have their own while one replaces the other | `runtime/rendering/postprocess.ts` | None is used. The glow of Tube is in its lines |
| Shapes such as `drawCircle()` lie above all sprites of their layer and cost passes, and SDF shapes have no texture | [Drawing](../../templates/default/docs/drawing.md) | None is used but for the mask |
| Sounds come from files only | `runtime/rendering/audio.ts`, `loadSound` | A script writes 25 of them |

**The engine draws none of this by itself.** Its ready-made parts, shapes, UI, effect presets and text, all have one look, and a game of these five would look like none of them. What is flexible is what lies below: textures, meshes, shaders, masks and layers. Most of the lines above are the price of that.

## For what it is the wrong tool

- **Real 3D**: a camera that goes around, light and shadows that move over surfaces. Tube has a perspective because lines are easy, and Clay is photographs.
- **Characters with many smooth poses in a painted style.** Clay has six poses in four directions. A game with a hundred animations needs an artist or another tool for the pictures. [Bones and meshes](../marionette) help with cut-out figures.
- **Photographs, film and very large painted scenes.** There are only PNG files, which are large, and textures are never made smaller for distance.
- **Much text in many scripts or styles.**

## What was checked

`node --test demos/five-looks/*.test.ts` plays the rules, random games in every room, and a whole game by taps in each look without a window, and finds the same world after every turn as with the rules alone. It was looked at in Chromium at 390 by 844 with the notch of an iPhone, and at 390 by 664, in every look and at steps, hits, deaths, in the dark and at both ends.

**Not checked:** a real phone, its speed, and how it sounds. In Node, the script of the slowest look, Ink, took a median of 2 ms for a frame on a busy computer with two processors, and that of the others up to 1.1 ms. That says nothing about a phone.
