# Publishing Guide

How a release of Arcane gets to crates.io. The `/release` skill follows these steps.

Steps 1 to 5 only change a branch. **Steps 6 to 8 are public. A published version can never be replaced.** Take them only when a maintainer has approved this version and this revision.

## Prerequisites

- Node 24 and stable Rust
- `gh auth status` is signed in
- For step 7, a crates.io token that the person who publishes has set up with `cargo login`. Keep it out of files, chats and logs

## 1. Choose the version

Start from an up-to-date `main` and a clean working tree. Read the *Unreleased* section of [CHANGELOG.md](../CHANGELOG.md) and compare it with the commits since the last tag:

```bash
git fetch origin --tags
git log --oneline "$(git describe --tags --abbrev=0)"..origin/main
```

Before 1.0, new features and breaking changes raise the minor version, such as 0.26.1 to 0.27.0. Only fixes raise the patch version.

## 2. Change the version

On a branch:

```bash
git switch -c release/X.Y.Z origin/main
./scripts/bump-version.sh X.Y.Z
```

The script works on Linux and macOS. It changes the version in the working tree and nothing else. It does not commit, tag or publish.

| File | What changes |
|---|---|
| `core/Cargo.toml` | `version` |
| `cli/Cargo.toml` | `version`, and the version of its `arcane-core` dependency |
| `Cargo.lock` | The entries of `arcane-core` and `arcane-engine` |
| `runtime/testing/version.ts` | `ENGINE_VERSION`, which reports and saved failures name |
| `templates/default/types/testing.d.ts` | The same constant. The script runs `scripts/generate-declarations.sh`, which writes one file per module. Commit every file that changed |

Files in `demos/` that name an older engine version, such as saved failures and proof evidence, say which version made them. Leave them.

`README.md` and the contributor guides hold no version and no test totals. Do not add any.

## 3. Write the notes

In `CHANGELOG.md`, put `## [X.Y.Z] - YYYY-MM-DD` below `## [Unreleased]`, so that *Unreleased* is empty again and its notes belong to the version. Check them against the log of step 1. They are for people who make games: say what they can do now, and for a breaking change what to use instead.

Also read the new guides once more: do [README.md](../README.md) and the [game guide](../templates/default/AGENTS.md) mention what is new, and nothing that is gone?

## 4. Preflight

```bash
node scripts/check-version.mjs X.Y.Z   # all places agree, notes exist, the tag is free
node scripts/verify.mjs                # tests, types, headless build, declarations, new projects
node scripts/verify.mjs gpu windows    # pixels and windows. Needs a GPU or Mesa's software Vulkan
./scripts/prepublish.sh                # what the CLI embeds is up to date
```

Nothing may fail. `types` must not be skipped. If `gpu` or `windows` is skipped here, the same jobs must pass in CI. See [Running Tests](../CONTRIBUTING.md#running-tests).

**Stop at any problem.** Fix it, commit, and run the preflight again. CI runs `check-version.mjs` without a version, so it also finds a place that was forgotten.

## 5. Review

```bash
git diff --stat
git commit -am "Release X.Y.Z"
git push -u origin release/X.Y.Z
gh pr create --title "Release X.Y.Z"
```

Put the revision, the results by name and the skipped checks into the pull request. Test totals belong there, with their revision, and not into guides. Merge it when CI passes.

## 6. Tag

Tag the merged commit, not the branch:

```bash
git fetch origin && git switch --detach origin/main
node scripts/check-version.mjs X.Y.Z
git tag vX.Y.Z && git push origin vX.Y.Z
```

Push the one tag. `git push --tags` would also push every other tag of your clone.

## 7. Publish to crates.io

From the tagged commit, the core first, because the CLI depends on it:

```bash
git status --short          # has to print nothing
cargo publish -p arcane-core
./scripts/prepublish.sh
cargo publish -p arcane-engine --allow-dirty
```

`cargo publish` waits until the core can be downloaded. `prepublish.sh` copies the runtime and templates into `cli/data/`. Do not leave it out: Cargo packs what is in that folder, so a new clone would have nothing to pack and an old one would publish old files. Git ignores the folder, so Cargo wants `--allow-dirty`.

Then try it as a user:

```bash
cargo install arcane-engine --version X.Y.Z
arcane new /tmp/try-arcane && cd /tmp/try-arcane && arcane test
```

## 8. Create the GitHub release

```bash
sed -n '/^## \[X.Y.Z\]/,/^## \[/{ /^## \[/d; p; }' CHANGELOG.md > /tmp/notes.md
gh release create vX.Y.Z --verify-tag --title "Arcane vX.Y.Z" --notes-file /tmp/notes.md
```

Read `/tmp/notes.md` before you use it. Then record the release in [#4](https://github.com/jsvd/arcane/issues/4), with links to the pull request, its CI run and the release.

## Rehearsal

Try steps 1 to 5 in a copy that cannot reach GitHub. Use a version that will never exist:

```bash
git clone . /tmp/arcane-rehearsal && cd /tmp/arcane-rehearsal
git remote remove origin
./scripts/bump-version.sh 0.99.0
```

Do not tag, push or publish from it. Delete it afterwards.

## Troubleshooting

**Version already exists** — a version number cannot be used twice. First find out what was published, with `cargo info arcane-engine@X.Y.Z` and `gh release view vX.Y.Z`. If it came from this commit, go on with the missing steps. Otherwise release the next patch version.

**`arcane-core` X.Y.Z not found** while publishing the CLI — wait a few minutes for the index, then run only the second command again.

## Rolling Back

Prefer a new patch version. Yank only for a critical defect. It keeps new projects from picking the version, and breaks nobody who has it:

```bash
cargo yank --version X.Y.Z arcane-engine
```

## Deprecated npm Packages

As of v0.11.0, the npm packages are deprecated:
- `@arcane-engine/runtime` — Runtime is now embedded in the CLI binary
- `@arcane-engine/create` — Use `arcane new` instead
