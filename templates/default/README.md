# {{PROJECT_NAME}}

A 2D game built with [Arcane](https://github.com/jsvd/arcane) — an agent-native game engine.

## Getting Started

```bash
# Start the game (Agents: /start)
arcane dev

# Run tests
arcane test
```

**Working on it, with an agent or without?** [AGENTS.md](AGENTS.md) says how.

## Project Structure

```
{{PROJECT_NAME}}/
├── AGENTS.md             # How to change the game, for agents and people
├── HANDOFF.md            # What the next one has to know
├── docs/                 # Topic guides (coordinates, animation, physics, rendering)
├── types/
│   ├── rendering.d.ts    # Sprites, camera, tilemap, lighting, audio, animation, text
│   ├── game.d.ts         # createGame, entities, HUD, collision events
│   ├── physics.d.ts      # Rigid bodies, joints, rays, boxes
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

## Development

- `arcane dev` — Opens a window with your game. Hot-reloads on save.
- `npm run web` — Writes the game as a page for browsers into `dist/web`. Needs Node 24. See [Playing in a browser](https://github.com/jsvd/arcane/blob/main/docs/browser.md).
- `arcane build` — Makes a program that plays the game, for people without Arcane, into `dist/desktop`. See [A game as a program](https://github.com/jsvd/arcane/blob/main/docs/desktop.md)
- `arcane docs` and `arcane api` — Print the guides, functions and types of the engine.
- `arcane test` — Discovers and runs `*.test.ts` files headlessly.

## Game Assets

Use the `/sprite` and `/sound` agentic skills to find and setup game assets:

- `/sprite knight sword attack` — finds sprite packs, downloads, generates atlas code
- `/sound explosion impact` — finds sound packs, downloads, generates audio code

Assets come from [Asset Palace](https://github.com/jsvd/asset_palace) (CC0, no attribution required).
