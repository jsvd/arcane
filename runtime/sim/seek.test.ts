import { describe, it, assert } from "../testing/harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { createSaveStore } from "../persistence/save.ts";
import { spawnBurst, spawnEmitter } from "../particles/index.ts";
import { playMusic, playSound, playSoundAt, spawnFloatingText, startScreenTransition } from "../rendering/index.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { createTASSession } from "../testing/tas.ts";
import { flashScreen, shakeCamera, tween } from "../tweening/index.ts";
import {
  createRecorder, createTicker, createWorld, decodeRecording, defineGame, encodeRecording, fork, replay, seek, step,
} from "./index.ts";
import type { ActionOf, Recorder, RecorderOptions, Recording, StepResult } from "./index.ts";

/** A dig finds 1d6 gold. The stolen die of the mole shows whether the random cursor is right. */
const mine = defineGame({
  id: "mine",
  revision: 2,
  tickRate: 10,
  events: { found: { gold: "int" }, taken: { gold: "int" } },
  setup: () => ({ gold: 0, dug: [] as number[], last: 0 }),
  actions: {
    dig: {
      description: "Dig",
      run(s, _args, ctx) {
        const gold = ctx.rng.int(1, 6);
        ctx.emit("found", { gold });
        return { ...s, gold: s.gold + gold, dug: [...s.dug, gold] };
      },
    },
    rest: { description: "Rest", run: (s) => s },
  },
  systems: [{
    id: "mole",
    run(s, ctx) {
      if (s.gold < 10) return s;
      ctx.emit("taken", { gold: 1 });
      return { ...s, gold: s.gold - 1, last: ctx.rng.int(1, 6) };
    },
  }],
});
type Mine = typeof mine;
type Action = ActionOf<Mine>;
const dig: Action[] = [{ type: "dig" }];
const rest: Action[] = [{ type: "rest" }];
/** First 1d6 rolls for seed 7, from DICE in testing/contracts.test.ts, computed outside the engine. */
const DICE = [2, 4, 3, 2, 4, 3, 4, 3, 6, 2, 4, 2, 3];

const start = { seed: 7 };
const ticks = [dig, dig, rest, dig, dig, dig, rest];
/**
 * Gold, finds, the last die of the mole and dice used after each tick. Worked out by hand: the mole
 * comes at 10 gold or more, which is first at tick 5, with 2 + 4 + 3 + 2 = 11.
 */
const ROWS: [number, number[], number, number][] = [
  [0, [], 0, 0],
  [2, [2], 0, 1],
  [6, [2, 4], 0, 2],
  [6, [2, 4], 0, 2],
  [9, [2, 4, 3], 0, 3],
  [10, [2, 4, 3, 2], 4, 5],
  [12, [2, 4, 3, 2, 3], 4, 7],
  [11, [2, 4, 3, 2, 3], 3, 8],
];

function play(recorder: Recorder<Mine>, moves: readonly (readonly Action[])[]): StepResult<Mine>[] {
  return moves.map((actions) => {
    const result = step(mine, recorder.world, actions);
    recorder.record(result);
    return result;
  });
}
function recorded(options?: RecorderOptions, moves: readonly (readonly Action[])[] = ticks): Recording<Mine> {
  const recorder = createRecorder(mine, start, options);
  play(recorder, moves);
  return recorder.recording();
}
/** Everything a world has, as text, so that two worlds can only match exactly. */
const exact = encodeSnapshot;

describe("seek", () => {
  it("gives the world of any tick, with and without checkpoints", () => {
    for (const options of [{}, { checkpointEvery: 1 }, { checkpointEvery: 3 }, { hashes: false, checkpointEvery: 4 }]) {
      const recording = recorded(options);
      ROWS.forEach(([gold, dug, last, dice], tick) => {
        const world = seek(mine, recording, tick);
        assert.deepEqual([world.tick, world.state], [tick, { gold, dug, last }]);
        // The next dig draws the next die, so the cursor is right too.
        assert.equal(step(mine, world, dig).events[0].gold, DICE[dice], `tick ${tick}`);
      });
    }
  });

  it("plays only from the nearest checkpoint", () => {
    const recording = recorded({ checkpointEvery: 3 });
    let steps = 0;
    const counting = { ...mine, systems: [...mine.systems!, { id: "count", run: (s: any) => (steps++, s) }] } as Mine;
    const cost = (tick: number) => {
      steps = 0;
      seek(counting, recording, tick);
      return steps;
    };
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(cost), [0, 1, 2, 0, 1, 2, 0, 1]);
  });

  it("works on an empty recording, and on one that starts from a world", () => {
    const empty = recorded({}, []);
    assert.deepEqual(seek(mine, empty, 0), createWorld(mine, start));
    assert.throws(() => seek(mine, empty, 1), /Cannot go to tick 1. This recording covers ticks 0 to 0/);
    const later = createRecorder(mine, { world: seek(mine, recorded(), 3) });
    play(later, ticks.slice(3));
    assert.equal(exact(seek(mine, later.recording(), 6)), exact(seek(mine, recorded(), 6)));
    assert.throws(() => seek(mine, later.recording(), 2), /Cannot go to tick 2. This recording covers ticks 3 to 7/);
  });

  it("refuses a tick outside the recording", () => {
    for (const tick of [8, -1, 1.5, NaN]) {
      assert.throws(() => seek(mine, recorded(), tick), /Cannot go to tick .*covers ticks 0 to 7/);
    }
  });

  it("says when a tick has expired, and how to keep it", () => {
    const recording = recorded({ keep: 3 });
    assert.deepEqual(recording.missing, { from: 1, to: 4 });
    assert.equal(seek(mine, recording, 4).state.gold, 9);
    assert.throws(() => seek(mine, recording, 3),
      /Cannot go to tick 3. This recording covers ticks 4 to 7. Ticks 1 to 4 were dropped. Record with keep: "all"/);
    assert.throws(() => fork(mine, recording, 3, "late"), /Cannot go to tick 3/);
  });

  it("refuses other rules, also when nobody raised the revision", () => {
    const recording = recorded({ checkpointEvery: 4 });
    assert.throws(() => seek({ ...mine, revision: 3 }, recording, 2), /from "mine" revision 2, but the game is at revision 3/);
    assert.throws(() => fork({ ...mine, id: "cave" }, recording, 2, "a"), /from "mine" revision 2, not from "cave"/);
    const generous = {
      ...mine, systems: [{ id: "mole", run: (s: any) => (s.dug.length === 4 ? { ...s, gold: s.gold + 1 } : s) }],
    } as Mine;
    assert.throws(() => seek(generous, recording, 6),
      /Cannot go to tick 6: these rules no longer play the recording the same. Tick 5: the world differs/);
    // Tick 3 comes before the changed rule matters, and tick 4 is a checkpoint.
    assert.equal(seek(generous, recording, 3).state.gold, 6);
    assert.equal(seek(generous, recording, 4).state.gold, 9);
  });

  it("says so when a rule plays differently each time", () => {
    let calls = 0;
    const fickle = { ...mine, systems: [{ id: "mole", run: (s: any) => (++calls === 2 ? { ...s, last: 9 } : s) }] } as Mine;
    assert.throws(() => seek(fickle, recorded(), 3), /They do not play it the same twice/);
  });

  it("refuses a checkpoint that was edited", () => {
    const recording = recorded({ checkpointEvery: 4 });
    const checkpoints = recording.checkpoints!.map((world) => ({ ...world, state: { ...world.state, gold: 999 } }));
    assert.throws(() => seek(mine, { ...recording, checkpoints }, 5), /Tick 4: the world differs/);
  });
});

describe("fork", () => {
  it("gives each branch its own future, and leaves the parent as it was", () => {
    const parent = createRecorder(mine, start, { checkpointEvery: 4 });
    play(parent, ticks);
    const [text, paused] = [encodeRecording(parent.recording()), parent.world];

    // Tick 2 is not a checkpoint. The next recorded action there is a rest.
    const left = createRecorder(mine, fork(mine, parent.recording(), 2, "left"));
    const right = createRecorder(mine, fork(mine, parent.recording(), 2, "right"));
    assert.equal(exact(left.world), exact(right.world));
    play(left, [dig, dig]);
    play(right, [rest, rest, rest]);
    assert.deepEqual([left.world.tick, left.world.state.dug], [4, [2, 4, 3, 2]]);
    assert.deepEqual([right.world.tick, right.world.state.dug], [5, [2, 4]]);

    assert.equal(parent.world, paused);
    assert.equal(encodeRecording(parent.recording()), text);
    const again = seek(mine, parent.recording(), 2);
    assert.deepEqual(parent.recording().ticks[again.tick], rest);
    const live = createRecorder(mine, { world: again });
    play(live, ticks.slice(2));
    assert.equal(exact(live.world), exact(paused));
  });

  it("can start at the first tick, the last one and in an empty recording", () => {
    const recording = recorded();
    for (const [from, tick] of [[recording, 0], [recording, 7], [recorded({}, []), 0]] as const) {
      const branch = createRecorder(mine, fork(mine, from, tick, "b"));
      play(branch, [dig]);
      assert.deepEqual(branch.world.state.dug.at(-1), DICE[ROWS[tick][3]]);
    }
  });

  it("writes down where each branch comes from", () => {
    const parent = recorded();
    const a = createRecorder(mine, fork(mine, parent, 2, "a"));
    play(a, [dig, dig]);
    const b = createRecorder(mine, fork(mine, a.recording(), 3, "b"), { keep: 1 });
    play(b, [rest, rest, rest, rest]);
    const { start: from, missing } = b.recording();
    // The hashes are those of the parents, so a branch can be matched with the run it came from.
    assert.deepEqual("lineage" in from && from.lineage,
      [{ name: "a", tick: 2, world: parent.hashes![2] }, { name: "b", tick: 3, world: a.recording().hashes![1] }]);
    assert.deepEqual(missing, { from: 4, to: b.first });
    assert.deepEqual(decodeRecording(encodeRecording(b.recording())), b.recording());
  });

  it("makes branches that outlive the one they came from", () => {
    const branches = new Map<string, Recorder<Mine>>();
    branches.set("main", createRecorder(mine, start));
    play(branches.get("main")!, ticks);
    branches.set("a", createRecorder(mine, fork(mine, branches.get("main")!.recording(), 2, "a")));
    play(branches.get("a")!, [dig, dig]);
    branches.set("b", createRecorder(mine, fork(mine, branches.get("a")!.recording(), 3, "b")));
    const main = encodeRecording(branches.get("main")!.recording());
    branches.delete("a");
    play(branches.get("b")!, [dig]);
    assert.deepEqual(branches.get("b")!.world.state.dug, [2, 4, 3, 2]);
    assert.equal(replay(mine, branches.get("b")!.recording()).divergence, null);
    assert.equal(encodeRecording(branches.get("main")!.recording()), main);
  });

  it("starts a session too, and its text is all that a fresh process needs", () => {
    const session = createTASSession(mine, fork(mine, recorded(), 4, "try"));
    session.play([dig, rest]);
    const text = encodeRecording(session.recording());
    const { world, checked, divergence } = replay(mine, decodeRecording<Mine>(text));
    assert.deepEqual([checked, divergence], [3, null]);
    assert.equal(exact(world), exact(session.world));
  });

  it("needs a name, and refuses a damaged lineage", () => {
    assert.throws(() => fork(mine, recorded(), 2, ""), /A branch needs a name/);
    const branch = createRecorder(mine, fork(mine, recorded(), 2, "a")).recording();
    for (const lineage of ["a", [{ name: "a" }], [{ name: "a", tick: 3, world: "" }]]) {
      assert.throws(() => replay(mine, { ...branch, start: { ...branch.start, lineage } } as Recording<Mine>),
        /start.lineage must list the name, tick and world of each fork, up to tick 2/);
    }
  });
});

describe("a live game that goes back", () => {
  /** The pattern of the guide: one recorder is live, and effects come from the results it is given. */
  function liveGame() {
    const heard: string[] = [];
    let live = createRecorder(mine, start, { checkpointEvery: 3 });
    const commit = (result: StepResult<Mine>) => {
      live.record(result);
      for (const { type, gold } of result.events) heard.push(`${type} ${gold}`);
    };
    return { heard, commit, live: () => live, use: (next: Recorder<Mine>) => { live = next; } };
  }

  it("plays each sound once, however often it seeks, forks and switches", () => {
    const game = liveGame();
    for (const actions of ticks.slice(0, 5)) game.commit(step(mine, game.live().world, actions));
    const heard = ["found 2", "found 4", "found 3", "found 2", "taken 1"];
    assert.deepEqual(game.heard, heard);

    const main = game.live();
    for (const tick of [0, 1, 4, 5]) seek(mine, main.recording(), tick);
    game.use(createRecorder(mine, fork(mine, main.recording(), 4, "other")));
    assert.deepEqual(game.heard, heard);
    game.commit(step(mine, game.live().world, dig));
    assert.deepEqual(game.heard, [...heard, "found 2", "taken 1"]);

    // The same die as in the run of the table: tick 6 finds 3.
    game.use(main);
    game.commit(step(mine, game.live().world, dig));
    assert.deepEqual(game.heard.slice(-2), ["found 3", "taken 1"]);
    assert.deepEqual(game.live().world.state, { gold: ROWS[6][0], dug: ROWS[6][1], last: ROWS[6][2] });
  });

  it("shows agents the branch that is live", () => {
    const game = liveGame();
    const agent = registerAgent({ game: mine, world: () => game.live().world, commit: game.commit });
    agent.executeAction("dig");
    const main = game.live();
    game.use(createRecorder(mine, fork(mine, main.recording(), 0, "agent")));
    agent.executeAction("rest");
    assert.equal(agent.getState().gold, 0);
    game.use(main);
    assert.equal(agent.getState().gold, 2);
    assert.equal(main.world.tick, 1);
  });

  it("leaves the queued key press of a paused game to that game", () => {
    const ticker = createTicker(mine);
    const main = createRecorder(mine, start);
    const advance = (dt: number) => ticker.advance(dt, (once) => { play(main, [once]); });
    advance(0.1);
    ticker.queue(dig[0]);
    advance(0.05);
    ticker.pause();
    const branch = createRecorder(mine, fork(mine, main.recording(), 1, "b"));
    play(branch, [rest, rest]);
    assert.deepEqual([ticker.fraction, main.world.tick], [0.5, 1]);
    ticker.resume();
    advance(0.05);
    assert.deepEqual(main.recording().ticks, [[], dig]);
  });
});

describe("effects inside a rule", () => {
  it("are refused, because they would repeat on every seek", () => {
    const saves = createSaveStore({ version: 1 });
    const calls: [string, () => unknown][] = [
      ["playSound", () => playSound(1)],
      ["playSound", () => playMusic("song.ogg")],
      ["playSoundAt", () => playSoundAt(1, { x: 0, y: 0 })],
      ["save", () => saves.save({ hp: 1 })],
      ["remove", () => saves.remove()],
      ["spawnBurst", () => spawnBurst(0, 0)],
      ["spawnEmitter", () => spawnEmitter({} as never)],
      ["shakeCamera", () => shakeCamera(1, 1)],
      ["flashScreen", () => flashScreen(1, 1, 1, 1)],
      ["startScreenTransition", () => startScreenTransition("fade", 1)],
      ["spawnFloatingText", () => spawnFloatingText(0, 0, "-1")],
      ["tween", () => tween({ x: 0 }, { x: 1 }, 1)],
    ];
    for (const [name, call] of calls) {
      const loud = defineGame({ id: "loud", revision: 1, setup: () => ({}), actions: {}, systems: [{ id: "s", run: (s) => (call(), s) }] });
      assert.throws(() => step(loud, createWorld(loud, { seed: 1 }), []),
        new RegExp(`System "s" failed: ${name}\\(\\) cannot be used in a rule\\. .*every replay, seek and preview.*Emit an event`));
    }
    assert.equal(saves.has(), false);
    assert.deepEqual(saves.save({ hp: 1 }), { ok: true });
  });
});
