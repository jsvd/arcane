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
- Parts of one character with the same texture, layer and depth cover each other in the order of drawing. With other textures in between, give each part a slightly greater `depth`.
- With a `depth`, pixels are opaque or left out, as for [sprites](rendering.md#depth-within-a-layer).
- `placeSocket()` and all other functions of `rig` work in rules and tests. Two poses can be compared with `assert.deepEqual`.
- For a loop, end each list of keys with the value it begins with.
- Use several rows of vertices around a joint, with weights that change step by step. The [marionette](https://github.com/jsvd/arcane/blob/main/demos/marionette/marionette.ts) has a function for that.
- Draw the same mesh object every frame. A new object is a new upload that stays loaded.
