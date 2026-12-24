# Working on the Arcane engine

This guide is for contributors to the engine. The [game template](templates/default/AGENTS.md) has separate instructions for people building games.

## Start a session

1. Follow the user's specific task when given. For “continue Arcane”, open [#4](https://github.com/jsvd/arcane/issues/4) and read **Current focus**. Read the selected issue, its latest comments, dependencies and linked work before editing. Check the branch and working tree for changes in progress.
2. Use the first open, unclaimed task with satisfied prerequisites in the active milestone if the focus has already landed, is blocked or is owned by someone else. Follow the order in [#4](https://github.com/jsvd/arcane/issues/4). A P0 label or low issue number alone does not determine readiness. Skip tracking epics when choosing an implementation task.
3. If GitHub is unavailable, use [ROADMAP.md](ROADMAP.md) and local history to identify a safe next step. For an untouched baseline, start with the roguelike encounter in [#43](https://github.com/jsvd/arcane/issues/43). Record any status you could not verify. Keep issue changes pending until you can check current state.
4. Read [CONTRIBUTING.md](CONTRIBUTING.md), the [engineering principles](docs/engineering-philosophy.md) and the relevant design notes. [CLAUDE.md](CLAUDE.md) has a code map. The original phase backlog is historical.

## Work on one observable outcome

- For the initial fixture, start in [roguelike.ts](demos/roguelike/roguelike.ts) and its [tests](demos/roguelike/roguelike.test.ts). Preserve the pre-fix trace before working on [#11](https://github.com/jsvd/arcane/issues/11). Keep baseline measurements separate from engine fixes.
- Reproduce defects on a named revision. Record inputs and expected results independently of the implementation. For a simulation change, compare the affected player, agent, preview and replay paths. Flag unsupported state explicitly.
- Keep gameplay tests headless. Import the shared `runtime/testing/harness.ts` in TypeScript tests. For rendering changes, distinguish draw submissions from GPU output. Report skipped checks and their reasons. See [agent capabilities](docs/agent-tooling.md#agent-capabilities-and-limitations).
- Distinguish a passing example, bounded exploration, and a checked proof with assumptions. A timeout or pruned search leaves the result incomplete. See [what a check shows](docs/verification.md).

## Verify and hand off

Run the smallest reproducer first. For example, from the repository root with Node 24:

```sh
node --test demos/roguelike/roguelike.test.ts
```

For engine changes, follow the [test matrix](CONTRIBUTING.md#running-tests). Run `./scripts/run-tests.sh`, `cargo run -- test` and `cargo test --workspace`. Check `cargo check -p arcane-core --no-default-features` when touching host or renderer boundaries. For public runtime API changes, run `scripts/generate-declarations.sh` and include the updated declarations. For documentation changes, verify links, issue references and consistency with [#4](https://github.com/jsvd/arcane/issues/4).

Report the issue, revision, commands and results, evidence, remaining risks and next ready action. Link the PR to its task. Leave unfinished work open. If authorized to update GitHub, add evidence to the task and advance the focus in [#4](https://github.com/jsvd/arcane/issues/4) after landing, checking for intervening edits. Otherwise include the proposed update in the handoff.

Propose changes to sequencing or scope in [#55](https://github.com/jsvd/arcane/issues/55) with evidence, costs and a condition for revisiting them. Distinguish proposals from accepted decisions. Use [#46](https://github.com/jsvd/arcane/issues/46) for the architecture decision.
