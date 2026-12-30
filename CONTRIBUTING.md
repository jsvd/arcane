# Contributing to Arcane

Arcane is built by humans and AI agents working together. This guide covers both.

## Before You Start

Read these first:
- [README.md](README.md) — what Arcane is
- [docs/engineering-philosophy.md](docs/engineering-philosophy.md) — how we build (The Three Laws, Definition of Done)
- [AGENTS.md](AGENTS.md) — the workflow: choosing, checking and handing off a task. It counts if this page says something else
- [docs/code-map.md](docs/code-map.md) — which file does what

## A Contribution, Step by Step

[AGENTS.md](AGENTS.md) has the steps, for humans too. This adds what is special about writing one.

**Describe the work.** Reuse the issue if there is one. A bug needs the actual and the expected behavior, with steps to reproduce. A feature needs what the user will see, not how it is built. New scope is [discussed first](https://github.com/jsvd/arcane/issues/55).

**Write acceptance criteria before code.** This is not optional. It is how we check that work does what we want:

```markdown
## Acceptance Criteria
- [ ] A combat round with 3 participants resolves in correct initiative order
- [ ] Tied initiative is broken by DEX modifier
- [ ] Tests cover: normal order, tied initiative, single combatant, empty round
```

**Work in small steps.** Branch from `main`. Each commit is one logical change with its tests, and leaves the project working.

**When something is unclear**, write down how you read it and say so in the pull request. If two design documents disagree, open an issue instead of guessing. Do not work around a gap without a word. Names are in the [glossary](docs/glossary.md), and rules for APIs in [API design](docs/api-design.md).

**Several people or agents at once?** See [Development workflow](docs/development-workflow.md).

**Humans add the most where agents cannot judge:** art direction, playtests and how a game feels, whether the parts of the architecture fit together, and what only shows up in real play.

## Building and Testing

### Prerequisites
- **Node.js 24+** (native TypeScript stripping via `--experimental-strip-types`)
- **Rust stable** (latest, with `cargo`)

### Running Tests

```bash
node scripts/verify.mjs              # everything that needs no GPU
node scripts/verify.mjs types node   # only some
node scripts/verify.mjs --gpu        # also the last two rows below
```

It runs every check, prints one line for each and exits with 1 if one failed. Do not pipe it: a pipe has the exit code of its last command, so `./scripts/run-tests.sh | tail` succeeds when tests fail. `ARCANE_BIN` names a binary to use instead of building one.

| Name | Command | Checks |
| --- | --- | --- |
| `types` | `npx -y -p typescript@5.9.3 tsc -p tsconfig.json`, and `-p demos/museum-cat/tools` | Strict types. Node and embedded V8 run TypeScript without checking it |
| `versions` | `node scripts/check-version.mjs` | The version is the same in both crates, `Cargo.lock`, the runtime and its declarations |
| `guides` | `node scripts/check-guides.mjs` | Guides link to, name and import only what exists. Their commands and examples fit the engine, and the [code map](docs/code-map.md) fits the files |
| `node` | `./scripts/run-tests.sh` | TypeScript tests in Node |
| `declarations` | `./scripts/generate-declarations.sh` | The API files that games get are up to date |
| `promises`, `faults` | See below | The tests check what they claim |
| `policies` | `node scripts/compare-policies.mjs --seeds 12 --workers 2 --check` | Scripted players give the same results in any split of the work |
| `headless` | `cargo check -p arcane-core --no-default-features` | The core builds without the renderer. Without `-p` the CLI turns it back on |
| `build` | `cargo check --workspace` | The normal build, with renderer and audio |
| `rust` | `node scripts/licenses.mjs --check`, `cargo test --workspace` | Rust tests that need no GPU, and the licenses that come with a built game. After a change of `Cargo.lock`, write them with `node scripts/licenses.mjs` |
| `v8` | `cargo run -- test` | TypeScript tests in embedded V8 |
| `parity` | `node scripts/check-parity.mjs` | Games are the same in Node and V8 |
| `browser` | `node scripts/check-browser.mjs` and `check-two-storey.mjs --browser` | [Browser builds](docs/browser.md) play in a real Chromium, whole games are the same as in Node, and a new project builds. Without a Chromium it is skipped |
| `projects` | `./scripts/smoke-test.sh` | New projects pass their types and tests |
| `gpu` | `./scripts/run-gpu-tests.sh` | Pixels of the renderer. Needs a GPU or a software Vulkan driver |
| `windows` | `node scripts/smoke-demos.mjs`, `node scripts/check-agent-window.mjs`, `check-camera-window.mjs`, `check-stacked-floors.mjs`, `check-character.mjs`, `check-colors.mjs`, `check-reload.mjs`, `check-branches.mjs`, `check-session.mjs`, `check-two-storey.mjs --window`, `check-desktop.mjs`, `check-browser.mjs --native` and `--demos` | Demos, pictures, input, camera, stacked floors, a lit character, one color from every call, reloads and compared rules in real windows, a game [built as a program](docs/desktop.md), a browser's pictures against the native ones, and every demo in a browser. On Linux also needs `xvfb-run` |

Nothing may fail before you submit a pull request. Report what was skipped. A skipped check is not a pass. `arcane check`, `arcane test` and `arcane dev` skip the type check with a warning when `tsc` is not installed, and still exit with 0.

`node scripts/check-parity.mjs` plays the same seeded games in Node and in embedded V8 and compares every tick. Run it after changing `runtime/sim`, the snapshot codec or a game it covers. It needs `cargo build`, or a binary in `ARCANE_BIN`.

`node runtime/assets/build.mjs demos` builds the sheets of the demos from their [sources](templates/default/docs/assets.md#building-a-sheet-from-sources). Run it after changing a file in `demos/knight/assets`, and commit `built/` and `generated/`.

`node scripts/check-guides.mjs` prints file, line, reason and a suggestion for each problem in a guide. It reads commands and never runs them. [Documentation refresh](docs/documentation-refresh.md#1-run-the-check) says what it covers, how to excuse a line that is right on purpose, and what a person still has to read.

`node scripts/update-manifest.mjs` writes the encounter's [manifest](docs/simulation.md#manifest) again. Run it when `encounter-manifest.test.ts` says that the copy is out of date, and review the diff.

`node scripts/check-promises.mjs` runs the required checks and compares what the engine promises with a reviewed copy. After a deliberate change to an invariant, an action, a limit or a fault, write the copy with `--write` and explain each `REVIEW` item in the pull request. See [Reviewing promises](docs/reviewing-promises.md).

`node scripts/check-faults.mjs` breaks a temporary copy of the engine and checks that the tests notice for the right reason. When it says a fault's text no longer matches, update the fault in that script. [Engine guarantees](docs/audits/engine-guarantees.md) lists what is tested, what each command costs and what is not proven.

#### On macOS and Windows

`node scripts/verify.mjs` works there too. `gpu` and `windows` use the graphics of the computer and open their windows on its screen. `windows` takes the scale of the screen from its pictures, so it also passes on a Retina display. On Linux, `WINIT_X11_SCALE_FACTOR=2` in front of one of its commands opens a window like one there, and `windows` runs six of them that way too. **On Windows run it in Git Bash**, which comes with [Git](https://git-scm.com). The checks are shell commands, and in PowerShell `bash` may be the one of WSL. Making and playing a game needs no Git Bash.

[platforms.yml](.github/workflows/platforms.yml) runs the checks on both systems on GitHub's computers, when a pull request changes Rust code and on request. If you change paths, processes or shaders in another way, start it on your branch with `gh workflow run platforms.yml --ref <branch>`.

Not made for Windows: the coverage scripts, `bump-version.sh`, `prepublish.sh` and `bench-host.mjs`. No change to the engine needs them. Make a release on Linux or macOS.

#### In CI

CI runs the renderer tests and the demo smoke run on Mesa's software Vulkan. To do the same on Ubuntu without a GPU, install `mesa-vulkan-drivers` and `libvulkan1`, and `xvfb` for the demos. Software rendering checks shaders and pixels. Its frame times say nothing about real hardware.

### Building

```bash
# Check compilation
cargo check --workspace

# Check headless compilation (no GPU deps)
cargo check -p arcane-core --no-default-features

# Full build (debug)
cargo build --workspace

# The CLI binary is at target/debug/arcane
```

### Running Visual Demos

Visual demos require a GPU or a software Vulkan driver. They use the `arcane dev` command which opens a window.

```bash
# Sokoban with solid-color sprites
cargo run -- dev demos/sokoban/sokoban-visual.ts

# Controls: Arrow keys or WASD to move, Z to undo, R to reset
# Hot-reload: edit the .ts file and save — the game reloads automatically
```

### Test Harness

All test files import from `runtime/testing/harness.ts` — a universal harness that works in both Node and V8. **Do not import from `node:test` or `node:assert` directly.** The harness provides `describe`, `it`, and `assert` (with `equal`, `deepEqual`, `notEqual`, `notDeepEqual`, `ok`, `match`, `throws`).

## Code Style

### TypeScript
- Strict mode, always
- Prefer `const` over `let`, never `var`
- Prefer pure functions over methods
- Types over interfaces for data shapes
- No `any` — if you can't type it, redesign it

### Rust
- Follow standard `rustfmt` formatting
- Use `clippy` at the default warning level
- Prefer explicit error types over `anyhow` in public APIs
- Document unsafe blocks with a safety comment

### Both
- Names describe purpose, not implementation
- Functions do one thing
- No abbreviations in public APIs (`getCharacter`, not `getChar`)
- No commented-out code — Git remembers

### Documents
- Plain and short. An example says more than an explanation, and a rule needs its reason
- TypeScript examples are valid, use the real API and come from real games: an RPG, a roguelike, a platformer
- ASCII diagrams, not images
- Link with relative paths, and link a term to the place that defines it
- One fact lives in one place. If a design changes, change every document that describes it
- A decision in [technical-decisions.md](docs/technical-decisions.md) has Context, Options, Decision and Rationale. Never rewrite an old one. Mark it as superseded

## Commit Messages

```
<what-changed>: <why>

Acceptance criteria: <link or inline>

Co-Authored-By: <if applicable>
```

Examples:
- `Add initiative tiebreaking by DEX modifier`
- `Fix a refused action still spending a random draw`
- `Remove unused spatial index from combat system`

The first line is imperative mood, present tense, under 72 characters.

## Maintaining API Declarations

After changing any public API in `runtime/`, run `scripts/generate-declarations.sh` and commit the updated `templates/default/types/*.d.ts` files. CI will fail if the declarations are stale.

## What We Don't Accept

- Changes without tests
- Changes that break existing tests without explanation
- Speculative features not on the roadmap
- "Improvements" to code that isn't being changed for another reason
- PRs that change everything at once instead of incrementally
