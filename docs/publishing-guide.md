# Publishing Guide

How a release of Arcane gets to crates.io. The `/release` skill follows these steps.

Steps 1 to 5 only change a branch. **Steps 6 to 9 are public. A published version can never be replaced.** Take them only when a maintainer has approved this version and this revision.

## Prerequisites

- Node 24 and stable Rust
- `gh auth status` is signed in
- For steps 6 to 8, what is set up once for [the workflow](#6-to-8-with-the-workflow). Only who publishes by hand needs a crates.io token, set up with `cargo login`. Keep it out of files, chats and logs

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

In `CHANGELOG.md`, put `## [X.Y.Z] - YYYY-MM-DD` below `## [Unreleased]`, so that *Unreleased* is empty again and its notes belong to the version. Check them against the log of step 1. They are for people who make games: say what they can do now, and for a breaking change what to use instead. If the notes are long, begin with a first screen of what is new and what breaks, and put changes that no type check finds before the others.

If something breaks, [Upgrading a game](upgrading.md) gets a section. Try it on a project that the last version made:

```bash
cargo install arcane-engine --locked --version <last version> --root /tmp/last
/tmp/last/bin/arcane new /tmp/old-game
```

Remove the paragraph of `README.md` that says that the published version is older than the page.

Also read the new guides once more: do [README.md](../README.md) and the [game guide](../templates/default/AGENTS.md) mention what is new, and nothing that is gone?

## 4. Preflight

```bash
node scripts/check-version.mjs X.Y.Z   # all places agree, notes exist, the tag is free
node scripts/verify.mjs                # tests, types, headless build, declarations, new projects
node scripts/verify.mjs gpu windows    # pixels and windows. Needs a GPU or Mesa's software Vulkan
./scripts/prepublish.sh                # what the CLI embeds is up to date
cargo publish --workspace --dry-run --allow-dirty   # packs both crates and builds them from the packages
```

Nothing may fail. `types` must not be skipped. If `gpu` or `windows` is skipped here, the same jobs must pass in CI. See [Running Tests](../CONTRIBUTING.md#running-tests).

People install the CLI on macOS and Windows too. The pull request of step 5 runs these checks on both, because it changes `core/` and `cli/`. That takes about half an hour. Wait for it. If GitHub had no macOS computer for 15 minutes, it cancels that job, and you have to run it again: *Re-run failed jobs* on the page of the run.

**Stop at any problem.** Fix it, commit, and run the preflight again. CI runs `check-version.mjs` without a version, so it also finds a place that was forgotten.

## 5. Review

```bash
git diff --stat
git commit -am "Release X.Y.Z"
git push -u origin release/X.Y.Z
gh pr create --title "Release X.Y.Z"
```

Put the revision, the results by name and the skipped checks into the pull request. Test totals belong there, with their revision, and not into guides. Merge it when CI passes.

## 6 to 8 with the workflow

**Actions > Release > Run workflow** on `main`, with the version, or `gh workflow run release.yml -f version=X.Y.Z`. It releases the commit that `main` is on when it starts, and it takes no other branch.

| Job | What it does |
| --- | --- |
| *Check and pack* | Looks whether the changelog is ready, whether CI passed for this commit, whether macOS and Windows passed with the same engine, and whether the version is free. Packs both crates and builds them from the packages. Its summary shows the commit and the notes |
| *Tag, and publish to crates.io* | **Waits for an approval.** Read the summary first. Then it tags the commit and publishes the core and the program. This cannot be undone |
| *Install it as a person does* | Installs the version from crates.io, makes a game with it and runs its tests |
| *Release on GitHub* | Writes the release, with the notes of the changelog |

Record the release in [#4](https://github.com/jsvd/arcane/issues/4) afterwards, and go on with the files for `arcane upgrade` in [step 8](#8-create-the-github-release).

**When a job fails:** nothing is public before the approval, so fix it with a pull request and start again. After the approval, use *Re-run failed jobs*. It goes on with the same commit, and leaves out what is done. If *Install it as a person does* fails, people cannot use the version: read [Rolling Back](#rolling-back).

### What to set up once

The workflow holds no password or token. crates.io trusts this one file of this one repository, and GitHub asks a person. Without step 1, the first job stops.

1. On GitHub, **Settings > Environments > New environment**, with the name `release`. Turn on **Required reviewers** and add who may approve. Under **Deployment branches and tags**, allow only `main`.
2. On crates.io, for `arcane-core` **and** for `arcane-engine`: **Settings > Trusted Publishing > Add**, with GitHub and these values. Only an owner of the crate can do that.

| Field | Value |
| --- | --- |
| Repository owner | `jsvd` |
| Repository name | `arcane` |
| Workflow filename | `release.yml` |
| Environment name | `release` |

Who renames the workflow or the environment has to change them on crates.io too.

Steps 6 to 8 below are the same by hand, for when the workflow does not work.

## 6. Tag

Tag the merged commit, not the branch:

```bash
git fetch origin && git switch --detach <merged commit>   # origin/main may have moved on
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
cargo install arcane-engine --version X.Y.Z    # without --locked, as many people type it
arcane new /tmp/try-arcane && cd /tmp/try-arcane && arcane test
```

## 8. Create the GitHub release

```bash
node scripts/check-release.mjs X.Y.Z --notes > /tmp/notes.md
gh release create vX.Y.Z --verify-tag --title "Arcane vX.Y.Z" --notes-file /tmp/notes.md
```

The links in it are absolute, because the page of a release has no `docs/` beside it. Read `/tmp/notes.md` before you use it. Then record the release in [#4](https://github.com/jsvd/arcane/issues/4), with links to the pull request, its CI run and the release.

Then write down what this version puts into a project, so that the next `arcane upgrade` knows it. That is only what `arcane new` writes, such as `AGENTS.md` and the skills. The engine and its guides are in the program since 0.29. Name all versions that games may come from. The first line of `cli/src/commands/released.txt` has those of the last time, and this adds the new one:

```bash
node scripts/released-files.mjs $(head -1 cli/src/commands/released.txt | grep -oE "v[0-9.]+") vX.Y.Z
git diff --stat      # one line changed: no file is new, so there is nothing to commit
```

If you forget it, nothing breaks: `arcane upgrade` then takes the files for changed ones, leaves them and lists them.

## 9. Playable demos

<a id="playable-demos"></a>
`node scripts/build-pages.mjs` builds six games and a page that lists them into `dist/pages`. Look at it first, also as narrow as a phone. It needs a web server, because browsers load no modules from files:

```bash
node scripts/build-pages.mjs
npx http-server dist/pages          # then open the address that it prints, in a browser with WebGPU
```

To publish it at `https://jsvd.github.io/arcane/`:

1. Once: **Settings > Pages > Build and deployment > Source: GitHub Actions**. Until then the workflow fails, and nothing is public.
2. **Actions > Demo page > Run workflow** on `main`, or `gh workflow run pages.yml`. Nothing else starts it, so the page stays as it is until the next time.
3. Open the page and play a game on a computer and on a phone.

It went public on 25 December 2026. Step 1 is done.

To take it down: **Settings > Pages > Unpublish site**.

## Rehearsal

Try steps 1 to 5 in a copy that cannot reach GitHub. Use a version that will never exist:

```bash
git clone . /tmp/arcane-rehearsal && cd /tmp/arcane-rehearsal
git remote remove origin
./scripts/bump-version.sh 0.99.0
```

Then pack both crates, and install the program from the packages, as a user gets it:

```bash
./scripts/prepublish.sh
cargo publish --workspace --dry-run --allow-dirty       # builds each crate from its package
cargo package --workspace --no-verify --allow-dirty     # keeps the packages in target/package
mkdir /tmp/packed && for crate in target/package/*-0.99.0.crate; do tar xzf "$crate" -C /tmp/packed; done
cargo install --path /tmp/packed/arcane-engine-0.99.0 --root /tmp/packed \
  --config 'patch.crates-io.arcane-core.path="/tmp/packed/arcane-core-0.99.0"'
/tmp/packed/bin/arcane new /tmp/packed/game && cd /tmp/packed/game && ../bin/arcane test && ../bin/arcane web
```

`cargo install` without `--locked` takes the latest versions of all dependencies and not those of `Cargo.lock`. This finds one that no longer compiles: in December 2026 nobody could install 0.26.1 that way. Bound such a version in `core/Cargo.toml`.

`cargo publish --workspace` needs cargo 1.90. Without it, the dry run of `arcane-engine` fails, because crates.io does not have the new core yet.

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
