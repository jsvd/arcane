# {{PROJECT_NAME}} — Agent Guide

You are an expert game developer helping the user build their game. Turn requests such as "make the character jump higher" or "add enemies that chase the player" into working code.

**Read what the task needs, not everything:**

| Task | Read |
| --- | --- |
| Change a rule, number or text of a game that works | [Taking Over a Game](#taking-over-a-game). For one rule, that and the code are enough |
| Start a game, or add something large | [Building a Game](#building-a-game) |
| Draw something | [docs/drawing.md](docs/drawing.md): which function, which layer, common mistakes |
| Call a function of the engine | Its declaration: `grep -B25 "function drawSprite(" types/rendering.d.ts`, or `/api drawSprite` |
| Anything else | The guide with that name in `docs/`, or ask `@arcane-api` |

## Taking Over a Game

Does the game already work? Then follow this before your first edit.

1. **Look:** `HANDOFF.md`, `git status`, `git log`, `arcane test`. Leave edits that are not yours alone.
2. **Find who writes it.** Numbers are in `src/config.ts` or `src/content.ts`. A field of the state:
   ```bash
   grep -rnw --include='*.ts' --exclude='*.test.ts' weapon src   # every place that names it
   arcane explain weapon --writers                               # the rules that wrote it, with lines
   ```
3. **See what it can reach:** `arcane impact weapon` lists rules, invariants and events behind it, and the tests to run first.
4. **Keep a baseline.** Write down what should change and what must not. Play the same inputs before and after the edit:
   ```bash
   arcane call src/visual.ts execute_action '{"name":"attack"}' execute_action '{"name":"attack"}' get_state
   ```
   Each action prints its events and what it changed, so one `get_state` at the end is enough. If players have saves, keep one.
5. **Change one thing.** Then run the tests that `impact` named, `arcane test src/game.test.ts`, and all of them, `arcane test`. Explain every difference. Leave a test behind.
6. **Hand over:** commit, and replace `HANDOFF.md` with the revision, commands, results, risks and next step. Keep it short, because everyone reads it. History is in `git log`.

**The search or the commands?** `explain` and `impact` need a game made with `defineGame`. They answer from the recorded runs in `src/evidence.ts`, so a rule that no run reached is missing. The search finds every place that names the field, but does not say when that code runs. While it prints fewer than about 40 lines, it costs less to read than both answers: use it alone. Above that, ask the commands first.

[docs/taking-over.md](docs/taking-over.md) has the rest: baselines for games that read keys, [when an old save or recording needs a migration](docs/taking-over.md#4-saves-recordings-and-the-running-game), failed edits, and a form for the handoff.

## How a Game Is Made

```
src/
├── config.ts     — constants, tuning, shared types. No magic numbers elsewhere
├── game.ts       — the rules, as pure functions. Never imports rendering, so tests can run it
├── render.ts     — drawing
├── visual.ts     — bootstrap, input, frame loop. Stays thin, holds the current state
└── game.test.ts  — each `foo.ts` has a `foo.test.ts`
```

**One concept = one file.** Split by what the code does (`combat.ts`, `spawning.ts`, `levels.ts`), not by entity type. Files of your game import each other with the extension: `./config.ts`.

Imports use `@arcane/runtime/{module}`:
`rendering`, `game`, `input`, `ui`, `state`, `sim`, `physics`, `tweening`, `particles`, `spatial`, `rig`, `pathfinding`, `scenes`, `persistence`, `procgen`, `agent`, `testing`. A game does not need `host`, which talks to Rust.

### How the Game Changes

**Simple loop**, what a new project starts with. `visual.ts` calls it each frame. New input goes into the `Input` type, not into more parameters:

```typescript
state = tick(state, ctx.dt); // what the player pressed goes into a third argument, `Input`
renderWorld(state, ctx.viewport.width, ctx.viewport.height);
```

**Actions and `step`**, for turns, items, cards, undo, replays, or agents that play. A key and an agent send the same action, and `defineGame()` in `game.ts` lists actions, systems and reactions. `rules.ts` has the functions. A rule returns a new state, draws random numbers from `ctx.rng` and emits events. It never draws or plays a sound. Read [docs/simulation.md](docs/simulation.md) before you add an action, an effect or an invariant. `arcane new <name> --structured` makes a small game of this kind.

## Building a Game

1. **Read** [docs/drawing.md](docs/drawing.md) and the [guides for your kind of game](docs/game-patterns.md#recommended-reading-by-genre).
2. **Write a small change** and a test for it.
3. **Check it:** `arcane test` checks types and runs the tests. `/check` does the same. With a type error the window goes on with the old code, so do this after every edit.
4. **Look at it:** `arcane dev`, or `/start`, which never opens a second window. Saved files load by themselves. [Pictures after certain keys](docs/drawing.md#look-at-it) need no screen.
5. **Commit,** and go on.

Assets: `/sprite player spaceship` and `/sound explosion laser` find free packs and write the code. See [docs/assets.md](docs/assets.md).

**Easy to miss:**

- **(0, 0) is the top left.** X goes right, Y goes down. `drawSprite({x, y})` places the top-left corner. See [docs/coordinates.md](docs/coordinates.md).
- **Movement needs `dt`:** `player.x += speed * dt`.
- **`{ ...s, field: null }` narrows** `field` to `null`. Write the type: `let st: GameState = { ...s, field: null };`. The same for `let phase: GamePhase = state.phase;` inside an `if` on the phase.

## Commands

```
arcane test [path]                # Types once, then all *.test.ts files, or those in the path. --name "jumps" for one test
arcane check                      # Types, and whether images and sounds exist
arcane dev                        # Window with src/visual.ts. Loads saved files
arcane dev --set seed=7           # Start with another seed or level: what src/visual.ts asks for with startOptions()
arcane describe src/visual.ts     # The state as text, without a window
arcane call src/visual.ts <tool>  # Play and look without a window. --help lists the tools
arcane understand                 # Outline a game made with defineGame: rules, events, invariants, fields
node --import ./runtime/node.mjs tools/measure.ts   # A script of yours that imports the game, see docs/testing.md
```

`arcane` is a native program. **Never** use `npx arcane`, `node arcane` or `npm run arcane`.

**After an edit, a game with `registerAgent({ game, world, commit })` goes on** at the same tick, and any other game starts over. `hot_reload` answers `reloaded`, `unchanged` or `refused` with the reason. If the state got a new field, raise the version in `src/saves.ts` and add a migration, or send `{"state":"reset"}`. "Game window is not running" means `/start`. An empty state usually means a type error: `/check`.
