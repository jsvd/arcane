# Working on the Arcane engine

For everyone who changes the engine, with any assistant or none. If you build a game, use the [game guide](templates/default/AGENTS.md) instead. It ships with every new project.

This page alone says how to choose, check and hand off work. If another page says something else, follow this one and fix the other.

## 1. Choose one task

1. **Take what you were asked to do.** For "continue Arcane", open [#4](https://github.com/jsvd/arcane/issues/4) and read **Current focus**.
2. If the focus has landed, is blocked or has an owner, take the first open task in the active milestone of #4 that has no owner and whose prerequisites are done. Go by the order there, not by issue number or priority label. Skip epics. Work marked optional comes only when nothing else is ready, and then ask the maintainer first.
3. **Check that nobody has it.** Read the whole issue with its comments, and look at the open pull requests and the branches. It is taken if #4 lists it as in progress, if it has an assignee or a comment that claims it, or if a branch has its number and is not merged. "Depends on" in the issue names what must be closed first. If you may write on GitHub, claim it in a comment that names your branch, because a branch without commits or on one computer cannot be seen.
4. Look at your own checkout for unfinished work before you edit.

All of this works from a plain shell, without an account. `origin` must be GitHub: in a copy of a copy, `git fetch` shows the branches of the other copy.

```sh
api=https://api.github.com/repos/jsvd/arcane
body='const x = JSON.parse(fs.readFileSync(0)); console.log([x].flat().map((i) => `#${i.number ?? ""} ${i.state ?? ""} ${i.title ?? ""} ${(i.assignees ?? []).map((a) => a.login)}\n${i.body ?? ""}`).join("\n\n"))'
curl -s $api/issues/4 | node -e "$body"                    # focus and order
curl -s $api/issues/113 | node -e "$body"                  # one task: state, owner, criteria
curl -s "$api/issues/113/comments?per_page=100" | node -e "$body"
curl -s "$api/pulls?state=open" | node -e "$body"
git fetch origin && git branch -r && git status
```

**Without GitHub**, use [ROADMAP.md](ROADMAP.md) and `git log` to find a safe next step, and say which status you could not check. The [roguelike encounter](demos/roguelike/README.md) is the reference game for measurements.

## 2. Know where things belong

| Place | Holds |
| --- | --- |
| [#4](https://github.com/jsvd/arcane/issues/4) | Current focus, order and status of all tasks |
| The issue of a task | Its acceptance criteria and **its evidence**: revision, commands, results, what was skipped |
| [#55](https://github.com/jsvd/arcane/issues/55) | Proposals to change order or scope, and what the maintainer decided |
| [ROADMAP.md](ROADMAP.md) | What each milestone has to show. No status |
| [README.md](README.md) | For people who may use Arcane: what it does today and how to start |
| [CONTRIBUTING.md](CONTRIBUTING.md) | What each check does, code and writing style, commits, pull requests |
| [Engineering philosophy](docs/engineering-philosophy.md) | Principles and the definition of done |
| [What a check shows](docs/verification.md) | What a result allows you to claim, and how to report it |
| [Architecture](docs/architecture.md), [code map](docs/code-map.md) | How the engine works now, and which file does what |
| [API design](docs/api-design.md) | How a public API looks, and [how it may change](docs/api-design.md#changing-a-public-api) |
| [Technical decisions](docs/technical-decisions.md), [RFC 1](docs/rfcs/0001-one-step.md) | Why. Old decisions stay, marked as superseded |
| [Development workflow](docs/development-workflow.md) | Optional: several people or agents at once, splitting large tasks |
| [Agent tooling](docs/agent-tooling.md) | The MCP server and commands for agents, and optional helpers for Claude Code |

Do not copy status, versions or test totals from one place to another. Link to them.

## 3. Change one observable thing

- **Read first**: the philosophy, the part of the architecture that you change, and the guide of the module. The code map finds the file.
- **Reproduce a defect** on a named revision before you fix it. The new test must fail on the old code. Write expected values down, do not calculate them with the code under test.
- **Game rules run in one function**, `step`, for players, agents, previews, tests and replays. A game is made with `defineGame` in `runtime/sim`. Read [Simulation](docs/simulation.md) before you change it, and compare all of those paths afterwards. The store and the old rule system are gone, and nothing replaces them quietly. The [changelog](CHANGELOG.md) says what to use instead.
- **Breaking a public API** follows [a policy](docs/api-design.md#changing-a-public-api).

Rules of this code that are easy to miss:

- TypeScript lives in `runtime/`, Rust in `core/` and `cli/`. The runtime has no dependencies. `deno_core` and `deno_ast` are pinned to exact versions, because their APIs change often.
- Imports name the file with its `.ts` extension. There is no bundler. Tests import `runtime/testing/harness.ts`, never `node:test` or `node:assert`, because they run in Node and in embedded V8.
- Rules are pure. Only a random number handle and the resources of the host may change in place.
- Engine code never touches `Deno.core.ops`. It goes through `runtime/host/`, and a test checks this.
- Drawing works without a window, so any module can be imported in a test. Physics throws in Node and runs in `arcane test`.
- The renderer is behind the Cargo feature `renderer`, on by default. Physics is not.

## 4. Check it

Run the smallest test first. Tests lie next to the code they test. With Node 24, from the repository root:

```sh
node --test runtime/sim/sim.test.ts              # the rule core
node --test demos/roguelike/encounter.test.ts    # a whole game on it
```

Then run what CI runs:

```sh
node scripts/verify.mjs                          # everything that needs no GPU
node scripts/verify.mjs types node               # only some, while you work
node scripts/verify.mjs gpu windows              # after changes to rendering, windows, input or reloads
```

`node scripts/check-promises.mjs --against origin/main` lists promises that your change makes weaker, as CI does. [CONTRIBUTING.md](CONTRIBUTING.md#running-tests) says what each check does. After a change to a public API in `runtime/`, commit the declarations that `./scripts/generate-declarations.sh` writes. After adding or removing a file, change the [code map](docs/code-map.md). `node scripts/verify.mjs guides` finds guides that no longer fit.

A passing example, a bounded search and a proof are different things. A search that stopped early is not a pass, and neither is a skipped check.

## 5. Hand it off

- Open a pull request that links the issue. Give the revision, the commands with their results, what was skipped and why, and what is still uncertain, in the [form for reports](docs/verification.md#reporting).
- Put the same evidence on the issue of the task. Leave the issue open if a criterion is not met.
- After it landed, move the focus in #4 to the next ready task. Read #4 again right before, because others edit it too.
- If you may not write on GitHub, put the proposed comment and the edit of #4 into your handoff.
- To change order or scope, propose it in #55 with evidence, costs and what would change your mind. Say that it is a proposal.
