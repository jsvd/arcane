# Arcane

@AGENTS.md

The line above loads [AGENTS.md](AGENTS.md), the one guide for work on the engine, into Claude Code. In any other tool, open it. It says how to choose a task, what to check and where evidence goes. The [code map](docs/code-map.md) says which file does what.

This page has no rules of its own, so that there is only one place to change. Add rules to AGENTS.md, and files to the code map.

- **Building a game?** Use the [game guide](templates/default/AGENTS.md). Games have their own `CLAUDE.md`.
- **Helpers for Claude Code** are in `.claude/`: `/verify` runs the checks, and `rust-engine`, `ts-runtime` and `arcane-tester` know one part each. They are optional. See [Agent tooling](docs/agent-tooling.md#helpers-for-claude-code).
