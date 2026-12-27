import { describe, it, assert } from "../testing/harness.ts";
import { createSession } from "./session.ts";
import type { Packet, Session, SessionOptions } from "./session.ts";

type Press = { right: number; jump: boolean };
type Body = { x: number; y: number; vy: number; score: number };
type World = { bodies: Body[]; ball: number; seed: number };
const IDLE: Press = { right: 0, jump: false };
const START: World = { bodies: [{ x: 0, y: 0, vy: 0, score: 0 }, { x: 70, y: 0, vy: 0, score: 0 }], ball: 50, seed: 7 };

/** Rules where everything depends on everything before it, so that a mistake never goes away. */
function step(world: World, inputs: readonly Press[]): void {
  inputs.forEach((input, i) => {
    const body = world.bodies[i];
    body.x = Math.max(0, Math.min(100, body.x + input.right * 3));
    if (input.jump && body.y === 0) body.vy = 9;
    body.y = Math.max(0, body.y + body.vy);
    body.vy = body.y > 0 ? body.vy - 1 : 0;
    if (Math.abs(body.x - world.ball) < 6) {
      body.score++;
      world.seed = (world.seed * 48271) % 2147483647;
      world.ball = world.seed % 100;
    }
  });
}

const options = (me: number, more: Partial<SessionOptions<World, Press>> = {}): SessionOptions<World, Press> =>
  ({ step, start: START, players: 2, me, idle: IDLE, guess: (last) => ({ ...last, jump: false }), ...more });

/** What somebody presses, and nobody else can know: other keys every few ticks. */
function hands(seed: number) {
  let now = IDLE;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return () => {
    if (next() < 0.15) now = { right: Math.floor(next() * 3) - 1, jump: false };
    return { ...now, jump: next() < 0.05 };
  };
}

/** Two sessions and a wire that is slow, loses packets and mixes them up. Ends with a time without presses. */
function playTogether(a: Session<World, Press>, b: Session<World, Press>, ticks: number, wire: { slow: number; varies?: number; loses?: number; every?: number; bSpeed?: number }) {
  const { slow, varies = 0, loses = 0, every = 1, bSpeed = 1 } = wire;
  let seed = 99;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const both = [a, b];
  const press = [hands(11), hands(22)];
  const under: { at: number; to: number; text: string }[] = [];
  let turn = 0;
  for (let time = 0; time < ticks + 200; time++) {
    for (const letter of under.filter(({ at }) => at <= time)) {
      under.splice(under.indexOf(letter), 1);
      const { packet, correction } = JSON.parse(letter.text);
      if (packet) both[letter.to].receive(1 - letter.to, packet);
      if (correction) both[letter.to].correct(correction);
    }
    turn += bSpeed;
    a.advance(time < ticks ? press[0]() : IDLE);
    for (; turn >= 1; turn--) b.advance(time < ticks ? press[1]() : IDLE);
    if (time % every) continue;
    both.forEach((one, me) => {
      const at = time + 1 + slow + Math.floor(random() * varies);
      if (random() >= loses) under.push({ at, to: 1 - me, text: JSON.stringify({ packet: one.packet(1 - me) }) });
      const correction = one.correction(1 - me);
      if (correction) under.push({ at, to: 1 - me, text: JSON.stringify({ correction }) });
    });
  }
}

/** The game as both would play it at one computer. */
function truth(a: Session<World, Press>, b: Session<World, Press>, until: number): World {
  const world = JSON.parse(JSON.stringify(START)) as World;
  const inputs = [everything.get(a)!, everything.get(b)!];
  for (let tick = 0; tick < until; tick++) step(world, inputs.map((own) => own[tick]));
  return world;
}
const everything = new Map<Session<World, Press>, Press[]>();

/** A session that remembers with which presses each tick was played in the end. */
function remembering(me: number, more: Partial<SessionOptions<World, Press>> = {}): Session<World, Press> {
  const own: Press[] = [];
  const session = createSession(options(me, { ...more, step: (world, inputs, tick) => { own[tick] = inputs[me]; (more.step ?? step)(world, inputs, tick); } }));
  everything.set(session, own);
  return session;
}

describe("a game on two computers", () => {
  const cases = {
    "at once": { slow: 0 },
    "with 100 ms on the way": { slow: 6 },
    "with a wire that loses a third and mixes up the rest": { slow: 4, varies: 6, loses: 0.33 },
    "with 20 packets a second": { slow: 5, every: 3 },
    "with a computer that is 3 % too fast": { slow: 4, bSpeed: 1.03 },
  };
  for (const [name, wire] of Object.entries(cases)) {
    it(`is the same for both ${name}`, () => {
      const [a, b] = [remembering(0), remembering(1)];
      playTogether(a, b, 3000, wire);
      const settled = Math.min(a.settled, b.settled);
      assert.ok(settled > 2900, `both went on: ${a.settled}, ${b.settled}`);
      // Nothing was pressed for so long that both stand still, whatever the tick is
      assert.deepEqual(a.state, b.state);
      assert.deepEqual(a.state, truth(a, b, settled), "as at one computer");
      assert.ok(a.state.bodies[0].score > 5 && a.state.bodies[1].score > 5, "something happened");
      assert.deepEqual([a.stats.corrected, b.stats.corrected], [0, 0]);
    });
  }

  it("does not wait for the others, and stands still only if they are silent for long", () => {
    const a = createSession(options(0, { patience: 10 }));
    const ran = Array.from({ length: 30 }, () => a.advance({ right: 1, jump: false }));
    assert.equal(ran.filter(Boolean).length, 12); // The first two ticks are idle for everybody
    assert.equal(a.state.bodies[0].x, 30);
    assert.deepEqual([a.settled, a.stats.waited], [2, 18]);
  });

  it("goes back when a guess was wrong", () => {
    const [a, b] = [createSession(options(0)), createSession(options(1))];
    for (let i = 0; i < 8; i++) {
      a.advance(IDLE);
      b.advance({ right: 1, jump: false });
    }
    assert.equal(a.state.bodies[1].x, 70);
    a.receive(1, b.packet(0));
    a.advance(IDLE);
    assert.equal(a.state.bodies[1].x, 70 + 7 * 3); // As if it had known. The last of them is a guess, and right
    assert.deepEqual([a.stats.rollbacks, a.stats.replayed], [1, 6]);
  });

  it("corrects a game that went another way, as another browser can do in the last digit", () => {
    // The second computer calculates one tick differently, and later another one
    const odd = (world: World, inputs: readonly Press[], tick: number) => {
      step(world, inputs);
      if (tick === 500 || tick === 1700) world.bodies[0].score += 1e-9;
    };
    const [a, b] = [remembering(0), remembering(1, { step: odd })];
    playTogether(a, b, 2500, { slow: 5, varies: 3, loses: 0.1 });
    assert.deepEqual(a.state, b.state);
    assert.ok(b.stats.corrected >= 2 && b.stats.corrected < 12, `${b.stats.corrected}`);
    assert.equal(a.stats.corrected, 0);
  });

  it("goes on when the other one has gone", () => {
    const [a, b] = [createSession(options(0)), createSession(options(1))];
    playTogether(a, b, 50, { slow: 2 });
    a.drop(1);
    const from = a.tick;
    for (let i = 0; i < 100; i++) assert.ok(a.advance({ right: 1, jump: false }));
    assert.deepEqual([a.tick, a.settled], [from + 100, from + 100]);
  });

  it("leaves out packets that make no sense", () => {
    const a = createSession(options(0));
    const good: Packet<Press> = { from: 2, inputs: [IDLE], has: 2, lead: 0 };
    for (const bad of [null, "x", 5, {}, { ...good, from: -1 }, { ...good, inputs: "no" }, { ...good, has: 1.5 }, { ...good, inputs: Array(41).fill(IDLE) }, { ...good, check: [1] }]) a.receive(1, bad);
    a.receive(0, good); // Nobody else is player 0
    a.receive(7, good);
    a.receive(1, { ...good, from: 5 }); // Something before it is missing
    a.advance(IDLE);
    assert.equal(a.packet(1).has, 2);
    a.receive(1, { ...good, has: 1e9 });
    assert.deepEqual([a.packet(1).has, a.packet(1).from], [3, 3]);
  });
});
