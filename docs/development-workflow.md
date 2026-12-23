# Development Workflow

Read [AGENTS.md](../AGENTS.md) for the engine workflow and [#4](https://github.com/jsvd/arcane/issues/4) for the current focus. The collaboration patterns below are optional.

## Model Selection

Choose a tool that can run the relevant checks. For a cross-runtime change, prioritize access to both hosts and a reproducible trace. For a shader fix, arrange GPU evidence. For an architecture decision, compare measured alternatives and ask for independent review. Document gaps when a tool is unavailable.

## Agent Teams

When coordinating multiple sessions, assign one owner per file, agree on the interfaces first and name the person responsible for integrating and testing the result. A single contributor can follow the same issue sequence.

### Subagents vs Agent Teams vs Worktrees

| Dimension | Subagents | Agent Teams | Git Worktrees |
|---|---|---|---|
| **Scope** | Quick research, narrow tasks | Multi-file implementation, full features | Long-lived parallel workstreams |
| **Coordination** | Parent waits for result | Task list + messaging | Manual merge |
| **File access** | Read-only (Explore) or single-task | Full read/write, file ownership rules | Separate branch per worktree |
| **Duration** | Seconds to minutes | Minutes to an hour | Hours to days |
| **Context** | Inherits parent context | Reads CLAUDE.md, gets spawn prompt | Independent session |
| **Best for** | Parallel searches, quick lookups | Decomposed implementation work | Cross-cutting features, experiments |

### When to Use Agent Teams

Use agent teams when:
- A task decomposes into 3+ independent subtasks that touch different files
- You want parallel implementation without branch management overhead
- The work fits in one session and doesn't need long-lived branches

Don't use agent teams when:
- Tasks are sequential (each depends on the previous)
- Multiple teammates would need to edit the same files (use worktrees instead)
- The task is small enough for one agent or a subagent

### File Ownership Rule

**Each teammate owns distinct files. No two teammates edit the same file simultaneously.** This is the most important discipline in team mode. The lead assigns file scope when creating tasks, and teammates respect those boundaries. If a teammate discovers they need to modify a file owned by another, they message the lead to coordinate.

### Task Sizing for Teammates

Good teammate tasks:
- 5-6 tasks per teammate, each self-contained
- Clear deliverables and acceptance criteria
- Explicit file scope (which files to create or modify)
- Can be verified independently (tests pass, file exists, etc.)

### Model Selection for Teammates

Choose roles by the checks each contributor can perform.

## Parallel Development with Git Worktrees

### Why Worktrees

Claude Code runs one conversation per working directory. Git worktrees let us run multiple Claude Code instances simultaneously on different branches, in different directories, with no conflicts. This is the single biggest efficiency multiplier.

### Setup

```bash
# Main worktree is the integration point
cd /Users/arkham/project/arcane

# Create worktrees for parallel work
git worktree add ../arcane-state feature/state-management
git worktree add ../arcane-prng feature/deterministic-prng
git worktree add ../arcane-rust feature/rust-skeleton
```

Each worktree:
- Has its own directory
- Has its own branch
- Can have its own Claude Code session
- Shares the same git history

### Worktree Naming Convention

```
arcane/              # Main worktree — integration, docs, releases
arcane-<feature>/    # Feature worktrees — one per parallel workstream
```

### Merging Back

When a feature branch is ready:

```bash
cd /Users/arkham/project/arcane        # Main worktree
git merge feature/state-management     # Merge the feature
git worktree remove ../arcane-state    # Clean up the worktree
```

### When to Use Worktrees

Use separate worktrees when:
- Two workstreams touch different files (Rust core vs TS runtime)
- A task will take multiple sessions and shouldn't block other work
- You want to experiment without risking the main branch

Don't use separate worktrees when:
- Tasks are sequential (B depends on A's output)
- Changes touch the same files (merge conflicts negate the parallelism)
- The task is small enough to finish in one session

## Concurrency Strategy

### What Can Run in Parallel

The architecture naturally splits into independent workstreams. In general:
- TS-only work (game logic, tests, systems) can run independently from Rust work
- Rendering/physics work can run in parallel with gameplay/UI work
- Multiple features can be developed simultaneously if they touch different files

**Within a single session, use subagents for:**
- Researching multiple libraries simultaneously
- Running tests while continuing to write code
- Exploring different parts of the codebase in parallel
- Reading multiple files/docs to gather context

**Across sessions, use agent teams for:**
- Decomposed implementation work where each teammate owns different files
- Parallelizing a feature that spans multiple modules (e.g., state + queries + tests)
- Tasks that benefit from full read/write access but don't need separate branches

### What Must Be Sequential

- **Core patterns first.** The state tree type system, the transaction model, the query API — these set patterns everything else follows. Validate these interfaces before parallelizing the work that depends on them.
- **Integration after parallel work.** After two branches develop independently, merging and integration testing happens sequentially on the main worktree.
- **Design decisions that affect multiple systems.** If a choice in the state system affects how other systems work, that decision must be made before both systems are built in parallel.

### The Fork-Join Pattern

Most efficient pattern for a phase:

```
1. DESIGN (sequential)
   Define the interfaces, types, and patterns for this phase.
   This is the "fork point" — everything downstream depends on this.

2. IMPLEMENT (parallel)
   Fork into worktrees or spawn an agent team. Each implements against the defined interfaces.
   Worktrees: independent branches, independent sessions.
   Agent teams: shared branch, coordinated via task list, file ownership per teammate.

3. INTEGRATE (sequential)
   Merge branches. Run integration tests. Fix conflicts.
   Verify the pieces actually work together.

4. VERIFY (parallel)
   Run full test suite, check docs, audit for consistency.
```

## Session Management

### Starting a Session

1. Read [AGENTS.md](../AGENTS.md) and check the branch, working tree and work already in progress.
2. Follow the specific assignment or the current focus in [#4](https://github.com/jsvd/arcane/issues/4). Confirm dependencies and acceptance criteria.
3. Read the relevant design notes and reproduce the starting behavior.

### Ending a Session

Verify the change before submitting it. Keep unrelated work separate. Record the revision, checks, unresolved questions and next action on the task or in the handoff. Propose sequencing changes in [#55](https://github.com/jsvd/arcane/issues/55).

### Context Window Efficiency

The context window is finite. Treat it like a resource:

- **Front-load reads.** Read the files you need at the start, not scattered throughout.
- **Use subagents for exploration.** Deep codebase searches eat context. Delegate to Explore agents.
- **Don't re-read files you've already read** in the same session unless they've changed.
- **Keep conversations focused.** One task per session. If scope creeps, start a new session.
- **Summarize before continuing.** After a long exploration or debugging session, summarize findings before acting on them — this compresses context.

## Task Sizing

### Right-Sized Tasks

A good task for one session:
- Has clear acceptance criteria
- Touches 1-5 files
- Can be completed and tested in one sitting
- Produces a meaningful, reviewable commit

### Too Small (Overhead Exceeds Value)
- Fix a single typo (just do it inline)
- Rename one variable
- Add one import

### Too Large (Needs Decomposition)
- "Implement the state management system" → break into: state tree types, transactions, queries, observers, PRNG — each is a session
- "Build the renderer" → break into: window creation, tilemap rendering, sprite rendering, lighting — each is a session
- "Add combat" → break into: initiative, attack resolution, spell casting, conditions, death — each is a session

### Decomposition Rule

If you can't write the acceptance criteria for a task on one screen, it's too big. Split it until each piece has crisp, testable criteria.

## Efficiency Patterns

### The Spike-Then-Build Pattern

For unfamiliar territory (new library, new pattern, uncertain design):

1. **Spike** (exploratory, throwaway) — build the smallest possible thing that proves the approach works. Don't worry about quality.
2. **Evaluate** — does this actually work? Are there surprises? Does the design doc need updating?
3. **Build** (production quality) — now build it properly, informed by what you learned.

The spike is disposable. Its only purpose is knowledge. Don't polish spikes.

### The Test-First Pattern

For well-understood territory (clear spec, known patterns):

1. Write the test (describes what should happen)
2. Run it (it fails — good)
3. Implement (make it pass)
4. Refactor (clean up, guided by The Three Laws)

This is faster than writing implementation first because the test defines "done" upfront.

### The Parallel Exploration Pattern

When you need to make a decision between approaches:

```
Subagent A: Research approach 1, find examples, identify trade-offs
Subagent B: Research approach 2, find examples, identify trade-offs
Main agent: Compare results, decide, implement
```

Parallel research is useful when the questions are independent and reviewers have the tools to check their results.

## Checklist: Before Starting a New Phase

- [ ] Review the [milestone criteria](../ROADMAP.md) and current tasks in [#4](https://github.com/jsvd/arcane/issues/4)
- [ ] Identify independent workstreams (what can be parallelized)
- [ ] Design core interfaces first (sequential) before forking into parallel work
- [ ] Create worktrees or agent team as appropriate for the parallelism level
- [ ] Ensure CI passes before starting
