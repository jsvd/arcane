import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createRecorder, createWorld, defineGame, replay, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { checkLine, lineOverlay, traceSegment } from "../../runtime/spatial/index.ts";
import type { LineCheck, Point3, Volume } from "../../runtime/spatial/index.ts";
import { ruin, RUIN_VIEW } from "./ruin.ts";

// Expected values are worked out by hand. The upper floor is 16 thick, from z = 176 to 192. It has a hole
// over tile (3, 3), x and y from 192 to 256. The low wall is x = 128 to 144, y = 64 to 192 and 48 high.
const at = (x: number, y: number, z: number): Point3 => ({ x, y, z });
const bat: Volume = { id: "bat", area: { x0: 208, y0: 208, x1: 240, y1: 240 }, bottom: 120, top: 152 };
const glass: Volume = { id: "glass", area: { x0: 60, y0: 0, x1: 64, y1: 320 }, bottom: 0, top: 176, passes: ["sight"] };
const all = [...ruin.solids, bat, glass];

describe("lines through the ruin", () => {
  type Expected = null | [id: string, at: Point3, normal: Point3 | null];
  const [UP, DOWN, WEST, NORTH] = [at(0, 0, 1), at(0, 0, -1), at(-1, 0, 0), at(0, -1, 0)];
  const cases: [string, Point3, Point3, Expected][] = [
    ["straight down through the opening, past the bat", at(200, 200, 240), at(200, 200, 8), null],
    ["through the opening at a slant, touching its edge", at(160, 200, 240), at(288, 200, 48), null],
    ["the same, one unit to the west, into the terrace", at(159, 200, 240), at(287, 200, 48), ["upper", at(191, 200, 192), UP]],
    ["down into the intact terrace", at(96, 96, 240), at(96, 96, 8), ["upper", at(96, 96, 192), UP]],
    ["up into the terrace from below", at(96, 96, 40), at(96, 96, 240), ["upper", at(96, 96, 176), DOWN]],
    // It leaves the opening at its corner. The stairwell is open to the east, so only the south side is a wall.
    ["through the opening and into its south side", at(200, 200, 240), at(296, 296, 144), ["upper", at(256, 256, 184), NORTH]],
    ["down to the terrace, but not into it", at(96, 96, 240), at(150, 96, 192), null],
    ["over the low wall", at(80, 96, 60), at(208, 96, 60), null],
    ["along the top of the low wall", at(80, 96, 48), at(208, 96, 48), null],
    ["one unit lower, into the low wall", at(80, 96, 47), at(208, 96, 47), ["low-wall", at(128, 96, 47), WEST]],
    ["over the edge of the low wall, down onto its top", at(80, 96, 73), at(176, 96, 25), ["low-wall", at(130, 96, 48), UP]],
    ["past the end of the low wall", at(80, 192, 10), at(208, 192, 10), null],
    ["at the bat", at(224, 32, 136), at(224, 300, 136), ["bat", at(224, 208, 136), NORTH]],
    ["just over the bat", at(224, 32, 152), at(224, 300, 152), null],
    ["just under the bat", at(224, 32, 119), at(224, 300, 119), null],
    ["past the east side of the bat", at(240, 32, 136), at(240, 300, 136), null],
  ];
  for (const [name, from, to, expected] of cases) {
    it(name, () => {
      const { blocker } = checkLine(all, from, to, "projectile");
      assert.deepEqual(blocker && [blocker.id, blocker.at, blocker.normal], expected);
    });
  }

  it("sees through glass that stops an arrow", () => {
    const [from, to] = [at(20, 100, 50), at(120, 100, 50)];
    const sight = checkLine(all, from, to, "sight");
    const arrow = checkLine(all, from, to, "projectile");
    assert.equal(sight.blocker, null);
    assert.deepEqual(sight.passed.map(({ id, at }) => [id, at]), [["glass", at(60, 100, 50)]]);
    assert.equal(arrow.blocker?.id, "glass");
    // Both met the same geometry.
    assert.deepEqual(traceSegment(all, from, to).map(({ volume }) => volume.id), ["glass"]);
  });
});

describe("shots in a game", () => {
  const game = defineGame({
    id: "ruin-shots", revision: 1, turnBased: true,
    events: { shot: { hit: "string", reason: "string" } },
    setup: () => ({ space: ruin, bats: [bat], eye: at(160, 160, 240), shot: null as LineCheck | null }),
    actions: {
      shoot: {
        description: "Shoot at a point",
        args: { x: "int", y: "int", z: "int" },
        run(s, aim, ctx) {
          const shot = checkLine([...s.space.solids, ...s.bats], s.eye, at(aim.x, aim.y, aim.z), "projectile");
          ctx.emit("shot", { hit: shot.blocker?.id ?? "", reason: shot.reason });
          return { ...s, shot, bats: s.bats.filter(({ id }) => id !== shot.blocker?.id) };
        },
      },
    },
  });

  it("tells an agent and the inspector what was hit first, and why", () => {
    let world = createWorld(game, { seed: 1 });
    const agent = registerAgent({
      game, world: () => world, commit: (result: StepResult<typeof game>) => { world = result.world; },
    });
    const reason = '"upper" stops projectile at (160, 160, 192), on its top';
    const preview = agent.simulateAction("shoot", '{"x":160,"y":160,"z":8}');
    assert.equal(preview.state.shot?.reason, reason);
    assert.equal(agent.inspect("shot"), null);

    agent.executeAction("shoot", '{"x":160,"y":160,"z":8}');
    assert.equal(agent.inspect("shot.blocker.id"), "upper");
    assert.deepEqual(agent.inspect("shot.blocker.at"), at(160, 160, 192));
    assert.equal(agent.inspect("shot.reason"), reason);
    assert.deepEqual(JSON.parse(JSON.stringify(agent.inspect("shot"))), world.state.shot);

    // The overlay shows the shot that the rules resolved: 48 of 232 units free, then behind the terrace.
    const { segments, points } = lineOverlay(world.state.shot!, world.state.space.solids, RUIN_VIEW);
    const [free, behind] = segments.filter(({ role }) => role !== "edge");
    assert.deepEqual([free.role, free.from, free.to], ["clear", { x: 0, y: -56 }, { x: 0, y: -32 }]);
    assert.deepEqual([behind.role, behind.to], ["blocked", { x: 0, y: 60 }]);
    assert.deepEqual(points, [{ role: "blocker", id: "upper", x: 0, y: -32 }]);
  });

  it("hits the bat through the opening, once, also in a replay", () => {
    const recorder = createRecorder(game, { seed: 1 }, { checkpointEvery: 1 });
    // 5 units east and south for every 6 down. It is at x = 200 when it passes the terrace at z = 192.
    const shots = [1, 2].map(() => {
      const result = step(game, recorder.world, [{ type: "shoot", x: 320, y: 320, z: 48 }]);
      recorder.record(result);
      return result.world.state.shot!;
    });
    assert.deepEqual([shots[0].blocker?.id, shots[0].blocker?.at], ["bat", at(700 / 3, 700 / 3, 152)]);
    assert.equal(shots[1].reason, "Nothing stops projectile");
    assert.equal(replay(game, recorder.recording()).divergence, null);
  });
});
