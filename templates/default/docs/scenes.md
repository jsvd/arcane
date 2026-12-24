# Scenes

## Scene Manager

Multi-screen games: title, menu, gameplay, pause, game over.

```typescript
import {
  createScene, createSceneInstance, startSceneManager,
  pushScene, popScene, replaceScene, getActiveScene,
} from "@arcane/runtime/scenes";

const GameScene = createScene<{ score: number }>({
  name: "game",
  create: () => ({ score: 0 }),
  onEnter: (state, ctx) => state,
  onUpdate: (state, dt, ctx) => state,
  onRender: (state, ctx) => { /* draw */ },
  onPause: (state) => state,
  onResume: (state, ctx) => state,
  onExit: (state) => {},
});

startSceneManager(createSceneInstance(GameScene), {
  onUpdate: (dt) => { updateTweens(dt); updateParticles(dt); },
});
```

### Navigation

From within scene callbacks via the `ctx` parameter:
- `ctx.push(instance, transition?)` -- push on top (current pauses)
- `ctx.pop(transition?)` -- pop current (previous resumes)
- `ctx.replace(instance, transition?)` -- swap current for new
- `ctx.getData<T>()` -- get data passed to `createSceneInstance`

### Transitions

```typescript
{ type: "fade", duration: 0.3, color: { r: 0, g: 0, b: 0 } }
{ type: "none" }  // instant (e.g., pause overlay)
```

Scene stack: push adds on top (current pauses), pop removes top (previous resumes), replace swaps top.

### Data Passing

```typescript
const instance = createSceneInstance(GameOverScene, { finalScore: 1000 });
// Inside GameOverScene:
const data = ctx.getData<{ finalScore: number }>();
```

## Save/Load

See [saves.md](saves.md) for save slots, auto-save and migrations.
