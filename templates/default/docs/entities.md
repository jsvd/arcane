# Entities & Game State

## Immutable State Pattern

State functions are pure: state in, state out. Never mutate state directly.

```typescript
// src/game.ts
export interface GameState {
  enemies: Enemy[];
  score: number;
}

export function spawnEnemy(state: GameState, enemy: Enemy): GameState {
  return { ...state, enemies: [...state.enemies, enemy] };
}

export function removeDeadEnemies(state: GameState): GameState {
  return { ...state, enemies: state.enemies.filter(e => e.hp > 0) };
}
```

## Entity Handles

`createEntity()` binds a world position to a sprite and a tag, and `drawEntities()` draws all of them. For small games without rules in `defineGame`.

```typescript
import { createEntity, destroyEntity, drawEntities, findEntities, findEntity } from "@arcane/runtime/game";
import { rgb } from "@arcane/runtime/ui";

const entities: Entity[] = [
  createEntity(400, 100, { sprite: { color: rgb(255, 100, 50), w: 24, h: 24, layer: 1 }, tag: "ball" }),
  createEntity(400, 550, { sprite: { color: rgb(100, 100, 100), w: 600, h: 20 }, tag: "floor" }),
];

game.onFrame((ctx) => {
  const ball = findEntity(entities, "ball");
  if (ball) ball.x += 60 * ctx.dt;
  drawEntities(entities);
});
```

`destroyEntity(entity)` marks one as inactive, and it is no longer drawn or found. `findEntities(entities, "coin")` finds all with a tag. Things that fall and bounce belong into the state, as [bodies](physics.md#rigid-bodies).

## Sprite Groups

For multi-part characters, see [rendering.md](rendering.md#sprite-groups-composite-characters).

**Flip multiplier for shape-based characters:** Use `const flip = facingRight ? 1 : -1` and multiply X offsets: `drawEllipse(x + flip * 5, ...)`. One set of draw calls handles both directions. See [visual-composition.md](visual-composition.md) for Cat/Unicorn examples.

## createGame() Bootstrap

`createGame()` handles `clearSprites()` and `setCamera()`, and provides `ctx.dt`/`ctx.viewport`/`ctx.elapsed`/`ctx.frame` in the callback.

```typescript
import { registerAgent } from "@arcane/runtime/agent";
import { createGame, hud } from "@arcane/runtime/game";
import { drawSprite } from "@arcane/runtime/rendering";
import { rgb } from "@arcane/runtime/ui";

const game = createGame({ zoom: 2 });

let state = newGame();
// What `arcane describe` shows, and agents while the game runs
registerAgent({ name: "my-game", probes: { state: () => state, score: () => state.score } });

game.onFrame((ctx) => {
  state = update(state, ctx.dt);
  drawSprite({ color: rgb(60, 180, 255), x: state.x - 16, y: state.y - 16, w: 32, h: 32, layer: 1 });
  hud.text(`Score: ${state.score}`, 10, 10);
});
```

What `createGame()` does:
- `autoClear: true` (default) -- clears sprites at frame start
- `background: { r, g, b }` -- pass 0-255 values, converted internally
- Tweens, particles and transitions are updated each frame
