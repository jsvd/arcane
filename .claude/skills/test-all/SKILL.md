---
name: test-all
description: Run all Arcane test suites (Node TS, V8 TS, Rust), the type check and the headless build. Reports what passed, failed, was skipped or did not run.
allowed-tools: Bash
---

Run the tests of the Arcane engine and report the result. Needs Node 24 and the repository root.

```bash
node scripts/verify.mjs types node rust headless v8 parity
```

It runs every check, also after a failure, prints one line for each, and exits with 1 if one failed. Give it enough time: Rust and the engine binary may have to be built. Do not pipe it, because a pipe hides the exit code. Full logs are in `target/verify/`.

| Name | Command behind it |
|---|---|
| `types` | `tsc -p tsconfig.json` with a pinned version. The only check of types. Node and V8 ignore them |
| `node` | `./scripts/run-tests.sh` |
| `rust` | `cargo test --workspace` |
| `headless` | `cargo check -p arcane-core --no-default-features`, and a look that the renderer's packages are gone |
| `v8` | `cargo run -- test`, or the same with `ARCANE_BIN` |
| `parity` | `node scripts/check-parity.mjs` |

## Report

Give the revision that it prints, and its summary: passed, failed, skipped and not run, by name. For a failure, show the output it printed. If you fix something, run it again.

A skipped check is not a pass. `types` is skipped when `tsc` cannot be had or `ARCANE_SKIP_TYPE_CHECK` is set. Say so.

These checks do not look at pictures. `node scripts/verify.mjs gpu windows` does, with a GPU or Mesa's software Vulkan. For all checks, use `/verify`.
