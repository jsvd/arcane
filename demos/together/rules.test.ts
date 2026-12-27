import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createSession } from "../../runtime/net/index.ts";
import { FIELD, GOALS, IDLE, newMatch, step } from "./rules.ts";
import type { Match, Press } from "./rules.ts";

const run = (match: Match, ticks: number, inputs: Press[]) => {
  for (let i = 0; i < ticks; i++) step(match, inputs);
  return match;
};

describe("two heads and a ball", () => {
  it("lets a player run, jump and stay on the field", () => {
    const right = { ...IDLE, right: 1 } as Press;
    const match = run(newMatch(), 65, [right, IDLE]);
    assert.ok(match.players[0].x > 250 && match.players[1].x === 720);
    run(match, 1, [{ ...IDLE, jump: true }, IDLE]);
    assert.ok(match.players[0].y < FIELD.ground - 45);
  });

  it("counts a goal, begins again, and starts a new match after the last one", () => {
    const match = newMatch();
    for (let goal = 1; goal <= GOALS; goal++) {
      run(match, 200 - 0, [IDLE, IDLE]);
      match.pause = 0;
      Object.assign(match, { scored: -1 });
      match.players[1].x = 480;
      Object.assign(match.ball, { x: 880, y: 440, vx: 20, vy: 0 });
      run(match, 5, [IDLE, IDLE]);
      assert.deepEqual([match.players[0].score, match.scored], [goal, 0]);
    }
    run(match, 240, [IDLE, IDLE]);
    assert.deepEqual([match.players[0].score, match.scored], [0, -1]);
  });

  it("is the same on two computers, with messages 100 ms late", () => {
    const sides = [0, 1].map((me) => createSession<Match, Press>({ start: newMatch(), step, players: 2, me, idle: IDLE }));
    const late: [number, number, unknown][] = [];
    let seed = 3;
    const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const held: Press[] = [IDLE, IDLE];
    for (let now = 0; now < 2000; now++) {
      for (const [at, to, text] of late.filter(([at]) => at === now)) sides[to].receive(1 - to, JSON.parse(text as string));
      sides.forEach((side, me) => {
        if (chance() < 0.1) held[me] = { right: Math.floor(chance() * 3) - 1 as Press["right"], jump: chance() < 0.4, kick: chance() < 0.4 };
        side.advance(now > 1900 ? IDLE : held[me]);
        late.push([now + 6, 1 - me, JSON.stringify(side.packet(1 - me))]);
      });
    }
    const [a, b] = sides;
    while (a.tick > b.tick && b.advance(IDLE));
    while (b.tick > a.tick && a.advance(IDLE));
    assert.equal(a.stats.corrected + b.stats.corrected, 0);
    assert.deepEqual(a.state, b.state);
    assert.ok(a.state.hits > 5, `${a.state.hits}`);
  });
});
