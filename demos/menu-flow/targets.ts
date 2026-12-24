/** The game behind the menus: click the targets before they vanish. */
import { defineGame } from "../../runtime/sim/index.ts";
import type { RuleContext } from "../../runtime/sim/index.ts";

const TICK_RATE = 60;
const TICK = 1 / TICK_RATE;

export type Target = { x: number; y: number; size: number; timer: number; maxTimer: number };
export type TargetsState = {
  width: number;
  height: number;
  score: number;
  timeLeft: number;
  targets: Target[];
  spawnTimer: number;
};

function spawnTarget({ width, height }: TargetsState, rng: RuleContext<{}>["rng"]): Target {
  const size = 30 + rng.float() * 30;
  return { x: 60 + rng.float() * (width - 120), y: 80 + rng.float() * (height - 160), size, timer: 0, maxTimer: 1.5 + rng.float() * 2 };
}

/** The target at a point. The newest is on top. */
function targetAt({ targets }: TargetsState, x: number, y: number): Target | undefined {
  return targets.filter((t) => {
    const [dx, dy] = [x - t.x, y - t.y];
    return dx * dx + dy * dy < (t.size / 2) * (t.size / 2);
  }).at(-1);
}

/** Small targets and fast clicks give more. */
const pointsFor = ({ size, timer, maxTimer }: Target): number =>
  Math.max(1, Math.floor((60 - size) / 10)) + Math.max(1, Math.floor((maxTimer - timer) * 3));

export const targets = defineGame({
  id: "menu-flow-targets",
  revision: 1,
  tickRate: TICK_RATE,
  setup: (_rng, { width, height }: { width: number; height: number }): TargetsState =>
    ({ width, height, score: 0, timeLeft: 30, targets: [], spawnTimer: 0 }),
  actions: {
    click: {
      description: "Hit the target at a point of the window",
      args: { x: "number", y: "number" },
      choices: (state) => state.targets.map(({ x, y }) => ({ x, y })),
      available: (state, { x, y }) => state.timeLeft <= 0 ? "The time is over" : targetAt(state, x, y) !== undefined || "There is no target",
      run(state, { x, y }) {
        const hit = targetAt(state, x, y)!;
        return { ...state, score: state.score + pointsFor(hit), targets: state.targets.filter((target) => target !== hit) };
      },
    },
  },
  systems: [{
    id: "time",
    run(state, { rng }) {
      const timeLeft = state.timeLeft - TICK;
      if (timeLeft <= 0) return { ...state, timeLeft: 0 };
      const targets = state.targets.map((t) => ({ ...t, timer: t.timer + TICK })).filter((t) => t.timer < t.maxTimer);
      let spawnTimer = state.spawnTimer + TICK;
      const interval = Math.max(0.4, 1.2 - state.score * 0.01);
      while (spawnTimer >= interval && targets.length < 8) {
        targets.push(spawnTarget(state, rng));
        spawnTimer -= interval;
      }
      return { ...state, timeLeft, targets, spawnTimer };
    },
  }],
});
