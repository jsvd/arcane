/**
 * Two heads and a ball. The rules for one tick, for a game on two computers: everything is in `Match`, and nothing here uses
 * Math.sin or Math.hypot, whose last digit can differ between browsers.
 */
export const FIELD = { w: 960, h: 540, ground: 460, goal: { deep: 54, high: 190 } };
export const HEAD = 40, BALL = 24, GOALS = 5;

export type Press = { right: -1 | 0 | 1; jump: boolean; kick: boolean };
export const IDLE: Press = { right: 0, jump: false, kick: false };

type Moving = { x: number; y: number; vx: number; vy: number };
export type Match = {
  players: (Moving & { score: number; /** Ticks that the foot is still out. */ foot: number })[];
  ball: Moving;
  /** Ticks until the next kick-off, or until a new match when somebody has won. */
  pause: number;
  /** Who scored last, or -1. */
  scored: number;
  /** Counts hits of the ball, for sounds. */
  hits: number;
};

export function newMatch(): Match {
  return { players: [player(240), player(720)], ball: { x: 480, y: 160, vx: 0, vy: 0 }, pause: 60, scored: -1, hits: 0 };
}
const player = (x: number, score = 0) => ({ x, y: FIELD.ground - HEAD, vx: 0, vy: 0, score, foot: 0 });

export function step(match: Match, inputs: readonly Press[]): void {
  const { players, ball } = match;
  if (match.pause > 0) {
    match.pause--;
    if (match.pause === 0 && match.scored >= 0) {
      const over = players.some(({ score }) => score >= GOALS);
      players.forEach(({ score }, i) => { players[i] = player(i ? 720 : 240, over ? 0 : score); });
      match.ball = { x: 480, y: 160, vx: match.scored ? -2 : 2, vy: 0 };
      match.scored = -1;
    }
    return;
  }

  players.forEach((one, i) => {
    const { right, jump, kick } = inputs[i];
    one.vx = one.vx * 0.8 + right * 1.5;
    if (jump && one.y >= FIELD.ground - HEAD) one.vy = -14;
    one.vy += 0.75;
    one.x = Math.min(FIELD.w - HEAD, Math.max(HEAD, one.x + one.vx));
    one.y += one.vy;
    if (one.y > FIELD.ground - HEAD) {
      one.y = FIELD.ground - HEAD;
      one.vy = 0;
    }
    if (one.foot > 0) one.foot--;
    else if (kick) one.foot = 14;
  });
  const [a, b] = players;
  const apart = b.x - a.x;
  if (Math.abs(apart) < 2 * HEAD && Math.abs(a.y - b.y) < 2 * HEAD) {
    const push = (2 * HEAD - Math.abs(apart)) / 2 * (apart < 0 ? -1 : 1);
    a.x -= push;
    b.x += push;
  }

  ball.vy += 0.4;
  ball.vx *= 0.995;
  ball.x += ball.vx;
  ball.y += ball.vy;
  players.forEach((one, i) => {
    hit(match, one.x, one.y, HEAD, one.vx, one.vy, 1);
    // The foot points to the goal of the other one
    if (one.foot > 6) hit(match, one.x + (i ? -34 : 34), one.y + 22, 20, i ? -13 : 13, -9, 1.2);
  });
  if (ball.y > FIELD.ground - BALL) {
    ball.y = FIELD.ground - BALL;
    ball.vy *= -0.72;
    if (ball.vy > -1) ball.vy = 0;
  }
  if (ball.y < BALL) {
    ball.y = BALL;
    ball.vy = Math.abs(ball.vy);
  }
  const inGoal = ball.y > FIELD.ground - FIELD.goal.high;
  if (ball.x < BALL || ball.x > FIELD.w - BALL) {
    ball.x = Math.min(FIELD.w - BALL, Math.max(BALL, ball.x));
    ball.vx *= -0.8;
  }
  const { deep } = FIELD.goal;
  if (inGoal && (ball.x < deep || ball.x > FIELD.w - deep)) {
    match.scored = ball.x < deep ? 1 : 0;
    players[match.scored].score++;
    match.pause = players[match.scored].score >= GOALS ? 240 : 100;
  }
}

/** The ball bounces off something round that moves. */
function hit(match: Match, x: number, y: number, radius: number, vx: number, vy: number, bounce: number): void {
  const { ball } = match;
  const [dx, dy] = [ball.x - x, ball.y - y];
  const far = Math.sqrt(dx * dx + dy * dy);
  if (far >= radius + BALL || far === 0) return;
  const [nx, ny] = [dx / far, dy / far];
  ball.x = x + nx * (radius + BALL);
  ball.y = y + ny * (radius + BALL);
  const toward = (ball.vx - vx) * nx + (ball.vy - vy) * ny;
  if (toward >= 0) return;
  ball.vx -= (1 + bounce) * toward * nx * 0.75;
  ball.vy -= (1 + bounce) * toward * ny * 0.75;
  const fast = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
  if (fast > 22) {
    ball.vx *= 22 / fast;
    ball.vy *= 22 / fast;
  }
  match.hits++;
}
