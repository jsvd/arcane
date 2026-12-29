# Building a Game

1. **Read** [drawing.md](drawing.md) and the [guides for your kind of game](game-patterns.md#recommended-reading-by-genre).
2. **Write a small change** and a test for it.
3. **Check it:** `arcane test` checks types and runs the tests. `/check` does the same. With a type error the window goes on with the old code, so do this after every edit.
4. **Look at it:** `arcane dev`, or `/start`, which never opens a second window. Saved files load by themselves. [Pictures after certain keys](drawing.md#look-at-it) need no screen.
5. **Commit,** and go on. Keep [HANDOFF.md](../AGENTS.md#change-a-game-that-works) true.

Assets: `/sprite player spaceship` and `/sound explosion laser` find free packs and write the code. See [assets.md](assets.md). Figures and things of your own come [out of a script](sculpting.md), and so do [sounds](making-sounds.md). `arcane gallery` shows [everything you have](assets.md#see-everything-you-have) on one page.

**Easy to miss:**

- **(0, 0) is the top left.** X goes right, Y goes down. `drawSprite({x, y})` places the top-left corner. See [coordinates.md](coordinates.md).
- **Movement needs `dt`:** `player.x += speed * dt`.
- **`{ ...s, field: null }` narrows** `field` to `null`. Write the type: `let st: GameState = { ...s, field: null };`. The same for `let phase: GamePhase = state.phase;` inside an `if` on the phase.

## How a Game Is Made

```
src/
├── config.ts     — constants, tuning, shared types. No magic numbers elsewhere
├── game.ts       — the rules, as pure functions. Never imports rendering, so tests can run it
├── render.ts     — drawing
├── visual.ts     — bootstrap, input, frame loop. Stays thin, holds the current state
└── game.test.ts  — each `foo.ts` has a `foo.test.ts`
```

A project made with `arcane new --structured` has `content.ts` in place of `config.ts`, and also `rules.ts` (the state and every rule that changes it) and `saves.ts` (how the game is saved). `game.ts` lists actions, events and invariants.

**One concept = one file.** Split by what the code does (`combat.ts`, `spawning.ts`, `levels.ts`), not by entity type. Files of your game import each other with the extension: `./config.ts`.

Imports use `@arcane/runtime/{module}`:
`rendering`, `game`, `input`, `ui`, `state`, `sim`, `physics`, `tweening`, `particles`, `spatial`, `rig`, `pathfinding`, `scenes`, `persistence`, `procgen`, `agent`, `testing`. A game does not need `host`, which talks to Rust.

### How the Game Changes

**Simple loop**, what a new project starts with. `visual.ts` calls it each frame. New input goes into the `Input` type, not into more parameters:

```typescript
state = tick(state, ctx.dt); // what the player pressed goes into a third argument, `Input`
renderWorld(state, ctx.viewport.width, ctx.viewport.height);
```

With `ctx.dt` a jump is not quite as high on a screen with 120 pictures a second as on one with 60. If that matters, run `tick` [at a fixed rate](simulation.md#rules-in-plain-functions).

**Actions and `step`**, for turns, items, cards, undo, replays, or agents that play. A key and an agent send the same action, and `defineGame()` in `game.ts` lists actions, systems and reactions. `rules.ts` has the functions. A rule returns a new state, draws random numbers from `ctx.rng` and emits events. It never draws or plays a sound. Read [simulation.md](simulation.md) before you add an action, an effect or an invariant.

## Scripts of Your Own

Scripts that measure the game or make assets go into `tools/`. `arcane run tools/measure.ts` lets one import the game. See [Rules in Node](testing.md#rules-in-node).
