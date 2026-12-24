# Isometric Game Development Guide

This guide covers best practices for building isometric games in Arcane, including camera control, coordinate systems, depth sorting, and direction mapping.

## Coordinate Systems

Arcane uses a **top-left origin (0, 0)** coordinate system that maps cleanly to isometric rendering.

### World Coordinates (wx, wy)
- **wx, wy**: Floating-point world positions in pixels
- Used for: physics, camera follow, sprite rendering
- Origin at top-left corner
- X increases rightward, Y increases downward

### Grid Coordinates (gx, gy)
- **gx, gy**: Integer grid positions (useful for tile-based movement)
- Used for: collision checks, pathfinding, state storage
- Not for rendering—convert to world coordinates for display

### Coordinate Conversion

```typescript
// Grid → World (Isometric diamond projection)
const { x: wx, y: wy } = isoToWorld(gx, gy, { tileW: 64, tileH: 32 });

// World → Grid
const { x: col, y: row } = worldToGrid(wx, wy, { tileW: 64, tileH: 32 });
```

**Important**: Always keep physics/movement in world coordinates. Use grid coordinates for logic only.

## Camera System

### Basic Follow (Instant)

```typescript
import { setCamera, getViewportSize } from "@arcane/runtime/rendering";

game.onFrame((ctx) => {
  const vp = getViewportSize();
  const halfVisW = vp.width / (2 * ZOOM);
  const halfVisH = vp.height / (2 * ZOOM);

  // Center on player (instant, no smoothing)
  setCamera(player.wx - halfVisW, player.wy - halfVisH, ZOOM);
});
```

### Smooth Follow (With Easing)

```typescript
// Exponential damping without rounding artifacts
const smoothness = 0.05;  // Higher = snappier
const currentCam = getCamera();

const desiredX = player.wx - halfVisW;
const desiredY = player.wy - halfVisH;

const dt = ctx.dt;
const lerpFactor = 1 - Math.pow(smoothness, dt);
const newX = currentCam.x + (desiredX - currentCam.x) * lerpFactor;
const newY = currentCam.y + (desiredY - currentCam.y) * lerpFactor;

// Disable rounding to avoid micro-adjustments in isometric games
setCamera(newX, newY, ZOOM, { disableRounding: true });
```

### Setting Bounds

```typescript
// Constrain camera to map area
setCameraBounds({
  minX: 0,
  minY: 0,
  maxX: mapWidth * tileW,
  maxY: mapHeight * tileH,
});
```

## Direction and Animation

### Screen-Aligned Input (Recommended)

Map keyboard input to visual directions on screen:
- **W** (up) → Character faces up-left (NW)
- **A** (left) → Character faces left-down (SW)
- **S** (down) → Character faces down-right (SE)
- **D** (right) → Character faces right-up (NE)

```typescript
import { mapScreenDirectionToSprite, SpriteDirection } from "@arcane/runtime/input";
import { createInputMap, isActionDown } from "@arcane/runtime/input";

const inputMap = createInputMap({ up: ["w"], down: ["s"], left: ["a"], right: ["d"] });

game.onFrame((ctx) => {
  let moveX = 0, moveY = 0;
  if (isActionDown("right", inputMap)) moveX = 1;
  if (isActionDown("left", inputMap)) moveX = -1;
  if (isActionDown("down", inputMap)) moveY = 1;
  if (isActionDown("up", inputMap)) moveY = -1;

  // Map input to character facing direction
  const direction = mapScreenDirectionToSprite(moveX, moveY, {
    style: 'screen-aligned',
    defaultDir: SpriteDirection.S,
  });

  // Select sprite based on direction
  const spriteId = getAnimationFrame(direction, isMoving);
  drawSprite({ textureId: spriteId, x: player.wx, y: player.wy, w: 32, h: 48 });
});
```

### Grid-Aligned Input (Alternative)

For games where the grid itself is aligned to keyboard:

```typescript
const direction = mapScreenDirectionToSprite(moveX, moveY, {
  style: 'grid-aligned',  // W=NE, A=NW, S=SW, D=SE
});
```

## Depth Sorting (Layering)

Isometric games use **Y-coordinate-based depth sorting** to ensure correct rendering order.

### Rule: Higher `gy` = Closer to the Viewer

```typescript
import { isoDepthLayer } from "@arcane/runtime/rendering";

// Calculate layer based on grid Y position
const layer = isoDepthLayer(gy);

// Character should render on top of tiles at same Y
drawSprite({
  textureId: playerTexture,
  x: playerWx,
  y: playerWy,
  w: 32,
  h: 48,
  layer: layer + 100,  // Offset to ensure visibility
});
```

**Common Layer Assignments:**
- Ground tiles: `isoDepthLayer(gy)`
- Objects on ground: `isoDepthLayer(gy) + 1`
- Character/NPCs: `isoDepthLayer(gy) + 10`
- Floating objects: `isoDepthLayer(gy) + 20`
- HUD text: Use `screenSpace: true`

```typescript
// HUD stays on top of world geometry
hud.text("Score: 100", 10, 10);
```

## Bridges, Balconies and Stairs

`IsoTile.elevation` moves a tile up on the screen and nothing else. For levels where actors can stand above and below each other, use [`runtime/spatial`](spatial.md). It has volumes with heights in units, asks which floor is below a point and how much room there is, traces lines of sight and projectiles, and says [how to convert](spatial.md#from-pixel-elevation) elevations. `drawOrder` gives the [depth of each sprite](spatial.md#what-is-in-front), `cutaway` opens roofs and walls in front of an actor, and `pickSpots` finds the floor that was clicked.

## Tile Size Recommendations

Choose tile sizes based on your aesthetic and hardware:

| Size | Use Case | Pros | Cons |
|------|----------|------|------|
| 16×8 | Pixel art, many tiles | See lots of world | Very small sprites |
| 32×16 | Classic roguelike feel | Good balance | Fewer pixels per sprite |
| 64×32 | Modern indie | Detailed sprites | Fewer tiles visible |
| 128×64 | Console quality | AAA polish | Limited viewport area |

**Sprite Height** should be 2-4x tile height to show elevation/walls:
- Tile 32×16 → Sprite 64×128
- Tile 64×32 → Sprite 128×256

## Complete Example

```typescript
import { createGame } from "@arcane/runtime/game";
import { setCamera, getViewportSize, isoToWorld, isoDepthLayer, drawSprite } from "@arcane/runtime/rendering";
import { mapScreenDirectionToSprite, Direction } from "@arcane/runtime/input";
import { createInputMap, isActionDown } from "@arcane/runtime/input";

const game = createGame({ zoom: 1.5 });
const inputMap = createInputMap({
  up: ["w", "ArrowUp"],
  down: ["s", "ArrowDown"],
  left: ["a", "ArrowLeft"],
  right: ["d", "ArrowRight"],
});

let playerGx = 10, playerGy = 10;
let playerWx = 0, playerWy = 0;

const TILE_W = 64, TILE_H = 32;
const SPEED = 150;

game.onFrame((ctx) => {
  // Input
  let moveX = 0, moveY = 0;
  if (isActionDown("right", inputMap)) moveX = 1;
  if (isActionDown("left", inputMap)) moveX = -1;
  if (isActionDown("down", inputMap)) moveY = 1;
  if (isActionDown("up", inputMap)) moveY = -1;

  // Update position
  const moveSpeed = Math.hypot(moveX, moveY) > 0 ? SPEED : 0;
  playerWx += moveX * moveSpeed * ctx.dt;
  playerWy += moveY * moveSpeed * ctx.dt;

  // Get direction for animation
  const direction = mapScreenDirectionToSprite(moveX, moveY);

  // Camera: instant follow without rounding
  const vp = getViewportSize();
  const halfVisW = vp.width / (2 * 1.5);
  const halfVisH = vp.height / (2 * 1.5);
  setCamera(playerWx - halfVisW, playerWy - halfVisH, 1.5, { disableRounding: true });

  // Rendering
  // Draw tiles...

  // Draw player
  const layer = isoDepthLayer(playerGy);
  drawSprite({
    textureId: getPlayerSprite(direction),
    x: playerWx - 32,
    y: playerWy - 64,
    w: 64,
    h: 128,
    layer: layer + 10,
  });
});
```

## Common Pitfalls

### 1. Camera Rounding Artifacts
**Problem:** Camera jumps/micro-adjusts even with smooth follow disabled.
**Solution:** Use `{ disableRounding: true }` in `setCamera()`.

```typescript
setCamera(x, y, zoom, { disableRounding: true });
```

### 2. Characters Disappearing Off-Screen
**Problem:** Character layer is too low, they render behind tiles.
**Solution:** Use large layer offsets (e.g., `layer + 100`) to ensure visibility.

### 3. HUD Text Hidden Behind World
**Problem:** UI text renders behind tile geometry.
**Solution:** Always use `screenSpace: true` for HUD elements.

```typescript
hud.text("Text", 10, 10);                         // always on the screen
drawText("Text", 10, 10, { screenSpace: true });  // on the screen only if you say so
```

### 4. Wrong Direction Animation
**Problem:** Character faces wrong direction compared to movement.
**Solution:** Use `mapScreenDirectionToSprite()` helper with explicit `style: 'screen-aligned'`.

### 5. Grid/World Coordinate Mismatch
**Problem:** Position drifts or snaps unexpectedly.
**Solution:** Keep physics/movement in world coordinates (wx, wy). Use grid coordinates (gx, gy) for logic only, convert to world for rendering.

## Performance Tips

1. **Frustum Culling**: Only draw tiles visible on screen
2. **Sprite Batching**: Group similar sprites together
3. **Tile Pooling**: Reuse tile objects instead of creating new ones each frame
4. **Layer Constants**: Cache layer values instead of recalculating each frame

```typescript
// Cache layer once per position change
const playerLayer = isoDepthLayer(playerGy);
// Use playerLayer throughout frame
```

## Further Reading

- [Height and Stacked Surfaces](./spatial.md) — Levels with several floors
- [Architecture](./architecture.md) — Engine design
- [Rendering Philosophy](./rendering-philosophy.md) — Layer and viewport concepts
- [API Design](./api-design.md) — Naming conventions and function design
