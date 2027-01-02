---
name: release
description: Release a new version of Arcane - version, changelog, checks, pull request, then tag, crates.io and GitHub release after approval. Pass the version as argument (e.g., /release 0.27.0) or omit it to get a proposal.
allowed-tools: Bash, Read, Edit, Grep
---

Release Arcane by following [docs/publishing-guide.md](../../../docs/publishing-guide.md). Read it first. It has every command. This page only says how an agent works through it.

## 1. Prepare: steps 1 to 5 of the guide

- Without a version argument, propose one. Name the changes that decide between a minor and a patch version
- Change the version with `./scripts/bump-version.sh X.Y.Z`, not by hand. Forgotten places are what it is for
- Then run the whole preflight of step 4, with `gpu`, `windows` and the packing of both crates. Do not pipe the commands, because a pipe hides the exit code
- If one fails, stop. Fix the cause and run the preflight again. Never go on to a tag with a failed check, and never edit a check to make it pass
- Regenerated declarations in `templates/default/types/` belong to the release commit
- Do not write a version or test totals into `README.md` or `AGENTS.md`. Results go into the pull request, with the revision that they are for
- Before you merge, ask, wait for all jobs of CI, and fetch `main` again. If it moved, merge it into the release branch, say in the notes what came with it, and run the preflight and CI again
- If GitHub cancelled the macOS job and you may not start it again, ask the person to press *Re-run failed jobs*. A new commit on the branch starts it too
- Name a co-author in the commit message only if the current session's own instructions give one

## 2. Ask

Tags, crates.io and GitHub releases are public, and a published version cannot be replaced. Before step 6 show:

- the version and the commit that will be tagged
- the notes for the changelog
- the checks by name: passed, failed, skipped, and the CI run of that commit

Wait for a clear yes to **this** version and commit. A request to "prepare a release" is not one.

**Who runs steps 6 to 8?** The workflow *Release*, as "6 to 8 with the workflow" in the guide says. Start it after the yes, or ask the person to. **The approval in the workflow is theirs:** never approve it, and never change the environment `release`. If the workflow does not work, the person does the steps on their own computer. Give them the commands of the guide in blocks, with the full hash of the merged commit, and say which ones cannot be undone. Never ask for a token, and do not look for another way to push the tag.

## 3. Publish: steps 6 to 8 of the guide

The workflow does all of this. Look at each of its jobs, and at what is public afterwards.

If the person published by hand, first look at what is public: the tag points to the approved commit, and crates.io has both crates. Then install the version as in step 7, make a game with it and run its tests. The GitHub release comes after that, and needs a yes too.

If you publish, run the commands one at a time and look at each result. If one fails, do not guess: find out what is already public with the troubleshooting section, and say so.

## 4. Report

- Links to the pull request, the CI run, the crates and the GitHub release
- What was skipped and is unverified
- Record the release in [#4](https://github.com/jsvd/arcane/issues/4) if you may write there. Otherwise give the text for it

To practice, use the rehearsal in the guide. It works in a copy without a remote.
