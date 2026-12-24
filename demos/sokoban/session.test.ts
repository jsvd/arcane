import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { decodeRecording, defineGame, encodeRecording, replay } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { createTASSession } from "../../runtime/testing/tas.ts";
import { parseLevel, sokoban } from "./sokoban.ts";
import type { SokobanState } from "./sokoban.ts";

type Move = ActionOf<typeof sokoban>;
const go = (direction: Move["direction"]): Move[] => [{ type: "move", direction }];
const moves = (["up", "down", "left", "right"] as const).map(go);

/** The box must go right twice. The player has to walk around it first. */
const level = `#######
#     #
# $@. #
#     #
#######`;
const start = { seed: 1, options: { level } };
const session = () => createTASSession(sokoban, start);
const at = ({ state }: ReturnType<typeof session>) => [state.player.x, state.player.y];

describe("a session on a game", () => {
  it("steps with the game's own actions, and says why one is refused", () => {
    const play = session();
    assert.deepEqual(play.state, parseLevel(level));
    assert.equal(play.step(go("up")).rejected.length, 0);
    assert.equal(play.step(go("up")).rejected[0].reason, "A wall is in the way");
    assert.deepEqual([play.world.tick, ...at(play)], [1, 3, 1]);
    play.play([go("left"), go("left")]);
    assert.deepEqual([play.world.tick, ...at(play)], [3, 1, 1]);
    assert.deepEqual(play.recording().ticks, [go("up"), go("left"), go("left")]);
  });

  it("goes back to a named world, and forgets what came after it", () => {
    const play = session();
    play.step(go("up"));
    play.save("top");
    play.play([go("left"), go("left")]);
    play.save("corner");
    play.load("top");
    assert.deepEqual([play.world.tick, ...at(play)], [1, 3, 1]);
    play.step(go("right"));
    assert.deepEqual(play.recording().ticks, [go("up"), go("right")]);
    // "corner" was reached on another way. The recording must tell that one.
    play.load("corner");
    assert.deepEqual(play.recording().ticks, [go("up"), go("left"), go("left")]);
    assert.equal(replay(sokoban, play.recording()).divergence, null);
    assert.throws(() => play.load("cellar"), /No checkpoint "cellar". Known: top, corner/);
  });

  it("branches without changing the parent", () => {
    const play = session();
    play.step(go("up"));
    const moved = play.branch((branch) => {
      branch.step(go("left"));
      const inner = branch.branch((nested) => at({ ...nested, state: nested.play([go("left")]).state }));
      assert.deepEqual(inner, [1, 1]);
      // A branch is a run of its own. Its recording starts from the world where it began.
      const { world, divergence } = replay(sokoban, decodeRecording<typeof sokoban>(encodeRecording(branch.recording())));
      assert.equal(divergence, null);
      assert.deepEqual(world, branch.world);
      return at(branch);
    });
    assert.deepEqual(moved, [2, 1]);
    assert.deepEqual([play.world.tick, ...at(play)], [1, 3, 1]);
    assert.deepEqual(play.recording().ticks, [go("up")]);
  });

  it("finds a shortest solution, plays it, and keeps it as a recording", () => {
    const play = session();
    // Up, left, left, down to get behind the box, then two pushes.
    const search = { goal: (s: typeof play.state) => s.won, moves };
    assert.equal(play.findActions({ ...search, maxTicks: 5 }).status, "not-within-ticks");
    const solution = play.findActions({ ...search, maxTicks: 10 });
    assert.equal(solution.status, "found");
    if (solution.status !== "found") return;
    assert.equal(solution.ticks.length, 6);
    assert.equal(play.world.tick, 0);
    play.play(solution.ticks);
    assert.equal(play.state.won, true);
    const { world, divergence } = replay(sokoban, decodeRecording<typeof sokoban>(encodeRecording(play.recording())));
    assert.equal(divergence, null);
    assert.equal(world.state.won, true);
    assert.equal(play.step(go("left")).rejected[0].reason, "The level is solved");
  });

  it("has a dead end one step from the start, once the move counter is out of the way", () => {
    const goal = (state: SokobanState) => state.won;
    // The counter makes every state new, so there is no end to the level as it is.
    assert.equal(checkReachableStates(sokoban, { ...start, goal, maxStates: 500 }).explored.frontier > 0, true);
    const uncounted = defineGame({ ...sokoban, systems: [{ id: "forget-moves", run: (s) => ({ ...s, moves: 0 }) }] });
    const report = checkReachableStates(uncounted, { ...start, goal });
    assert.equal(report.explored.frontier, 0);
    const [reachable, stays] = report.results.slice(-2);
    assert.equal(reachable.witness?.ticks.length, 6);
    // Against the left wall, nobody can get behind the box again.
    assert.deepEqual([stays.verdict, stays.counterexample?.recording.ticks, stays.counterexample?.actions], ["failed", [], go("left")]);
  });
});
