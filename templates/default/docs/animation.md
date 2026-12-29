# Animation

## Basic Animation

Create a definition once, update state each frame:

```typescript
import { createAnimation, playAnimation, updateAnimation, drawAnimatedSprite } from "@arcane/runtime/rendering";

// Define: textureId, frameW, frameH, frameCount, fps
const walkAnim = createAnimation(spriteSheet, 32, 32, 4, 10);
let animState = playAnimation(walkAnim);

// In onFrame:
animState = updateAnimation(animState, dt);
drawAnimatedSprite(animState, x, y, 32, 32, { layer: 1 });
```

## Animation State Machine (FSM)

Declarative state-based animation with crossfade blending and condition-driven transitions.

```typescript
import { createAnimation, playAnimation } from "@arcane/runtime/rendering";
import { createAnimationFSM, updateFSM, drawFSMSprite } from "@arcane/runtime/rendering";

const idle = createAnimation(spriteSheet, 32, 32, 4, 6);
const run  = createAnimation(spriteSheet, 32, 32, 6, 12);
const jump = createAnimation(spriteSheet, 32, 32, 2, 8);

const fsm = createAnimationFSM({
  initialState: "idle",
  defaultBlendDuration: 0.1,
  states: {
    idle: { animationId: idle, loop: true },
    run:  { animationId: run,  loop: true, speed: 1.5 },
    jump: { animationId: jump, loop: false },
  },
  transitions: [
    { from: "idle", to: "run",  condition: { type: "threshold", param: "speed", value: 0.1, compare: "greaterThan" } },
    { from: "run",  to: "idle", condition: { type: "threshold", param: "speed", value: 0.1, compare: "lessThan" } },
    { from: "idle", to: "jump", condition: { type: "trigger",   param: "jump" } },
    { from: "run",  to: "jump", condition: { type: "trigger",   param: "jump" } },
    { from: "jump", to: "idle", condition: { type: "animationFinished" } },
  ],
});

// In onFrame:
let state = updateFSM(fsm, dt, { speed: Math.abs(vx), jump: justJumped });
drawFSMSprite(state, x, y, 32, 32, { layer: 1, flipX: facingLeft });
```

### Transition Conditions

- `threshold` -- compare a numeric param: `{ type: "threshold", param: "speed", value: 0.1, compare: "greaterThan" }`
- `trigger` -- one-shot boolean: `{ type: "trigger", param: "jump" }`
- `boolean` -- continuous boolean: `{ type: "boolean", param: "onGround", value: true }` (stays in state while true)
- `animationFinished` -- when the current non-looping animation ends

### Blending

The `defaultBlendDuration` crossfades between states. Override per-transition:

```typescript
transitions: [
  { from: "idle", to: "attack", condition: ..., blendDuration: 0.05 },  // quick blend
]
```

## Large Drawn Figures

`createAnimation()` wants cells of one size. That is right for pixel art. A figure that is 600 pixels tall and has 500 frames would take more than a gigabyte that way, most of it empty. Pack such drawings into a frame sheet:

```bash
arcane frames art/hero --out src/assets/hero/hero               # art/hero/walk-00.png, walk-01.png, jump-00.png ...
arcane frames art/hero --out src/assets/hero/hero --scale 0.5   # a quarter of the memory
```

All drawings have one size, with the figure at its place on the canvas, and a transparent background. `frames.json` next to them can say more. Its places are pixels from the top left:

```json
{ "pivot": { "x": 700, "y": 820 }, "fps": 24,
  "clips": { "jump": { "loop": false, "points": { "hand": [[760, 400], [770, 380], null] } } } }
```

The pivot is the point that lands where you draw the figure, such as the ground between the feet. Without it, that is the middle of the bottom edge.

```typescript
import { drawSheetFrame, loadFrameSheet, placeSheetPoint, sheetFrameAt } from "@arcane/runtime/rendering";

const hero = loadFrameSheet("assets/hero/hero.json");

// In onFrame, `time` is in seconds since the clip began:
const frame = sheetFrameAt(hero, "jump", time);
drawSheetFrame(hero, "jump", frame, { x, y, flipX: facingLeft, scale: 0.5, layer: 2 });
const hand = placeSheetPoint(hero, "jump", frame, "hand", { x, y, flipX: facingLeft, scale: 0.5 });
if (hand) drawSword(hand);
```

- **The sheet has 255 colors for all frames together.** Few colors stay exact, and large flat areas do too. The command says how far off the others are. A soft gradient over the whole figure can show steps. Look at it.
- **A page is a PNG with one byte for each pixel,** on the GPU too. Its first four rows are the colors, and the rest are their numbers. It has up to 2048 by 4096 pixels, so 8 MB. The command says what all of them take. Each value counts, so do not let another tool save them again. As a gray PNG, which some tools make of them, the figure gets specks on an iPhone.
- **No materials and no lighting.** A frame sheet has a shader of its own, so `materialId` does not work with it. `tint` and `opacity` do, and [a shader of yours](#a-shader-for-a-large-figure) can ask for the lights.
- **`flipY` turns it upside down** around the pivot, for a mirror image on wet ground.
- **Drawn smaller than a third of its size,** it begins to flicker. Pack it with `--scale` for that.
- **Load the next level in the background** with `loadFrameSheet(path, { background: true })`, after `preloadTextures()`. `getLoadingProgress()` counts its pages. `unloadFrameSheet()` frees them.
- **Later levels need `--include assets/hero`** in `arcane web` and `arcane build`, as other files that are not loaded in the first two seconds.

### A Shader for a Large Figure

A page holds numbers of colors, so a shader cannot read it with `textureSample()`. `sheet_color(in.tex_coords)` gives the color of the figure, as light and without the tint. This one lets gold shine through cracks, and never outside of the figure:

```typescript
import { createShader, drawSheetFrame, setShaderUniform } from "@arcane/runtime/rendering";

const cracked = createShader("cracked", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let color = sheet_color(in.tex_coords);
  let place = in.world_position - shader_params.values[0].xy;
  let crack = 1.0 - smoothstep(1.0, 3.0, abs(place.x + 12.0 * sin(place.y / 15.0)));
  let gold = to_linear(vec3<f32>(0.94, 0.67, 0.15));
  return vec4<f32>(mix(color.rgb * light_at(in.world_position), gold, crack) * in.tint.rgb, color.a * in.tint.a);
}`, { feet: "vec2" });

setShaderUniform(cracked, "feet", x, y);
drawSheetFrame(hero, "jump", frame, { x, y, shaderId: cracked });
```

- **Find places on the figure with `in.world_position`,** as above. A frame is made of strips that lie anywhere on a page, so `in.tex_coords` jumps from one to the next.
- **Call it once, and at the top.** It looks at four to 64 pixels of the page, and must not be inside an `if`.
- **The effect presets,** such as `outlineEffect()`, read the texture themselves and do not work with a frame sheet.

## Characters with Bones

Frames are the right choice for pixel art and small characters. Bones pay off when a character has many motions, holds different things, or should go smoothly from one motion into another. Both can be in one scene.

A character is made of separate plain data. Bones have parents. A mesh lies over the bones at rest. A clip only names bones.

```typescript
import { compileClip, compileMesh, compileSkeleton } from "@arcane/runtime/rig";

const skeleton = compileSkeleton({
  id: "arm",
  // Relative to the parent. At rest this arm points right, from the shoulder at 0, 0
  bones: [{ id: "upper", x: 0, y: 0 }, { id: "lower", parent: "upper", x: 30, y: 0 }],
  sockets: [{ id: "hand", bone: "lower", x: 28, y: 0 }],
});

const sleeve = compileMesh({
  id: "sleeve",
  positions: [[0, -6], [0, 6], [30, -6], [30, 6], [60, -5], [60, 5]],
  uvs: [[0, 0], [0, 1], [0.5, 0], [0.5, 1], [1, 0], [1, 1]],     // 0-1 over the texture
  triangles: [[0, 2, 1], [1, 2, 3], [2, 4, 3], [3, 4, 5]],       // numbers of positions
  weights: [{ upper: 1 }, { upper: 1 }, { upper: 0.5, lower: 0.5 }, { upper: 0.5, lower: 0.5 }, { lower: 1 }, { lower: 1 }],
}, { skeleton, file: "sleeve.json" });

// [seconds, offset from rest] in radians, clockwise. Also x, y, scaleX and scaleY
const attack = compileClip({
  id: "attack", duration: 0.3,
  bones: { upper: { rotation: [[0, -1.5], [0.3, 0.4]] }, lower: { rotation: [[0, -1], [0.3, 0]] } },
}, skeleton);
```

Compile once, when the game loads. A wrong index, a missing bone, bones in a circle or weights that do not add up to 1 throw an error with the file and the place.

Every frame, go from a time to a pose, to bones, to vertices:

```typescript
import { blendPoses, deformMesh, placeBones, placeSocket, samplePose } from "@arcane/runtime/rig";
import { drawMesh } from "@arcane/runtime/rendering";

// Blend out of the attack during 0.2 seconds
const pose = blendPoses(samplePose(attack, attack.duration), samplePose(idle, time), Math.min(time / 0.2, 1));
const bones = placeBones(skeleton, pose);
const at = { x: hero.x, y: hero.y, flipX: hero.facesLeft };

drawMesh(sleeve, { textureId: skin, ...at, layer: 1, depth: hero.y, vertices: deformMesh(sleeve, bones) });
// Whatever is in the hand: a sprite of an atlas with a pivot at its grip, or a mesh
weapons.draw(hero.weapon, { ...placeSocket(bones, "hand", at), layer: 1, depth: hero.y + 0.01 });
```

- `flipX` mirrors around the origin of the character, and what it holds with it.
- Parts of one character with the same layer and depth cover each other in the order of drawing.
- With a `depth`, pixels are opaque or left out, as for [sprites](rendering.md#depth-within-a-layer).
- `placeSocket()` and all other functions of `rig` work in rules and tests. Two poses can be compared with `assert.deepEqual`.
- For a loop, end each list of keys with the value it begins with.
- Use several rows of vertices around a joint, with weights that change step by step. The [marionette](https://github.com/jsvd/arcane/blob/main/demos/marionette/marionette.ts) has a function for that.
- Draw the same mesh object every frame. A new object is a new upload that stays loaded.

### Many small shapes in one draw

Sparks, a trail or a ribbon change their number and their colors all the time. Make one mesh with room for the most that there can be, and say how much of it to draw:

```typescript
import { createSolidTexture, drawMesh } from "@arcane/runtime/rendering";

const MOST = 500;
const sparks = {
  positions: new Float32Array(MOST * 6),
  uvs: new Float32Array(MOST * 6),
  indices: Uint16Array.from({ length: MOST * 3 }, (_, i) => i),
};
const white = createSolidTexture("white", { r: 1, g: 1, b: 1, a: 1 });
const vertices = new Float32Array(MOST * 6); // x and y of three corners
const colors = new Float32Array(MOST * 12); // red, green, blue and alpha of three corners

function drawSparks(list: readonly { x: number; y: number; life: number }[]) {
  const triangles = Math.min(MOST, list.length);
  for (let i = 0; i < triangles; i++) {
    const { x, y, life } = list[i];
    vertices.set([x, y - 6, x + 2, y, x - 2, y], i * 6);
    colors.set([1, 1, 0.6, life, 1, 0.3, 0, 0, 1, 0.3, 0, 0], i * 12); // Bright at the tip, gone at the end
  }
  drawMesh(sparks, { textureId: white, x: 0, y: 0, vertices, colors, triangles, blendMode: "additive" });
}
```

`colors` multiply the `tint`. A mesh with colors and a `depth` is blended like a see-through sprite.
