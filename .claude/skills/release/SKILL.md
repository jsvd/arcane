---
name: release
description: Release a new version of Arcane - version, changelog, checks, pull request, then tag, crates.io and GitHub release after approval. Pass the version as argument (e.g., /release 0.27.0) or omit it to get a proposal.
allowed-tools: Bash, Read, Edit, Grep
---

Release Arcane by following [docs/publishing-guide.md](../../../docs/publishing-guide.md). Read it first. It has every command. This page only says how an agent works through it.

## 1. Prepare: steps 1 to 5 of the guide

- Without a version argument, propose one. Name the changes that decide between a minor and a patch version
- Change the version with `./scripts/bump-version.sh X.Y.Z`, not by hand. Forgotten places are what it is for
- Then run the preflight: `node scripts/check-version.mjs X.Y.Z`, then `node scripts/verify.mjs`. Do not pipe them, because a pipe hides the exit code
- If one fails, stop. Fix the cause and run the preflight again. Never go on to a tag with a failed check, and never edit a check to make it pass
- Regenerated declarations in `templates/default/types/` belong to the release commit
- Do not write a version or test totals into `README.md`, `AGENTS.md` or `CLAUDE.md`. Results go into the pull request, with the revision that they are for
- Name a co-author in the commit message only if the current session's own instructions give one

## 2. Ask

Tags, crates.io and GitHub releases are public, and a published version cannot be replaced. Before step 6 show:

- the version and the commit that will be tagged
- the notes for the changelog
- the checks by name: passed, failed, skipped, and the CI run of that commit

Wait for a clear yes to **this** version and commit. A request to "prepare a release" is not one. If no crates.io login is set up, ask the person to run `cargo login` themselves. Never ask for the token.

## 3. Publish: steps 6 to 8 of the guide

Run the commands one at a time and look at each result. If one fails, do not guess: find out what is already public with the troubleshooting section, and say so.

## 4. Report

- Links to the pull request, the CI run, the crates and the GitHub release
- What was skipped and is unverified
- Record the release in [#4](https://github.com/jsvd/arcane/issues/4) if you may write there. Otherwise give the text for it

To practice, use the rehearsal in the guide. It works in a copy without a remote.
