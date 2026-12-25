# Recordings, Branches and Questions

For a game on [`step`](simulation.md). A recording holds the start and the actions of a game, so it can be played again, continued another way, and asked why something changed. The examples go on with `skirmish` and `runner` from there.

## Record and replay

A recorder keeps how the game started and the actions of each tick. Add it to `commit`.

```typescript
import { createRecorder, decodeRecording, encodeRecording, replay } from "@arcane/runtime/sim";

const recorder = createRecorder(skirmish, { seed: 7 });
let world = recorder.world;

function commit(result: StepResult<typeof skirmish>): void {
  world = result.world;
  recorder.record(result);
}

const json = encodeRecording(recorder.recording());   // text, for a file or a bug report
```

In a test, play it again. The same recording gives the same game in Node, in `arcane test` and in the window:

```typescript
it("replays the bug report", () => {
  const { world, divergence } = replay(skirmish, decodeRecording<typeof skirmish>(json));
  assert.equal(divergence?.message, undefined);
  assert.equal(world.state.goblin.hp, 0);
});
```

- **Do you keep recordings in files?** Then give the game a `revision` in `defineGame`, and raise it when a rule change makes them play differently. `replay` refuses another revision. Without one, a recording that plays differently is noticed at the first tick that does.
- **`divergence`** names the first tick that differs and its actions. Record with `{ checkpointEvery: 1 }` to also get the field and both values.
- `replay(game, recording, { to: 40 })` stops at tick 40, to look at the world there.
- **A recorder keeps the last 36,000 ticks,** ten minutes at 60 per second. After that a recording starts from a later world, and `missing` says which ticks are gone. Use `{ keep: "all" }` for a whole run, or a smaller number. `recorder.clear()` drops everything before now.
- After an undo, call `recorder.rewind(world)`. After loading a save, start a new one: `createRecorder(game, { world })`.
- To check that your rules do not read anything outside the state, replay a recording right after making it.

## Go back and try something else

`seek` gives the world at any tick of a recording. `fork` starts a branch there. A branch is a recorder of its own, so the first run stays as it was and can go on later.

```typescript
import { createRecorder, fork, seek, step } from "@arcane/runtime/sim";
import type { Recorder, StepResult } from "@arcane/runtime/sim";

const options = { checkpointEvery: 60 };              // seek plays at most 59 ticks
let live = createRecorder(runner, { seed: 1 }, options);
const branches = new Map<string, Recorder<typeof runner>>([["main", live]]);

function commit(result: StepResult<typeof runner>): void {
  live.record(result);
  for (const event of result.events) playSoundFor(event);   // the only place that makes noise
}
// Draw live.world. Give agents world: () => live.world.

const recording = live.recording();
seek(runner, recording, 200).state;                   // look at tick 200. Nothing else happens

live = createRecorder(runner, fork(runner, recording, 200, "jump early"), options);
branches.set("jump early", live);                     // play on from tick 200

live = branches.get("main")!;                         // back, exactly as it was
branches.delete("jump early");                        // forget the branch
```

- **Seeking is silent.** It returns a world and no events, so no sound plays twice. This works because rules only emit events. A rule that calls `playSound`, `shakeCamera`, `spawnBurst`, `saves.save` or something like them throws.
- `encodeRecording(live.recording())` of a branch is complete. It holds the world where it began and `start.lineage`, the forks that led to it.
- Both throw, and change nothing, for a tick that is not in the recording or was dropped, for rules with another `revision` or another result, and while a native physics world exists.
- Give each branch its own ticker, and register the agent again after a switch if it should `rewind` to the start of that branch.

To try another rule from a tick you already played, use `compareBranches` from `@arcane/runtime/testing`. It plays both versions with the same inputs, or lets a scripted player react to each, and names the first tick and field that differ and the rule that changed it. Give `registerAgent` a `createBranchSession`, and an agent can compare rules in the running game while you take over either branch. Your run waits, and its save files cannot be written meanwhile.

## Describe a game

`describeGame` lists the actions, the rules in the order they run, the events, and who reads and writes each field. Give it recordings to play and the functions that the screen uses.

```typescript
import { describeGame } from "@arcane/runtime/sim";

const manifest = describeGame(skirmish, {
  runs: { win: { recording: recorder.recording(), test: "src/game.test.ts" } },
  views: { hud: hudText },                       // or a list: ["state.hero.hp"]
});

manifest.paths.find(({ path }) => path === "state.goblin.hp")?.writers;
// [{ by: "action:attack", basis: "observed", runs: ["win"] }]
manifest.problems;   // for example two reactions that write one field without an `after`
manifest.unknown;    // rules that never ran, and rules that could not be followed
```

- **Observed is not complete.** It covers the given runs. A writer that is missing may only need another run.
- `whole: true` on a reader means that it copied the object, so any field in it may matter.
- A new rule appears once it is registered in `defineGame`. There is no second list to keep.

## Find who changes a field

```bash
arcane explain goblin.hp --writers
arcane impact goblin.hp            # who depends on it
```

Give `registerAgent` what the answers come from:

```typescript
registerAgent({
  game: skirmish, world: () => recorder.world, commit,
  recording: () => recorder.recording(),   // for "why did it change?" in the live game
  restore: (world) => { recorder = createRecorder(skirmish, { world }); },   // after an edit. Declare it with `let`
  draw: (state) => renderWorld(state, 800, 600),   // the function of your frame. Shows which fields reach the screen
});
```

The rules are seen at work in random games, which are played for the first question and take a second or two. An action whose arguments are open, such as `"int"`, needs `choices` for that. What the games do not reach is reported as unknown. If that is something important, such as a lock that needs a trick, give runs of your own instead:

```typescript
  evidence: () => ({ runs: { win: { recording: winningRun(), test: "src/game.test.ts" } } }),
```

They are the runs and views of [`describeGame`](#describe-a-game). `impact` then also names their tests. `arcane explain` and the MCP tools `understand`, `explain` and `impact` answer the same in a running game.

The answers cover only what was played. To find every place, also those that no run reached, [search](simulation.md#change-a-rule).

## Find out why a field changed

`explainChange` plays one tick of a recording again and names every rule that changed a field, in order.

```typescript
import { createTracer, explainChange } from "@arcane/runtime/sim";

const why = explainChange(skirmish, recorder.recording(), "state.goblin.hp", 12);
why.from; why.to;                          // the values before and after tick 12
why.writes[0].by;                          // "action:attack"
why.writes[0].causes;                      // from the action or system that began it, over events, to the writer
why.writes[0].reads;                       // what the writer looked at, such as armor, with values and lines
why.attribution;                           // "complete", "incomplete" or "unknown"
```

To ask during a live game, step it with a tracer. The results are the same as with `step`.

```typescript
const tracer = createTracer(skirmish, { fields: ["state.goblin.hp"] });
world = tracer.step(world, [{ type: "attack" }]).world;
tracer.explain("state.goblin.hp");         // its latest change. Give a tick to ask about that one
```

- **`by: null` means that no rule did it.** The world was edited between two steps, or came from a step that was not traced. `why.unknown` has the reason.
- Use plain `step` for previews. A tracer follows one game, and starts over when it gets an earlier world.
- Name the fields. Without `fields` the whole state is traced, which takes more time and memory. `[*]` is any entry of a list, as in `state.units[*].hp`.
