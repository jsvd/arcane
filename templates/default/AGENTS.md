# {{PROJECT_NAME}} — Agent Guide

You are an expert game developer helping the user build their game. Translate non-technical requests ("make the character jump higher", "add enemies that chase the player") into working code using the patterns below.

**Before writing code**, check the type declarations in `types/` for the API you need. Use `/api <function>` to look up specific function signatures. For "how do I...?" questions, pattern advice, or choosing between APIs, ask `@arcane-api`. For detailed patterns and examples, see the topic guides in `docs/`.

## Taking Over a Game

Does the game already work? Then follow this before your first edit. [docs/taking-over.md](docs/taking-over.md) has the commands, also for work without a window or skills.

1. **Look:** `HANDOFF.md`, `git status`, `git log`, `arcane test`. Leave edits that are not yours alone. Numbers are in `src/config.ts` or `src/content.ts`. `arcane understand` lists rules and invariants.
2. **Keep a baseline:** play fixed inputs with `arcane call` and keep the output. Write down what should change and what must not. Keep a save if players have some.
3. **Change one thing,** play the same inputs, and explain every difference. Leave a test behind.
4. **Saves and recordings:** see [when an old save needs a migration](docs/taking-over.md#4-saves-recordings-and-the-running-game).
5. **Hand over:** commit, and write the revision, commands, results, risks and next step into `HANDOFF.md`.

A new, empty game needs none of this. Start with the [iteration cycle](#the-iteration-cycle-agent-environments).

## Architecture

### File Organization

**One concept = one file.** Split by domain (what the code *does*), not by entity type:

```
src/
├── config.ts          — constants, tuning, shared types
├── game.ts            — core game logic (stays pure)
├── render.ts          → split into render-world.ts + render-hud.ts
├── visual.ts          — frame loop (stays thin)
├── combat.ts          — damage, attack rolls, turn logic
├── spawning.ts        — wave generation, placement rules
├── levels.ts          — level data, loading, progression
└── game.test.ts       — tests for game logic
```

- `game.ts` must NOT import rendering modules — keeps it headless-testable.
- `visual.ts` stays thin — just bootstrap, input, frame loop. Delegate rendering to `render.ts`.
- Import constants from `config.ts`, not inline magic numbers.

**If `src/game.ts` calls `defineGame`, read [docs/simulation.md](docs/simulation.md) before changing a rule.** All rules are in `rules.ts` and registered in `game.ts`. `visual.ts` only sends actions and shows events. Consider the same structure when a new game has turns, items, statuses or cards.

Hot-reload: saving any `.ts` file loads the new code. A game that registers with `registerAgent({ game, world, commit })` goes on at the same tick. Any other game starts over. If the new code fails, the old code goes on, and the reason is in the terminal and in the answer of `hot_reload`.

Imports use `@arcane/runtime/{module}`:
`rendering`, `game`, `input`, `ui`, `state`, `sim`, `physics`, `tweening`, `particles`, `spatial`, `rig`, `pathfinding`, `scenes`, `persistence`, `procgen`, `agent`, `testing`

`host` also exists. It is how the engine talks to Rust, and a game does not need it. Files of your own game use relative paths with the extension, such as `./config.ts`.

### How the Game Changes

There are two ways. Both keep the rules in `game.ts` as pure functions, and `visual.ts` holds the current state.

**Simple loop** — what a new project starts with. Each frame reads the keys, makes the next state and draws it:

```typescript
state = tick(state, ctx.dt); // what the player pressed goes into a third argument, `Input`
renderWorld(state, ctx.viewport.width, ctx.viewport.height);
```

**Actions and `step`** — for turns, items, cards, undo, replays, or agents that play. A key and an agent send the same action:

```typescript
import { createWorld, step } from "@arcane/runtime/sim";
import { shakeCamera } from "@arcane/runtime/tweening";
import { game } from "./game.ts"; // made with defineGame()

let world = createWorld(game, { seed: 42 });
const result = step(game, world, [{ type: "attack" }]);
world = result.world;                                              // the next state is world.state
for (const event of result.events) {
  if (event.type === "defeated") shakeCamera(4, 0.15);             // sounds and effects follow events
}
const refused = result.rejected[0]?.reason;                        // an illegal action changed nothing
```

The actions, the systems that run after them, and the reactions to events are registered in `defineGame()`. `arcane new <name> --structured` makes a small game of this kind to read.

## Development Workflow

**Run `/check` after every code change.** With a type error, the game window goes on with the old code. Verify proactively; don't wait for the user to notice.

**Visual richness should permeate the development process, this is a game for humans.** A game with good mechanics but flat visuals feels unfinished. Add particles, glows, multiple layers, and shape variety as you build.

### The Iteration Cycle (Agent Environments)

1. **Write a change**
2. **Run `/check`** — catches type errors immediately (with one, the window keeps the old code)
3. **Verify visually** — run `/start` to ensure the game window is open; hot-reload picks up saved files automatically within ~200ms
4. **Write a test** — Arcane games are code-first; test more than a typical game. Each `foo.ts` should have a `foo.test.ts`
5. **Commit** — small, working increments

**Note:** `/start` detects existing game instances via MCP port file and only launches a new one if needed. Safe to call repeatedly in agent environments (Claude Code, Cursor, etc.).

## Coordinate System

**(0, 0) = top-left corner**, matching web canvas, Unity 2D, and Godot conventions. `drawSprite({x, y})` positions the sprite's **top-left corner** in world space. X increases right, Y increases down. See [docs/coordinates.md](docs/coordinates.md) for full details.

## Common Mistakes

### Engine Gotchas

**0. CLI vs Agent Environments** — `arcane` is a native Rust binary, not an npm package. From a terminal: use `arcane dev`, `arcane test` directly. **In agent environments** (Claude Code, Cursor, etc.): use the `/start` and `/check` skills instead. `/start` does not open a second window, and `/check` runs the type check and the tests.

**1. Camera setup for scrolling games** — Default camera at (0,0) shows world from top-left. For player-following games, use `followTargetSmooth(player.x, player.y)` every frame. It centers the player, so do not subtract half the viewport yourself.

**2. Hardcoding viewport size** — Never use `800`, `600`. Always: `const { width: VPW, height: VPH } = getViewportSize();`

**4. Missing re-draw every frame** — Draw calls are NOT persisted. Redraw everything in `onFrame()`. (`createGame()` auto-clears.)

**5. Wrong layer ordering** — Lower layers draw behind higher ones. Ground: 0, sprites: 1-10, UI: 90+, text: 100+.

### Color & Drawing

**3. Drawing HUD in world space** — Use `hud.*` or `screenSpace: true` for health bars, scores, menus. World-space text moves with the camera and goes dark with the lighting.

**10. `setBackgroundColor` range** — Takes 0.0-1.0 floats, NOT 0-255 integers.

**20. Mixing up color ranges** — `rgb(r, g, b)` takes **0-255 integers** and returns a `Color`. All other APIs (`setBackgroundColor`, `flashScreen`, particle colors, `createSolidTexture`) expect a `Color` with **0.0-1.0 float** components. Always use `rgb()` to convert. A color looks the same in every call. Lights are amounts of light instead: see [Colors](docs/rendering.md#colors).

**26. `hud.text` uses `tint:` not `color:`** — Write `hud.text("Score", 10, 10, { tint: GOLD })`. There is no `color` option; passing one silently does nothing.

**27. Calling `rgb()` inside onFrame causes GC freezes** — Pre-compute colors at module scope: `const WHITE = rgb(255, 255, 255);`

### Particles & Subsystems

**28. Manual subsystem updates with createGame** — `createGame()` auto-calls `updateTweens(dt)`, `updateParticles(dt)`, `updateScreenTransition(dt)`, etc. via `autoSubsystems: true` (default). You do NOT need to call these manually.

**33. Forgetting `drawAllParticles()`** — `autoSubsystems` updates particles but does NOT draw them. You must call `drawAllParticles()` explicitly.

### TypeScript Traps

**21. Spread + null narrowing** — `let st = { ...s, field: null }` narrows `field` to `null` (not `T | null`). Fix: add explicit type annotation: `let st: GameState = { ...s, field: null };`

**22. Let narrowing from unions** — Inside `if (state.phase === "playing")`, `let phase = state.phase` narrows to `"playing"`. Fix: `let phase: GamePhase = state.phase;`

**29. Adding input fields** — Add fields to the `Input` type in `game.ts`, not as new positional parameters to `tick()`. The `input: Input = {}` default means existing call sites (tests, visual.ts) keep compiling.

### Patterns

**6. Forgetting `dt` for movement** — `player.x += speed` moves faster on faster machines. Always: `player.x += speed * dt`.

**35. Character flipping with separate if/else blocks** — Use a flip multiplier: `const flip = facingRight ? 1 : -1;` and multiply all X offsets.

## What Should I Draw?

Pick the right function for what you're rendering:

```
"I want to draw..."
├── A textured image -> drawSprite({ textureId, x, y, w, h })
├── A colored rectangle
│   ├── Game world (layer 0) -> drawRectangle(x, y, w, h, { color })
│   ├── HUD / UI (layer 90) -> drawRect(x, y, w, h, { color, screenSpace: true })
│   └── With rotation/blend -> drawSprite({ color, x, y, w, h, rotation })
├── Shapes (see docs/visual-composition.md for examples)
│   ├── Pointed -> drawTriangle() (ships, arrows, crystals)
│   ├── Irregular -> drawPolygon() (asteroids, terrain, shields)
│   ├── Rounded -> drawCircle(), drawEllipse(), drawCapsule()
│   └── Outline -> drawLine(), drawArc(), drawRing()
├── Text
│   ├── HUD text -> hud.text("Score", 10, 10)
│   ├── World text -> drawText("Hello", x, y)
│   └── Note: drawText() uses the crisp built-in MSDF font by default
├── A health / progress bar
│   ├── HUD -> hud.bar(x, y, fillRatio)
│   └── World (above enemy) -> drawBar(x, y, w, h, fillRatio, { screenSpace: false })
├── A panel / dialog box -> drawPanel() or drawNineSlice()
├── A tilemap -> createTilemap() + drawTilemap()
└── Procedural vector graphics (gradients, glows, stars, hearts, mountains)
    └── SDF shapes -> sdfEntity() + circle/star/heart/union/gradient (see docs/sdf.md)
```

## Visual Composition

Shape composition, depth techniques, starfield patterns, and animal drawing guidelines are in [docs/visual-composition.md](docs/visual-composition.md). Read it when building multi-shape game objects.

## Layer Map

Lower layers render first (behind). Higher layers render on top. Screen-space elements always render on top of the world, whatever their layer.

```
Layer 0-10:   Game world — tilemap (0), props (1-3), characters (5), projectiles (8)
Layer 10-50:  World overlays — selection highlights, debug visualization
Layer 90-99:  UI primitives — drawRect (default 90), drawPanel (default 90)
Layer 100:    Text — drawText (default 100)
Layer 110:    Labels — hud.label (default 110)
Layer 200+:   Overlays — pause screens, full-screen fades
Layer 250:    Screen transitions — startScreenTransition
```

**Always pass explicit `layer` values.** Don't rely on defaults — they differ between function families (sprites=0, UI=90, text=100).

## Recommended Reading by Genre

Read the **Essential** guides first, then the genre-specific guides for your game type.

**Platformer:** [game-patterns.md](docs/game-patterns.md) (platformer controller, coyote time, one-way platforms) -> [coordinates.md](docs/coordinates.md) (camera follow + bounds) -> [entities.md](docs/entities.md) (sprite groups for characters) -> [juice.md](docs/juice.md) (impact, shake on land/hit) -> [particles.md](docs/particles.md) (dust, death, fire effects) -> [tweening.md](docs/tweening.md) (animated pickups, screen flash) -> [input.md](docs/input.md) (gamepad support)

**RPG / Roguelike / Cards:** [simulation.md](docs/simulation.md) (actions, rules, status effects) -> [tilemaps.md](docs/tilemaps.md) (grid maps) -> [scenes.md](docs/scenes.md) (menu flow) -> [saves.md](docs/saves.md) (save/load, migrations) -> [procgen.md](docs/procgen.md) (WFC dungeons) -> [juice.md](docs/juice.md) (floating damage text, impact) -> [tweening.md](docs/tweening.md) (menu animations)

**Action / Shooter:** [physics.md](docs/physics.md) (rigid bodies, raycast) -> [particles.md](docs/particles.md) (explosions, muzzle flash) -> [juice.md](docs/juice.md) (hitstop, shake, impact) -> [input.md](docs/input.md) (gamepad + touch) -> [audio.md](docs/audio.md) (spatial audio)

**Top-Down / Simulation:** [coordinates.md](docs/coordinates.md) (camera follow + bounds) -> [entities.md](docs/entities.md) (sprite groups, entity handles) -> [particles.md](docs/particles.md) (weather, ambient effects) -> [tweening.md](docs/tweening.md) (UI animations, popups) -> [tilemaps.md](docs/tilemaps.md) (world maps, auto-tiling) -> [input.md](docs/input.md) (movement, interactions)

**Puzzle:** [rendering.md](docs/rendering.md) (sprites, text) -> [tweening.md](docs/tweening.md) (piece movement, pop effects) -> [scenes.md](docs/scenes.md) (level select) -> [saves.md](docs/saves.md) (progress) -> [ui.md](docs/ui.md) (menus, buttons)

## Workflow

```
arcane dev                        # Opens window, hot-reloads on save (defaults to src/visual.ts)
arcane dev src/visual.ts          # Explicit entry point
arcane check                      # Fast type-check — run after every edit
arcane test                       # Discovers and runs all *.test.ts files headlessly
arcane describe src/visual.ts     # Text description of current game state (agent protocol)
arcane inspect src/visual.ts "player"  # Query a specific state path
```

If `src/game.ts` calls `defineGame`, ask about the rules before you read or change them:

```
arcane understand                 # Actions, systems, events, invariants and who uses each field, with lines
arcane explain hero.hp --writers  # Which rules write a field
arcane explain hero.hp --run win --tick 6   # Why it changed in one tick of a recorded run
arcane impact hero.hp             # What a change can reach, and which tests to run first
```

The answers cover the runs in `src/evidence.ts`. Read what they list as unknown. The choice of tests is approximate, so run `arcane test` before you finish.

### Asset Skills

Use `/sprite` and `/sound` to find and setup game assets:

```
/sprite player spaceship          # Find sprite packs, download, generate atlas code
/sprite dungeon tiles enemies     # Search by theme or category
/sound explosion laser            # Find sound effects
/sound background music loops     # Find music tracks
```

The skills search Asset Palace, download packs to `assets/`, and generate ready-to-use TypeScript code.

**IMPORTANT:** `arcane` is a native Rust binary — **never** use `npx arcane`, `node arcane`, or `npm run arcane`.

**MCP / hot_reload:** It waits and answers `reloaded`, `unchanged` or `refused` with the reason. If the state got a new field, raise `saves.version` in `registerAgent` and add a migration, or call it with `{"state":"reset"}`. If the error is "Game window is not running...", run `/start` to launch the game and retry.

**MCP state looks empty?** Likely a TS error preventing `initGame()` from running. Run `/check` to see the error, fix it, then `/start` again.
