# Arcane

[![CI](https://github.com/jsvd/arcane/actions/workflows/ci.yml/badge.svg)](https://github.com/jsvd/arcane/actions/workflows/ci.yml)
[![crates.io](https://img.shields.io/crates/v/arcane-engine.svg)](https://crates.io/crates/arcane-engine)
[![docs.rs](https://docs.rs/arcane-core/badge.svg)](https://docs.rs/arcane-core)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

**A code-first, test-native, agent-native 2D game engine.**

Arcane combines a Rust runtime with TypeScript game logic. Its goal is to keep an existing game easy for people and coding agents to change across many development sessions.

**[Play the demos in your browser](https://jsvd.github.io/arcane/)**, also on a phone. The first one, [The Museum Cat](demos/museum-cat/README.md), was made by agents: rules, pictures, sounds and music.

**Developing the engine?** Read [AGENTS.md](AGENTS.md) and check [the current task](https://github.com/jsvd/arcane/issues/4). The [roadmap](ROADMAP.md) explains the milestones.

## Why Arcane

Changing the distance at which an enemy attacks should be easy to evaluate. Start from the same encounter, inspect what happened to the player, and compare the outcome after the edit. The [reference encounter](https://github.com/jsvd/arcane/issues/43) defines how we will measure that workflow.

## What works today

- Define scenes and rules in TypeScript. Run pure gameplay tests without a window or GPU.
- Register game state and actions for inspection through the CLI and MCP. Games that run on [`step`](docs/simulation.md) give agents their own actions. Other demos show what they measure, and agents press their keys.
- Record inputs, check properties and sample frame data. Combine these measurements with visual checks for rendering changes.
- Build a game as a web page from the same TypeScript, with buttons for phones. It needs WebGPU. Checks run in Chromium, and people have played on one iPhone and one Mac. See [Playing in a Browser](docs/browser.md).
- Build a game as a program for people without Arcane, with `arcane build`. An app on macOS, and a folder with a program on Windows and Linux. It is new, and not signed. See [A game as a program](docs/desktop.md)
- Build levels with stacked floors, stairs and bridges. The [gatehouse](demos/two-storey-encounter/README.md) is a small encounter on two floors that uses them.

[Engine guarantees](docs/audits/engine-guarantees.md) lists what is tested and what is not. Graphics cards and sound have only been tried by one person, on one Mac and one iPhone. That games stay easy to change is the goal, and no result: in [the first measurement](scripts/trials/maintenance/README.md#the-pilot), with a small game, plain TypeScript needed fewer tokens and made no mistakes either. Two versions of a game can be [compared on the same seeds](docs/simulation.md#comparing-versions-of-a-game). It also works [in a running game](docs/agent-tooling.md#comparing-rules-in-a-running-game).

## What It Looks Like

```typescript
import { createGame, hud } from "@arcane/runtime/game";
import { drawSprite } from "@arcane/runtime/rendering";
import { rgb } from "@arcane/runtime/ui";
import { isActionDown, createInputMap, WASD_ARROWS } from "@arcane/runtime/input";

const game = createGame();
const input = createInputMap(WASD_ARROWS);
let player = { x: 100, y: 100, score: 0 };

game.onFrame((ctx) => {
  // Input — action map handles keyboard + gamepad
  if (isActionDown("left", input)) player.x -= 200 * ctx.dt;
  if (isActionDown("right", input)) player.x += 200 * ctx.dt;

  // Render — sprites, shapes, text
  drawSprite({ color: rgb(60, 180, 255), x: player.x, y: player.y, w: 32, h: 32 });
  hud.text(`Score: ${player.score}`, 10, 10);
});
```

```typescript
// game.ts — pure logic, no rendering, 100% testable
export function takeDamage(state: GameState, amount: number): GameState {
  return { ...state, hp: Math.max(0, state.hp - amount) };
}

// game.test.ts — runs headless without a GPU
import { describe, it, assert } from "@arcane/runtime/testing";
describe("combat", () => {
  it("damage reduces hp", () => {
    const result = takeDamage({ hp: 10 }, 3);
    assert.equal(result.hp, 7);
  });
});
```

## Target Games

2D games: RPGs, roguelikes, tactics, adventure, platformers.

## Target Audience

- Solo devs building with AI agents
- Game jam participants
- Indie teams making 2D/2.5D games
- Developers who code but aren't visual artists
- Educational / hobbyist game dev

## Quick Start

```bash
cargo install arcane-engine --locked
arcane new my-game
cd my-game
arcane dev
```

What the [changelog](CHANGELOG.md) lists under *Unreleased* needs a build [from source](#development).

| System | Tried |
| --- | --- |
| Linux x64 | Every change, on GitHub's computers |
| macOS 26 on Apple silicon, Windows Server 2025 x64 | The tests, new projects, all demos in a window, reloads and browser builds, [once on GitHub's computers](docs/audits/engine-guarantees.md#runtime-matrix). On macOS 15 with an M1 Max, one person has built it and played. Nobody has told us about Windows. An Intel Mac, Windows on ARM and Windows 11 were not tried |

If something fails on your computer, please [open an issue](https://github.com/jsvd/arcane/issues).

Is your game from an older version? [Upgrading a game](docs/upgrading.md) says what breaks and what to write instead, and `arcane upgrade` brings the files of the engine up to date.

Save a change to reload the game. A game on `step` goes on at the same tick, and other games start over. If the new code fails, the old code goes on. See [Hot Reload](docs/testing-hot-reload.md).

## Features

**Rendering**: Sprites, shapes, tilemaps, parallax, MSDF text, post-processing (bloom, CRT), custom WGSL shaders, 2D global illumination, masks, normal maps and glow. Optional [light for stacked floors](docs/spatial.md#light) with shadows, too slow for the full screen of a phone in the worst case

**Animation**: Sprite sheets, large drawn figures with hundreds of frames, state machines, transitions, blending, frame events, meshes and characters with bones

**Physics**: Rigid bodies, joints, rays and sleep, as part of the state of a game: with saves, replays, tests and browser builds

**Audio**: Spatial audio, crossfade, bus mixing, pooling, pitch variation

**Pictures and sounds from code**: Scripts sculpt figures from solids and make sounds from formulas, one file says how the game looks, and one page shows every asset. See [Assets](templates/default/docs/assets.md)

**UI**: Buttons, sliders, checkboxes, text input, focus management, nine-slice panels

**Input**: Keyboard, mouse, gamepad, multi-touch, action mapping with buffering, buttons on touch screens in browser builds

**Grids**: Cartesian, isometric, hexagonal coordinate systems with pathfinding. [Stacked floors](docs/spatial.md) for bridges and stairs, with paths for walkers and fliers

**Procgen**: Wave Function Collapse with constraints (reachability, count, border)

**Scenes**: Scene stack, transitions (fade, wipe, iris), lifecycle hooks, save/load

**Testing**: Headless execution, recordings and replay, invariants in random play, shrinking

**Agent Protocol**: MCP server, HTTP inspector, `describe`/`inspect`/`call` CLI. Legal actions with reasons, stale actions refused, frames with matching input, measurements and pictures

## CLI Commands

```bash
arcane new <name>        # Create project from template (--structured for a rule-based example)
arcane dev [entry.ts]    # Run with hot-reload + MCP server
arcane test              # Run all *.test.ts files
arcane check             # Types, and whether images and sounds exist
arcane web               # In a project: build it for browsers into dist/web
arcane build             # In a project: a program that plays the game, into dist/desktop
arcane call <entry.ts> list_actions observe   # Use the MCP tools without a window
arcane explain player.hp --writers     # Which rules write a field. Also: arcane understand, arcane impact
arcane studio                          # On trial: a page where you and an agent change a running game
```

## Demo Projects

[The Museum Cat](demos/museum-cat/README.md) is a finished game: five rooms, menus, saves, sounds and controls for a phone.

Also: Platformer, Roguelike, Breakout, Tower Defense, Card Battler, Sokoban, Asteroids, Physics Playground, Isometric Dungeon, Hex Strategy, and more.

```bash
arcane dev demos/museum-cat/src/visual.ts
arcane dev demos/platformer/platformer-visual.ts
arcane dev demos/roguelike/roguelike-visual.ts
```

## For AI Agents

Use `tools/list` to discover the running [MCP server](docs/agent-tooling.md#available-tools). Registered tools include `list_actions`, `execute_action`, `observe`, `play_frames`, `describe_state`, `capture_frame` and `run_tests`.

Scaffolded projects include:
- `AGENTS.md` — Full development guide with working code patterns
- Skills and settings for the MCP server

The engine, its guides and its declarations are in the `arcane` program and not in the project. `arcane docs` and `arcane api` print them, always those of the version that runs.

## Status

See the [changelog](CHANGELOG.md) for released changes and [issue #4](https://github.com/jsvd/arcane/issues/4) for the current focus.

## Development

```bash
# Prerequisites: Rust stable, Node.js 24+
# Linux also: libasound2-dev and libudev-dev. Windows also: the C++ build tools of Visual Studio, and Git Bash for scripts

cargo build --release           # Build
./scripts/run-tests.sh          # TS tests in Node
cargo run -- test               # TS tests in V8
cargo test --workspace          # Rust tests
cargo check -p arcane-core --no-default-features  # Verify headless
```

## Documentation

- [Architecture](https://github.com/jsvd/arcane/blob/main/docs/architecture.md) — Two-layer design, Rust core, TypeScript runtime
- [API Design](https://github.com/jsvd/arcane/blob/main/docs/api-design.md) — Naming conventions, error handling
- [Glossary](https://github.com/jsvd/arcane/blob/main/docs/glossary.md) — Canonical definitions for all terms
- [What a check shows](docs/verification.md) — Which evidence supports which claim
- [Roadmap](ROADMAP.md) — Milestone goals and exit criteria
- [Contributing](https://github.com/jsvd/arcane/blob/main/CONTRIBUTING.md) — How to contribute (humans and agents)

## License

Apache 2.0 — build whatever you want, commercially or otherwise. See [LICENSE](LICENSE).
