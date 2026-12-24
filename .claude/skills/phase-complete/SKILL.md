---
name: phase-complete
description: Close a milestone of the roadmap (M1 to M6). Checks its exit criteria against evidence, runs all checks, refreshes generated files and guides, and prepares the update of issue #4.
argument-hint: "[milestone, such as M4]"
allowed-tools: Bash, Read, Edit, Grep, Glob
disable-model-invocation: true
---

Check whether milestone $ARGUMENTS is complete, and prepare its handoff.

Where things belong:

| What | Where |
|---|---|
| Status, order of tasks, current focus, evidence of the milestone | [Issue #4](https://github.com/jsvd/arcane/issues/4) |
| Results, commands and limits of one task | The issue of that task |
| Goals and exit criteria | `ROADMAP.md`. It changes only when the goals do |
| History of phases 0 to 28 | `docs/roadmap.md`. Never edit it |

## Step 1: Compare the exit criteria with evidence

Read the milestone in `ROADMAP.md` and in #4 (`gh api repos/jsvd/arcane/issues/4 --jq .body`), then each of its issues and their comments (`gh api repos/jsvd/arcane/issues/<n>/comments --jq '.[].body'`). For every exit criterion, find a result that names its revision: a test, a CI run, a pull request. A ticked box is not evidence.

If a criterion has none, the milestone is not complete. Say which one, and go on only to report the state.

## Step 2: Run the checks

```bash
node scripts/verify.mjs
node scripts/verify.mjs gpu windows   # with a GPU or Mesa's software Vulkan
```

Each exits with 1 if a check failed. Do not pipe them. Keep the revision they print, the counts, and what was skipped. A skipped check is not a pass.

## Step 3: Find what changed

Compare with the revision where the milestone began. #4 or the previous milestone's evidence names it.

```bash
git diff --name-status <revision>..HEAD -- runtime core/src cli/src demos templates scripts
```

- New modules, demos and commands: are they in the code map of `CLAUDE.md`, and in the README if players or game authors care?
- Changed behavior: is it in the *Unreleased* section of `CHANGELOG.md`?
- `verify.mjs` has written the declarations again. If `git diff --stat templates/default/types/` shows changes, they need a commit. There is one file per module
- Follow `docs/documentation-refresh.md` for the guides

Do not write test totals, dates or "current status" into `README.md`, `AGENTS.md` or `CLAUDE.md`. They are wrong after the next change.

## Step 4: Hand off

Do not commit, and do not change GitHub unless the user asked for it. Give:

- Each exit criterion with its evidence, or what is missing
- The revision, the checks by name and count, and the skipped ones with what is unverified without them
- Files that you changed
- The proposed edit of #4: boxes to tick, evidence links, and the next focus. Read #4 again right before anyone applies it, because others edit it
- Proposed changes to order or scope go to [#55](https://github.com/jsvd/arcane/issues/55)
