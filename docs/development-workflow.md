# Development Workflow

Optional patterns for large tasks, and for several people or agents at once. [AGENTS.md](../AGENTS.md) has the workflow itself: choosing, checking and handing off a task. One contributor with a shell needs nothing from this page.

## Splitting a task

A task is the right size when its acceptance criteria fit on one screen, and it ends in one commit that can be tested and reviewed. If you cannot write the criteria that short, split it. "Build the renderer" is a list of tasks: the window, sprites, tilemaps, lights.

A typo or a renamed variable needs no task. Fix it on the way.

**Unknown ground: try, judge, build.** Make the smallest thing that shows whether the approach works, and throw it away. Then write down what surprised you, and build it properly.

**Known ground: test first.** Write the test, see it fail, make it pass, clean up.

**Two possible approaches?** Look into both separately, with the same questions, and compare the answers.

## Working at the same time

```
1. DESIGN      one after the other   Agree on interfaces and types. Everything later depends on them
2. BUILD       at the same time      Each part against the agreed interfaces
3. INTEGRATE   one after the other   Merge, run the integration tests, fix what does not fit
4. CHECK       at the same time      All checks, and the guides
```

**One owner per file.** Two contributors never edit the same file at the same time. Name the owner of each file, and the person who merges and tests the result, before you start. Someone who needs a change in a file of somebody else asks for it.

| Can run side by side | Has to wait |
| --- | --- |
| Rules, tests and demos in TypeScript beside work in Rust | Work that needs an interface which is not agreed yet |
| Rendering or physics beside gameplay or UI | A decision that affects both parts |
| Features that touch different files | Merging, and the tests of the merged result |

Give a part to whoever can run its checks. Work on both hosts needs Node and the engine binary, and a shader needs a GPU or a software Vulkan driver. If nobody has the tool, report the gap.

A part that you hand to someone else needs its acceptance criteria, its files and what they must know. They have not seen your session.

## Git worktrees

A worktree is a second folder with its own branch and the same history. Use one for each part that is worked on at the same time, or for work that takes several sessions. From the root of your clone:

```bash
git fetch origin
git worktree add ../arcane-camera -b feat/camera-shake origin/main   # a folder beside this one
git worktree list
```

When the pull request is merged:

```bash
git worktree remove ../arcane-camera
git branch -d feat/camera-shake
```

Parts that change the same files gain nothing from worktrees. Do them one after the other.

## With coding agents

An assistant may offer helpers inside one session, or several sessions that talk to each other. Names and limits differ, so check what yours can do.

| | Good for | Edits files |
| --- | --- | --- |
| A helper inside your session | A search, a question, a test run | Rarely |
| Several agents in one checkout | Parts with separate files that finish together | Yes, with one owner per file |
| One session per worktree | Long or risky work | Yes, on its own branch |

- Read what you need at the start, and give broad searches to a helper. What fills the context is no longer there for the work.
- One task per session. Write down what you found before you act on it, and before the session ends.
- The person or agent that hands out the parts checks the results. "Done" from a helper is not evidence.
