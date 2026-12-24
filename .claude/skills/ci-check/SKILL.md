---
name: ci-check
description: Check GitHub CI for a commit, find the first cause of each failure, and suggest fixes that were tried on this computer.
allowed-tools: Bash
---

Say what CI found for one commit, and why.

## 1. Find the right run

The newest run may belong to another branch. Ask for the commit:

```bash
gh run list --commit "$(git rev-parse HEAD)" --json databaseId,status,conclusion,event,headSha
```

An empty list means that this commit has no run. For a pull request, `gh run list --branch <branch> --event pull_request` also works. Compare `headSha` with the commit you mean.

## 2. List its jobs

```bash
gh run view <run> --json status,conclusion,headSha,jobs --jq '.status, .conclusion, .headSha, (.jobs[] | "\(.conclusion)\t\(.name)")'
```

Take the names from this output. Do not report a job that it does not list. Only `success` is a pass: `skipped`, `cancelled` and an empty conclusion mean that nothing was checked.

## 3. For a failure, find the first cause

```bash
gh run view <run> --log-failed > /tmp/ci.log
grep -nE "error TS|error\[E|^.*FAIL|✖|panicked|##\[error\]" /tmp/ci.log | head -40
```

Several jobs often fail for one reason. Then run the same thing here. `node scripts/verify.mjs --list` shows the commands.

| Job | On this computer |
|---|---|
| TypeScript tests (Node) | `node scripts/verify.mjs versions guides types node policies` |
| Tests catch injected faults | `node scripts/verify.mjs faults` |
| Promises, bounded results and recorded proofs | `node scripts/verify.mjs promises` |
| Rust tests | `node scripts/verify.mjs rust` |
| GPU tests (software Vulkan) | `node scripts/verify.mjs gpu windows`, with a GPU or Mesa's software Vulkan |
| TypeScript tests (V8) | `node scripts/verify.mjs v8 parity projects` |
| Headless build (no GPU) | `node scripts/verify.mjs headless` |
| API declarations up-to-date | `node scripts/verify.mjs declarations` |
| Full build (with renderer + audio) | `node scripts/verify.mjs build` |

Common causes:

- **`types/*.d.ts` are stale** — run `./scripts/generate-declarations.sh`, read the diff and commit it
- **A guide names something that is gone, or the code map lacks a file** — `node scripts/check-guides.mjs` gives the line and a suggestion
- **A version is not the same everywhere** — run `./scripts/bump-version.sh`, see `docs/publishing-guide.md`
- **A fault's text no longer matches** — the code moved. Update the fault in `scripts/check-faults.mjs`
- **The copy of the promises is out of date** — see `docs/reviewing-promises.md`
- **An expected value changed** — find out which side is right before you touch the test. Never change a test only to make it pass

## 4. Report

- The commit, a link to the run, and each job by name with its result
- For each failure, the first error with file and line, the cause, and the fix. Say whether you reproduced it here
- What CI did not run

Results belong to that commit. Put them on the pull request or the issue of the task. Do not copy test totals into `README.md`, `AGENTS.md` or a memory file. Do not push a fix without being asked.
