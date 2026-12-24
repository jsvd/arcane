# Documentation Refresh

How to keep the guides true: one command, and what a person has to read. Do it after a milestone, after a larger change of an API, and when a guide feels old. A change that makes a guide wrong corrects it in the same pull request.

## 1. Run the check

```bash
node scripts/check-guides.mjs
```

CI runs it for every pull request. It exits with 1 and gives file, line, reason and a suggestion for each problem, and with 77 if `tsc` could not be had. `--static` leaves the examples out and takes a second.

| It checks | Against |
| --- | --- |
| Relative links and their headings, and links to files of this repository on GitHub | Files and headings. Links in the game template must stay inside it |
| Paths such as `runtime/sim/step.ts`, in text and commands | Files |
| `@arcane/runtime/…`, imported names, and the five lists of modules | The generated declarations |
| `arcane` with its commands, options, arguments and MCP tools | The source of the CLI. `scripts/smoke-test.sh` compares that with the built binary |
| `cargo` with `--no-default-features`, names given to `verify.mjs`, skills | The [headless build](publishing-guide.md#4-preflight) needs `-p arcane-core` |
| Function calls in text, such as `step()` | Names in the source |
| TypeScript examples, and `src/` of both templates | The declarations, with `tsc`. Complete examples are also loaded, without a window |
| The [code map](code-map.md) | Files, in both directions |

**Which pages.** Every tracked Markdown file, and the workflows in `.github/`. The changelog, the [phase archive](roadmap.md), the [decision log](technical-decisions.md), `docs/audits/` and `docs/rfcs/` tell what was. They may name what is gone, and only their links are checked.

**What it leaves out:**

- Links to other sites. It never visits one.
- Commands are read and never run. Other programs, such as `git` and `gh`, are not checked.
- An example may use names that the text explains, such as `player`. They count as unknown, so a function that is gone and not imported looks like one of the reader's own.
- A `ts` block that is not valid TypeScript, such as a list of calls with their results.
- Examples with physics are type-checked but do not run, because Node has none.

**Right on purpose?** A line that warns about a wrong command looks like the mistake. Add it to `INTENDED` in [check-guides.mjs](../scripts/check-guides.mjs) with the reason. An entry that is no longer needed fails the check.

## 2. Read what no check can judge

The check knows names and types. It does not know whether a sentence is true.

| Claim | How to check it |
| --- | --- |
| How the camera, coordinates and layers behave | `runtime/rendering/camera.test.ts` for the numbers, `node scripts/check-camera-window.mjs` for the pixels. Then read [coordinates](../templates/default/docs/coordinates.md) and the table in `.claude/agents/ts-runtime.md` |
| What a proof, a search or a test shows | The rows of [What a check shows](verification.md). Look for "guaranteed", "always", "never" and "verified" |
| Numbers: costs, limits, counts | The command and revision beside them. Without one, measure again or remove the number |
| Comments and output in examples, such as `// ~81.6 px` | Run the example |
| What an option or tool does | `arcane help <command>`, and `tools/list` of a running game |
| Advice: which function for what, which guide first | Follow it once in a new project |
| Is something missing? | The *Unreleased* part of the [changelog](../CHANGELOG.md), read next to each guide |

## 3. Page by page

- **`README.md`** is read first. Does the quick start work? Does the list of features have what is new, and nothing that is gone? Results of tests go to the issue, with their revision.
- **[AGENTS.md](../AGENTS.md)** is the only page with the workflow. Do its commands work? Does another page repeat it, or say something else? `CLAUDE.md` only points to it. Move any rule that was added there.
- **The [game guide](../templates/default/AGENTS.md)** ships with every new game, and agents know only what it says. Does it cover each large feature with an example that can be copied? Is there a topic in `templates/default/docs/` for it? Keep the priorities of this repository out. Follow the poison example in [simulation.md](../templates/default/docs/simulation.md) in a new project.
- **[Glossary](glossary.md)**: new terms, and old ones whose meaning moved.
- **`docs/`**: does a page say how things are, or how they were planned? Is the same thing explained better elsewhere? Remove a page that has no use left, but never the [phase archive](roadmap.md).
- **[ROADMAP.md](../ROADMAP.md)** has goals only. [#4](https://github.com/jsvd/arcane/issues/4) has the status.
