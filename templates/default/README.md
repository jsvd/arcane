# {{PROJECT_NAME}}

A 2D game built with [Arcane](https://github.com/jsvd/arcane) — an agent-native game engine.

## Getting Started

```bash
# Start the game (Agents: /start)
arcane dev

# Run tests
arcane test
```

**In agent environments** (Claude Code, Cursor, etc.), use `/start` instead of `arcane dev`. The skill detects existing instances and prevents duplicate starts.

## Project Structure

```
{{PROJECT_NAME}}/
├── AGENTS.md             # LLM development guide (start here if using AI)
├── docs/                 # Topic guides (coordinates, animation, physics, rendering)
├── types/
│   ├── rendering.d.ts    # Sprites, camera, tilemap, lighting, audio, animation, text
│   ├── game.d.ts         # createGame, entities, HUD, collision events
│   ├── physics.d.ts      # Rigid bodies, constraints, queries
│   ├── ui.d.ts           # Buttons, sliders, toggles, text input, layout
│   ├── input.d.ts        # Action mapping, gamepad, touch
│   └── ...               # One .d.ts per module
├── src/                  # The game. Each file begins with what it is for
│   ├── game.ts           # Pure game logic (state in, state out)
│   ├── game.test.ts      # Tests for game logic
│   ├── visual.ts         # Rendering and input handling, the entry of `arcane dev`
│   └── assets/           # Sprites and sounds — use /sprite and /sound
├── tools/                # Scripts that make assets or measure the game, run with Node
├── package.json
├── tsconfig.json
└── README.md
```

A project made with `arcane new --structured` splits the game further. `src/` then also has `content.ts` (items, enemies and other numbers), `rules.ts` (the state and every rule that changes it), `render.ts` (drawing and texts) and `evidence.ts` (played runs for `arcane explain`), and `game.ts` lists actions, events and invariants.

## Development

**Taking over this game?** Start with [docs/taking-over.md](docs/taking-over.md).

**In agent environments** (Claude Code, Cursor, etc.):
- `/start` — Ensure the game is running (detects existing instance, prevents duplicate starts)
- `/check` — Type-check and test after code changes
- `/sprite` and `/sound` — Find and setup game assets

**From terminal:**
- `arcane dev` — Opens a window with your game. Hot-reloads on save.
- `npm run web` — Writes the game as a page for browsers into `dist/web`. Needs Node 24. See [Playing in a browser](https://github.com/jsvd/arcane/blob/main/docs/browser.md).
- `arcane test` — Discovers and runs `*.test.ts` files headlessly.

### Agent Protocol

Query your game state using the agent protocol:

```bash
arcane describe src/visual.ts        # Text description
arcane inspect src/visual.ts "player" # Query specific state
arcane understand                    # Outline a game that uses defineGame
arcane dev --inspector 4321          # HTTP inspector
```

When using agent environments, the MCP tools are available through `/start` automatically.

## Game Assets

Use the `/sprite` and `/sound` agentic skills to find and setup game assets:

- `/sprite knight sword attack` — finds sprite packs, downloads, generates atlas code
- `/sound explosion impact` — finds sound packs, downloads, generates audio code

Assets come from [Asset Palace](https://github.com/jsvd/asset_palace) (CC0, no attribution required).

## For LLMs

Read `AGENTS.md` for architecture patterns, game loop examples, and API usage.
Per-module API declarations with JSDoc are in `types/*.d.ts`. Use `/api` to look up specific functions.
Topic guides in `docs/` cover coordinates, animation, physics, and rendering in depth.
