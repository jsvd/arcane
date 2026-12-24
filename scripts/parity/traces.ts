// Seeded runs that Node and embedded V8 must play the same. scripts/check-parity.mjs compares them.
import { battler } from "../../demos/card-battler/card-battler.ts";
import { breakout } from "../../demos/breakout/breakout.ts";
import { encounter } from "../../demos/roguelike/encounter.ts";
import { createRoguelikeGame, movePlayer } from "../../demos/roguelike/roguelike.ts";
import type { Level } from "../../demos/roguelike/roguelike.ts";
import { sokoban } from "../../demos/sokoban/sokoban.ts";
import { cos, createRecorder, decodeRecording, defineGame, encodeRecording, replay, sin, step } from "../../runtime/sim/index.ts";
import type { ActionOf, NewWorld, ReplayResult, SimGame } from "../../runtime/sim/index.ts";
import { createRng } from "../../runtime/state/rng.ts";
import type { Rng } from "../../runtime/state/rng.ts";

const DIRECTIONS = ["up", "down", "left", "right"] as const;

/** The generated dungeon of the roguelike demo, which does not use `step` itself. */
const dungeon = defineGame({
  id: "generated-roguelike",
  revision: 1,
  turnBased: true,
  setup: (_rng, { seed }: { seed: number }): Level => {
    const { rng: _, ...level } = createRoguelikeGame(seed);
    return level;
  },
  actions: {
    move: {
      description: "Move, hit or wait",
      args: { direction: [...DIRECTIONS, "wait"] },
      available: (level, { direction }) => movePlayer(level, direction) !== level || "The way is blocked",
      run: (level, { direction }) => movePlayer(level, direction),
    },
  },
});

/**
 * Functions whose last digit ECMAScript leaves to the engine. `Math.sin` and `Math.cos` are missing,
 * because they do differ. docs/simulation.md has the numbers.
 */
const LOOSE = {
  sin, cos, tan: Math.tan, asin: (x: number) => Math.asin(sin(x)), atan: Math.atan,
  atan2: (x: number) => Math.atan2(x, 1 + x * x), exp: (x: number) => Math.exp(-Math.abs(x) / 100), log: (x: number) => Math.log(Math.abs(x) + 0.1),
  pow: (x: number) => Math.pow(Math.abs(x), 0.37), hypot: (x: number) => Math.hypot(x, 3), cbrt: Math.cbrt, tanh: Math.tanh,
};

type Numbers = {
  angle: number; ball: { x: number; y: number; vx: number; vy: number };
  root: number; ratio: number; whole: number; bits: number; loose: Record<string, number[]>;
};

/** Arithmetic that would show a different rounding. Errors stay in the state and grow. */
const numbers = defineGame({
  id: "number-stress",
  revision: 1,
  tickRate: 60,
  setup: (): Numbers => ({
    angle: 0.1, ball: { x: 0, y: 1, vx: 0.3, vy: 0 }, root: 2, ratio: 1, whole: 2 ** 53 - 1, bits: 1, loose: {},
  }),
  actions: {
    turn: { description: "Turn", args: { by: "number" }, run: (s, { by }) => ({ ...s, angle: s.angle + by }) },
    kick: {
      description: "Push the ball where the angle points",
      run: (s) => ({ ...s, ball: { ...s.ball, vx: s.ball.vx + cos(s.angle), vy: s.ball.vy + sin(s.angle) } }),
    },
  },
  systems: [
    {
      id: "orbit",
      run({ ball: { x, y, vx, vy }, ...s }) {
        const pull = 1 / (0.1 + x * x + y * y) ** 1.5;
        const ball = { x: x + vx / 60, y: y + vy / 60, vx: (vx - x * pull / 60) * 0.999, vy: (vy - y * pull / 60) * 0.999 };
        return { ...s, ball };
      },
    },
    {
      id: "exact",
      run: (s) => ({
        ...s,
        root: Math.sqrt(s.root * 1.7) + 1 / 3,
        ratio: (s.ratio * 10 + 1) / 7 % 1000,
        // Products of whole numbers above 2^53 are rounded. Rounding must be the same.
        whole: (s.whole * 1_103_515_245 + 12_345) % (2 ** 53 - 111),
        bits: Math.imul(s.bits ^ (s.bits >>> 13), 0x5bd1e995) + 1 | 0,
      }),
    },
    {
      id: "loose",
      run(s, { rng }) {
        const at = Array.from({ length: 8 }, () => (rng.float() - 0.5) * 10 ** rng.int(0, 6));
        return { ...s, loose: Object.fromEntries(Object.entries(LOOSE).map(([name, f]) => [name, at.map((x) => f(x))])) };
      },
    },
  ],
});

type Trace = Readonly<{
  /** Play it here and return the recording as text. */
  record(): string;
  /** Play a recording from another host here. */
  replay(text: string): ReplayResult;
}>;

/** Play `length` steps with actions drawn from `choose`. Some are refused, which must also be the same. */
function trace<G extends SimGame<any, any, any>>(
  game: G, start: NewWorld<G>, length: number, choose: (rng: Rng, i: number) => ActionOf<G>[],
): Trace {
  return {
    record() {
      const rng = createRng(start.seed);
      const recorder = createRecorder(game, start, { checkpointEvery: 1 });
      for (let i = 0; i < length; i++) recorder.record(step(game, recorder.world, choose(rng, i)));
      return encodeRecording(recorder.recording());
    },
    replay: (text) => replay(game, decodeRecording<G>(text)) as ReplayResult,
  };
}

const LEVEL = "#######\n#     #\n# .$. #\n# $.$ #\n# .$. #\n#  @  #\n#######";
const each = (seeds: number[], name: string, make: (seed: number) => Trace): Record<string, Trace> =>
  Object.fromEntries(seeds.map((seed) => [`${name} ${seed}`, make(seed)]));

export const traces: Record<string, Trace> = {
  ...each([1, 2, 3, 4], "encounter", (seed) => trace(encounter, { seed }, 40, (rng) => [rng.pick([
    { type: "equip" }, { type: "focus" }, ...DIRECTIONS.map((direction) => ({ type: "move", direction }) as const),
    { type: "move", direction: "right" }, { type: "move", direction: "right" },
  ] as const)])),
  ...each([1, 2], "card battler", (seed) => trace(battler, { seed }, 300, (rng) => [rng.pick([
    { type: "startTurn" }, { type: "endTurn" },
    ...[0, 1, 2, 3].map((card) => ({ type: "playCard", card }) as const),
  ] as const)])),
  ...each([1, 2], "sokoban", (seed) => trace(sokoban, { seed, options: { level: LEVEL } }, 200,
    (rng) => [{ type: "move", direction: rng.pick(DIRECTIONS) } as const])),
  // Mostly right and down, where the dungeon and its enemies are.
  ...each([1, 2, 3], "generated roguelike", (seed) => trace(dungeon, { seed, options: { seed } }, 150,
    (rng) => [{ type: "move", direction: rng.pick(["right", "right", "down", "down", "left", "up", "wait"] as const) } as const])),
  "breakout": trace(breakout, { seed: 1, options: { width: 800, height: 600 } }, 1_500, (rng, i) => [
    ...(i % 60 < 40 ? [{ type: "move", direction: i % 240 < 120 ? "left" : "right" } as const] : []),
    ...(rng.int(1, 20) === 1 ? [{ type: "launch" } as const] : []),
  ]),
  "number stress": trace(numbers, { seed: 5 }, 400, (rng) => [
    ...(rng.int(1, 3) === 1 ? [{ type: "turn", by: rng.float() * 3 } as const] : []),
    ...(rng.int(1, 5) === 1 ? [{ type: "kick" } as const] : []),
  ]),
};
