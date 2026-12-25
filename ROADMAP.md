# Arcane roadmap

**[Open the live queue](https://github.com/jsvd/arcane/issues/4)** · [Suggest a change or record a decision](https://github.com/jsvd/arcane/issues/55) · [Contributor handoff](AGENTS.md)

Arcane should keep the tenth gameplay change affordable. Follow one encounter from an ordinary playthrough to a reproducible failure, a rule change and a comparison across revisions. Preserve the simple 2D workflow throughout.

## Choosing the next task

Issue [#4](https://github.com/jsvd/arcane/issues/4) owns the current focus, task order and milestone status. Individual issues own their acceptance criteria and evidence. This page describes what each milestone should demonstrate. Update it when those goals change. Day-to-day progress belongs in [#4](https://github.com/jsvd/arcane/issues/4).

The starting fixture is [#43](https://github.com/jsvd/arcane/issues/43). Record both damage and escape in the existing roguelike before changing its rules. Capture a reload point, the seed, events, HP, ordered actions and the cost of a small edit. Use [#38](https://github.com/jsvd/arcane/issues/38) for the measurement approach. Repeat with the same fixture in later milestones.

## Milestones

### M1 · Establish trust

[Correctness audit](https://github.com/jsvd/arcane/issues/56)

**Entry** — Start on the existing roguelike before changing its behavior.

**Exit** — A fresh checkout reproduces damage and escape. Failed mutations leave state intact, RNG previews match execution, committed actions are observable, truncated searches are explicit, and the spawn sweep passes. Independent tests catch the known failures.

Parallel GPU investigation under [#56](https://github.com/jsvd/arcane/issues/56) — [#59](https://github.com/jsvd/arcane/issues/59) and [#60](https://github.com/jsvd/arcane/issues/60). Record missing hardware as unverified. Resolve these before extending GI in [#29](https://github.com/jsvd/arcane/issues/29). They do not block the simulation work.

### M2 · Decide the architecture

[Architecture review](https://github.com/jsvd/arcane/issues/39)

**Entry** — Once [#43](https://github.com/jsvd/arcane/issues/43) is reproducible, gather measurements alongside M1. Review the RFC after M1 evidence is available.

**Exit** — [#46](https://github.com/jsvd/arcane/issues/46) records the decision, trade-offs, migration and rollback plan. [#53](https://github.com/jsvd/arcane/issues/53) fixes the experiment goals before tuning. Record which work proceeds, changes or stops.

Use the [#38](https://github.com/jsvd/arcane/issues/38) protocol from the baseline onward. Run the broader comparison separately. Feed [#61](https://github.com/jsvd/arcane/issues/61) into the state review if retention affects the measurements.

### M3 · Build the simulation foundations

[Game systems](https://github.com/jsvd/arcane/issues/5)

**Entry** — Use the accepted scope of [#46](https://github.com/jsvd/arcane/issues/46) and the M1 regression suite.

**Exit** — One action produces the same event trace across supported input paths and hosts. A migrated save resumes correctly. Contract results state assumptions and bounds. Export the reference game’s system manifest.

### M4 · Explain and reverse a change

[Agent introspection](https://github.com/jsvd/arcane/issues/40)

**Entry** — Use the M3 manifest, deterministic steps and restorable state.

**Exit** — A fresh agent explains a hit, identifies affected tests, forks before detection, survives a bad reload, compares two rule versions and returns to the intact parent.

### M5 · Evaluate improvements

[Improvement pilot](https://github.com/jsvd/arcane/issues/42)

**Entry** — Use [#53](https://github.com/jsvd/arcane/issues/53)’s frozen criteria and M4’s isolated branches. Check prerequisites before running [#54](https://github.com/jsvd/arcane/issues/54).

**Exit** — A bounded run rejects a bad control, preserves the original and supplies playable evidence or a justified no-improvement result. Report tests, bounded results and proof scope separately. A human chooses whether to apply a candidate. Two separately written modules extend the encounter without edits to its combat rules, or a measured result shows why they should not ([#122](https://github.com/jsvd/arcane/issues/122)).

Optional Rust verification study — [#19](https://github.com/jsvd/arcane/issues/19). [#18](https://github.com/jsvd/arcane/issues/18) [recommends deferral](docs/audits/verified-transfer.md#recommendation) of proofs. If accepted, record what that blocks in [#20](https://github.com/jsvd/arcane/issues/20) and [#54](https://github.com/jsvd/arcane/issues/54) and revise scope explicitly.

### M6 · Expand and ship a 2.5D game

[Delivery and maintenance](https://github.com/jsvd/arcane/issues/10)

**Entry** — Use the reviewed architecture and tested game loop. Move independent work forward only when its prerequisites and rationale are recorded in [#4](https://github.com/jsvd/arcane/issues/4).

**Exit** — The same two-storey encounter works natively and in a browser. Publish compatible saves, replay comparisons, visual evidence, measured costs and known limitations after successive changes.

**Research required for exit** — Use the [lighting scene](https://github.com/jsvd/arcane/issues/29) after the GPU investigation to evaluate [Split Radiance Cascades](https://github.com/jsvd/arcane/issues/104). Use the [offline pipeline](https://github.com/jsvd/arcane/issues/35) to evaluate [editable character layers](https://github.com/jsvd/arcane/issues/105) and [sprite interpolation](https://github.com/jsvd/arcane/issues/106) through a second edit.

For each study, link a reproducible prototype, a quality comparison against a baseline and measured costs in [#4](https://github.com/jsvd/arcane/issues/4). Record a decision to adopt, reject or defer. Give a condition for revisiting any deferral. Production adoption is optional.

**Cost of a change** — The maintainer added this on 25 December 2026, after [the first measurement](scripts/trials/maintenance/README.md#the-pilot). The exit does not wait for it. [An agent changes a game made with Arcane](https://github.com/jsvd/arcane/issues/228) for at most 1.2 times the tokens of plain TypeScript with a page of conventions, and every change is still right. It took 1.43 times as many.

**Speed and algorithms** — The maintainer added these on 25 December 2026. The exit does not wait for them. Each shows its gain with a benchmark in the repository, on maps and scenes as our games have them.

- [Level generation](https://github.com/jsvd/arcane/issues/205) makes a level of 64 × 64 tiles without its memory growing with every tile that it places.
- [Paths](https://github.com/jsvd/arcane/issues/206) with diagonals look at far fewer tiles, have one price for a diagonal step, and do not squeeze between two walls.
- [One search leads many figures](https://github.com/jsvd/arcane/issues/207) to a goal, and says whether a new tower would close the last way.
- [Field of view](https://github.com/jsvd/arcane/issues/208) gives two figures on the floor the same answer about each other.

One more is an optional study: [testing games that are too large to visit every state](https://github.com/jsvd/arcane/issues/209). A measured result that says no is a proper end for it. [Jump Point Search](https://github.com/jsvd/arcane/issues/210) is optional too. It is for games with maps of about 256 × 256, where [the benchmark of paths](scripts/bench-paths.mjs) finds more than 1 in 100 over 2 ms. [Pairs of bodies](https://github.com/jsvd/arcane/issues/211) are not planned for now, [and here is why](https://github.com/jsvd/arcane/issues/55#issuecomment-8066429913). What else was left out is in [the first decision](https://github.com/jsvd/arcane/issues/55#issuecomment-8065940117).

[Embedded 3D](https://github.com/jsvd/arcane/issues/33) is not planned for now. The maintainer decided this on 24 December 2026.

## Decisions and evidence

Use [#55](https://github.com/jsvd/arcane/issues/55) for proposals and maintainer decisions, including the trade-off, evidence and what would change the recommendation. [#46](https://github.com/jsvd/arcane/issues/46) chose a breaking release, and the maintainer accepted it on 24 December 2026. A proposed proof backend or rendering technique can be rejected on evidence.

The [phase archive](docs/roadmap.md) preserves the original implementation notes, historical priorities and deferred ideas. Check the [correctness audit](https://github.com/jsvd/arcane/issues/56) before relying on a historical feature claim.
