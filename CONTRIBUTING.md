# Contributing to Arcane

Arcane is built by humans and AI agents working together. This guide covers both.

## Before You Start

Read these first:
- [README.md](README.md) — what Arcane is
- [docs/engineering-philosophy.md](docs/engineering-philosophy.md) — how we build (The Three Laws, Definition of Done)
- [AGENTS.md](AGENTS.md) — selecting, verifying and handing off engine work
- [CLAUDE.md](CLAUDE.md) — code map and conventions

## The Contribution Workflow

### 1. Pick or Propose Work

- Check [issue #4](https://github.com/jsvd/arcane/issues/4) for current work and [ROADMAP.md](ROADMAP.md) for milestone goals.
- Reuse the matching issue. For new scope, discuss priorities in [#55](https://github.com/jsvd/arcane/issues/55) and open an issue before implementation.
- For bugs: describe the actual vs expected behavior, with steps to reproduce
- For features: describe the user-facing behavior, not the implementation

### 2. Write Acceptance Criteria

Before writing code, define what "done" looks like:

```markdown
## Acceptance Criteria
- [ ] A combat round with 3 participants resolves in correct initiative order
- [ ] Tied initiative is broken by DEX modifier
- [ ] Tests cover: normal order, tied initiative, single combatant, empty round
```

This is not optional. It's how we verify work achieves what we want.

### 3. Implement in Small Steps

- Branch from `main`
- Make small, focused commits (one logical change per commit)
- Each commit should leave the project in a working state
- Write tests alongside implementation, not after

### 4. Verify

- All existing tests pass
- New tests cover the new behavior
- Type-checking and linting pass
- Acceptance criteria are all satisfied
- The result is reported with its limits, skipped checks and a failing control. See [What a check shows](docs/verification.md#reporting)
- Design documents updated if architecture changed

### 5. Submit

- Open a PR with a clear description of *what* and *why*
- Link to the acceptance criteria
- Note any design decisions made during implementation

## For AI Agents

You are a first-class contributor. The codebase is designed for you.

**How to orient yourself:**
1. Read [AGENTS.md](AGENTS.md) and check the selected issue for active work
2. Read `docs/engineering-philosophy.md` — it governs your work
3. Read the relevant design doc for whatever you're building
4. Check `docs/glossary.md` if terminology is unclear

**How to work effectively:**
- Write acceptance criteria before code
- Use the headless test harness — don't depend on rendering to verify logic
- Prefer the query API over manual state traversal
- When unsure about naming, check the glossary
- When unsure about an API decision, check `docs/api-design.md`

**How to handle uncertainty:**
- If requirements are ambiguous, document your interpretation and flag it
- If a design doc contradicts itself, open an issue rather than guessing
- If you discover a gap in the design, document it — don't silently work around it

**Working as a teammate:**
- Check the shared task list for assigned or available work
- Follow the active milestone order in [#4](https://github.com/jsvd/arcane/issues/4) and check dependencies before taking a task
- Own your files — don't edit files another teammate is working on
- Message the lead when blocked or when a task surfaces new work
- Link verification evidence and record the next ready task after landing

## For Humans

Arcane is agent-native, but human-usable. You don't need to work like an agent.

**Quick start:**
1. Read the README
2. Look at examples in the design docs
3. Check the [current focus](https://github.com/jsvd/arcane/issues/4)
4. Ask questions in issues — the design docs explain *what* but sometimes not *why*

**Where humans add the most value:**
- Visual design and art direction
- Playtesting and "feel" feedback
- Architecture review (do the pieces actually fit together?)
- Edge cases that emerge from real gameplay, not synthetic tests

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
| `types` | `npx -y -p typescript@5.9.3 tsc -p tsconfig.json` | Strict types. Node and embedded V8 run TypeScript without checking it |
| `versions` | `node scripts/check-version.mjs` | The version is the same in both crates, `Cargo.lock`, the runtime and its declarations |
| `node` | `./scripts/run-tests.sh` | TypeScript tests in Node. No physics |
| `declarations` | `./scripts/generate-declarations.sh` | The API files that games get are up to date |
| `promises`, `faults` | See below | The tests check what they claim |
| `policies` | `node scripts/compare-policies.mjs --seeds 12 --workers 2 --check` | Scripted players give the same results in any split of the work |
| `headless` | `cargo check -p arcane-core --no-default-features` | The core builds without the renderer. Without `-p` the CLI turns it back on |
| `build` | `cargo check --workspace` | The normal build, with renderer and audio |
| `rust` | `cargo test --workspace` | Rust tests that need no GPU |
| `v8` | `cargo run -- test` | TypeScript tests in embedded V8, with physics |
| `parity` | `node scripts/check-parity.mjs` | Games are the same in Node and V8 |
| `projects` | `./scripts/smoke-test.sh` | New projects pass their types and tests |
| `gpu` | `./scripts/run-gpu-tests.sh` | Pixels of the renderer. Needs a GPU or a software Vulkan driver |
| `windows` | `./scripts/smoke-demos.sh`, `node scripts/check-agent-window.mjs`, `check-camera-window.mjs`, `check-stacked-floors.mjs`, `check-reload.mjs` and `check-branches.mjs` | Demos, pictures, input, camera, stacked floors, reloads and compared rules in real windows. Also needs `xvfb-run` |

Nothing may fail before you submit a pull request. Report what was skipped. A skipped check is not a pass. `arcane check`, `arcane test` and `arcane dev` skip the type check with a warning when `tsc` is not installed, and still exit with 0.

`node scripts/check-parity.mjs` plays the same seeded games in Node and in embedded V8 and compares every tick. Run it after changing `runtime/sim`, the snapshot codec or a game it covers. It needs `cargo build`, or a binary in `ARCANE_BIN`.

`node runtime/assets/build.mjs demos` builds the sheets of the demos from their [sources](templates/default/docs/assets.md#building-a-sheet-from-sources). Run it after changing a file in `demos/knight/assets`, and commit `built/` and `generated/`.

`node scripts/update-manifest.mjs` writes the encounter's [manifest](docs/simulation.md#manifest) again. Run it when `encounter-manifest.test.ts` says that the copy is out of date, and review the diff.

`node scripts/check-promises.mjs` runs the required checks and compares what the engine promises with a reviewed copy. After a deliberate change to an invariant, an action, a limit or a fault, write the copy with `--write` and explain each `REVIEW` item in the pull request. See [Reviewing promises](docs/reviewing-promises.md).

`node scripts/check-faults.mjs` breaks a temporary copy of the engine and checks that the tests notice for the right reason. When it says a fault's text no longer matches, update the fault in that script. [Engine guarantees](docs/audits/engine-guarantees.md) lists what is tested, what each command costs and what is not proven.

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
