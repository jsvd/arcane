---
name: verify
description: Run the checks of CI on this computer - tests, types, headless build, declarations, promises, faults and new projects. The "did I break anything?" button. Use after any code change.
allowed-tools: Bash, Read
---

Run what CI runs, and report it. Needs Node 24 and the repository root.

### 1. Run

```bash
node scripts/verify.mjs
```

- It runs every check, also after a failure, and exits with 1 if one failed. Do not pipe it: a pipe hides the exit code. Full logs are in `target/verify/`
- The first run builds the engine. Run it in the background if a command may not take that long
- For a small change, name the checks that matter, such as `node scripts/verify.mjs types node`. `--list` shows all of them with their commands

If the change touches the renderer, windows, input or reloads, and this computer has a GPU or Mesa's software Vulkan:

```bash
node scripts/verify.mjs gpu windows
```

### 2. Look at what it changed

`declarations` writes `templates/default/types/` again. If they were out of date it fails once and leaves the new files. Read the diff, then commit it with the change:

```bash
git diff templates/default/types/
```

If `promises` fails after a deliberate change, follow `docs/reviewing-promises.md`.

### 3. Report

- The revision that it prints, and whether there were uncommitted changes
- Its summary: passed, failed, skipped and not run, by name
- The output of each failure
- For each skipped check, the reason and what is therefore unverified. `gpu` and `windows` need a graphics driver. How a demo looks, how it sounds and how fast it is on real hardware need a person

A skipped check is not a pass. Do not write "all checks pass" if one was skipped.

CI also compares the promises with those of `main` and shows changes on the pull request. This does not.
