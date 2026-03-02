---
name: ci-check
description: Check GitHub CI status, diagnose failures, and suggest fixes. Monitors latest runs and provides detailed error analysis.
allowed-tools: Bash
---

Automate GitHub Actions CI status checking, error diagnosis, and remediation suggestions.

## Overview

This skill monitors your GitHub CI pipeline, identifies failures, and provides actionable diagnostics to help quickly resolve issues. It examines failed job logs, suggests root causes, and recommends fixes.

## Steps

### 1. Fetch latest CI run status

```bash
gh run list --limit 1
```

Parse the output to determine:
- **Run ID** — the numeric identifier of the most recent run
- **Status** — `completed success` or `completed failure`
- **Branch** — usually `main`
- **Trigger** — `push` or `pull_request`

Report:
```
Latest CI Run: [commit message]
Status: ✅ PASSING / ❌ FAILING
Run ID: XXXXXXXXX
Branch: main
```

### 2. If status is PASSING, report and exit

```
## CI Status: ✅ PASSING

All GitHub Actions jobs completed successfully.
- ✅ TypeScript tests (V8)
- ✅ TypeScript tests (Node)
- ✅ Rust tests
- ✅ Full build (renderer + audio)
- ✅ Headless build (no GPU)
- ✅ API declarations up-to-date

No action needed. CI is healthy.
```

### 3. If status is FAILING, show detailed job status

```bash
gh run view [RUN_ID]
```

Parse the job results and create a summary:

```
## CI Status: ❌ FAILING

Failed Jobs:
- ❌ Job Name 1 (ID: XXXXXXXXX)
- ❌ Job Name 2 (ID: XXXXXXXXX)

Passed Jobs:
- ✅ Job Name 3
- ✅ Job Name 4
```

### 4. Fetch logs for each failed job

For each failed job:

```bash
gh run view [RUN_ID] --log-failed
```

Extract the relevant error message from the log output. Look for:
- **TS2308 errors** — Type checking errors (e.g., "already exported a member named X")
- **assertion failed** — Test assertion failures (e.g., tool count mismatch)
- **error\[** — Rust compiler errors
- **not found** — Missing dependencies or files
- **FAILED** — Generic test failures

Report each failure with context:

```
### ❌ Job: TypeScript tests (V8)
Error: TS2308 - "Direction" already exported
Location: runtime/index.ts:59
Cause: Both procgen and input modules export Direction
Suggested Fix: Use explicit re-exports to avoid naming conflicts
```

### 5. Analyze patterns and suggest fixes

Based on error types, suggest specific remedies:

**Type checking errors (TS####):**
- Check for circular imports or duplicate exports
- Verify type aliases and re-exports
- Run `scripts/generate-declarations.sh` if declarations may be stale

**Test assertion failures (assertion `left == right`):**
- Identify what value changed (left = actual, right = expected)
- Check if API was extended (e.g., new tool added to MCP_TOOLS)
- Suggest updating test expectations

**Rust compiler errors:**
- Identify the error code (E0308, E0384, etc.)
- Suggest the likely fix (type mismatch, mutability, lifetime)

**API declaration mismatches:**
- Regenerate declarations: `scripts/generate-declarations.sh`
- Commit the updated `templates/default/types/` directory

### 6. Provide action plan

Summarize in a concise action plan:

```
## Recommended Actions

1. [Action 1 — short description]
   - Command: `...`
   - Expected outcome: ...

2. [Action 2 — short description]
   - Command: `...`
   - Expected outcome: ...

Then re-run CI to verify: `git push origin main`
```

## Common Patterns

### Pattern 1: Naming conflict in exports

**Error:** `TS2308: "X" has already been exported`

**Root cause:** Two modules export the same name (e.g., procgen `Direction` + input `Direction`)

**Fix options:**
1. Rename one of the exports (e.g., `SpriteDirection`)
2. Use explicit re-exports in runtime/index.ts to avoid `export *` conflicts
3. Create a type alias for backwards compatibility

### Pattern 2: Test expectation mismatch

**Error:** `assertion 'left == right' failed: left: 12, right: 13`

**Root cause:** API was extended (new tool, function, export) but test wasn't updated

**Fix:** Update test to reflect new count and commit changes

### Pattern 3: Stale API declarations

**Error:** `Check for stale declarations` fails after adding new exports

**Root cause:** runtime/*/index.ts exports changed, but declaration files weren't regenerated

**Fix:** Run `scripts/generate-declarations.sh` and commit `templates/default/types/`

### Pattern 4: Rust test compilation failure

**Error:** `cargo test --workspace` fails with compiler error

**Root cause:** Type change, missing import, or API refactor not applied everywhere

**Fix:** Read full error message, fix the issue, commit, and re-run

## Output Format

When successful:

```
## GitHub CI Status: ✅ PASSING

All jobs completed successfully.
No action needed.
```

When failed:

```
## GitHub CI Status: ❌ FAILING

[Job summaries with error details]

## Recommended Actions

1. [Action with command]
2. [Action with command]
3. [Action with command]

After making changes, run: git push origin main
```

## Notes

- **Run IDs** are 10-digit numeric identifiers
- **Job logs can be large** — focus on the first error in each failed job
- **Multiple failures** may share a root cause (e.g., one type error breaks multiple tests)
- **Test counts** should be updated in CLAUDE.md, README.md, and MEMORY.md status lines
