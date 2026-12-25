// Seeded runs that Node and embedded V8 must play the same. scripts/check-parity.mjs compares them.
import { battler } from "../../demos/card-battler/card-battler.ts";
import { breakout } from "../../demos/breakout/breakout.ts";
import { encounter } from "../../demos/roguelike/encounter.ts";
import { generatedRoguelike } from "../../demos/roguelike/generated.ts";
import { hardEncounter } from "../../demos/roguelike/modules/game.ts";
import { sokoban } from "../../demos/sokoban/sokoban.ts";
import { clips, newPuppet, parts, standOf } from "../../demos/marionette/marionette.ts";
import { hunt, MOVERS } from "../../demos/two-storey-ruin/hunt.ts";
import { encounter as gatehouse } from "../../demos/two-storey-encounter/encounter.ts";
import { ruin } from "../../demos/two-storey-ruin/ruin.ts";
import { asteroids } from "../../demos/asteroids/rules.ts";
import { hexStrategy } from "../../demos/hex-strategy/rules.ts";
import { characterController } from "../../demos/character-controller/rules.ts";
import { gamepadPlatformer } from "../../demos/gamepad-platformer/rules.ts";
import { dungeon } from "../../demos/isometric-dungeon/rules.ts";
import { targets } from "../../demos/menu-flow/targets.ts";
import { platformer } from "../../demos/platformer/platformer.ts";
import { towerDefense } from "../../demos/tower-defense/tower-defense.ts";
import { cos, createRecorder, decodeRecording, defineGame, encodeRecording, fork, legalActions, replay, sin, step } from "../../runtime/sim/index.ts";
import type { ActionOf, NewWorld, ReplayResult, StateOf } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import { distanceField, fieldOfView, findPath } from "../../runtime/pathfinding/index.ts";
import { deformMesh } from "../../runtime/rig/index.ts";
import { played, yard } from "../physics/yard.ts";
import { createRng } from "../../runtime/state/rng.ts";
import type { Rng } from "../../runtime/state/rng.ts";
import {
  checkLine, clearance, compileLevel, cutaway, drawOrder, legalSteps, levelProblems, lineOverlay, occupants, pickSpots, pickSurfaces, spaceToPixels,
  surfaceBelow, tileArea, tileParts, traceSegment,
} from "../../runtime/spatial/index.ts";
import type { Level, LevelProblem, LevelSource, LineCheck, LineOverlay, Point3, SegmentHit, Volume } from "../../runtime/spatial/index.ts";

const DIRECTIONS = ["up", "down", "left", "right"] as const;

/**
 * Functions whose last digit ECMAScript leaves to the engine. `Math.sin` and `Math.cos` are missing,
 * because they differ between Node and embedded V8. In browsers most of the others do too, so rules
 * should use none of them. docs/simulation.md has the numbers.
 */
const LOOSE = {
  tan: Math.tan, asin: (x: number) => Math.asin(sin(x)), atan: Math.atan,
  atan2: (x: number) => Math.atan2(x, 1 + x * x), exp: (x: number) => Math.exp(-Math.abs(x) / 100), log: (x: number) => Math.log(Math.abs(x) + 0.1),
  pow: (x: number) => Math.pow(Math.abs(x), 0.37), hypot: (x: number) => Math.hypot(x, 3), cbrt: Math.cbrt, tanh: Math.tanh,
};

type Numbers = {
  angle: number; ball: { x: number; y: number; vx: number; vy: number };
  root: number; ratio: number; whole: number; bits: number; waves: number[];
};

/** Arithmetic that would show a different rounding. Errors stay in the state and grow. */
const numbers = defineGame({
  id: "number-stress",
  revision: 1,
  tickRate: 60,
  setup: (): Numbers => ({
    angle: 0.1, ball: { x: 0, y: 1, vx: 0.3, vy: 0 }, root: 2, ratio: 1, whole: 2 ** 53 - 1, bits: 1, waves: [],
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
      id: "waves",
      run: (s, { rng }) => ({ ...s, waves: angles(rng).flatMap((x) => [sin(x), cos(x)]) }),
    },
  ],
});

/** Small and large ones. */
const angles = (rng: Pick<Rng, "int" | "float">) => Array.from({ length: 8 }, () => (rng.float() - 0.5) * 10 ** rng.int(0, 6));

const loose = defineGame({
  id: "loose-numbers",
  revision: 1,
  setup: () => ({ results: {} as Record<string, number[]> }),
  actions: {},
  systems: [{
    id: "loose",
    run(_, { rng }) {
      const at = angles(rng);
      return { results: Object.fromEntries(Object.entries(LOOSE).map(([name, f]) => [name, at.map((x) => f(x))])) };
    },
  }],
});

/** A walker in the ruin, which slowly breaks. The tile sizes are odd, so projecting has to round. */
const heights = defineGame({
  id: "heights",
  revision: 1,
  setup: () => ({ space: ruin, walker: { id: "walker", area: tileArea(0, 4), bottom: 192, top: 192 + 90 }, seen: {} as Record<string, unknown> }),
  actions: {
    step: {
      description: "Move by some units and drop to the floor below",
      args: { dx: "int", dy: "int" },
      available: ({ space, walker }, { dx, dy }) => landing(space.solids, walker, dx, dy) !== null || "No room or no floor",
      run: (s, { dx, dy }) => ({ ...s, walker: landing(s.space.solids, s.walker, dx, dy)! }),
    },
    smash: {
      description: "Break a part of the upper floor",
      args: { x: "int", y: "int" },
      run: ({ space, ...s }, { x, y }) => ({
        ...s,
        space: {
          ...space,
          solids: space.solids.map((solid) => solid.id !== "upper" ? solid
            : { ...solid, holes: [...solid.holes ?? [], { x0: x, y0: y, x1: x + 23, y1: y + 31 }] }),
        },
      }),
    },
  },
  systems: [{
    id: "look",
    run(s, { rng }) {
      const view = { tileW: 101, tileH: 47, tileZ: 37 };
      const { solids } = s.space;
      const { area, bottom } = s.walker;
      const [px, py] = [(rng.float() - 0.5) * 505, rng.float() * 235 - 111];
      const picked = pickSurfaces([...solids, s.walker], px, py, view);
      const open = cutaway(solids, [s.walker], view);
      return {
        ...s,
        seen: {
          at: spaceToPixels(area.x0, area.y0, bottom, view), room: clearance(solids, area, bottom),
          picked: picked.map(({ surface, x, y }) => [surface.id, x, y]),
          order: drawOrder([...solids.flatMap(tileParts), s.walker], view), cut: open.cut.length, spots: pickSpots(open.solids, px, py, view),
        },
      };
    },
  }],
});

/** A random level each tick, some of them broken. Its problems, its order and its decoration have to be the same. */
const levels = defineGame({
  id: "levels",
  revision: 1,
  setup: () => ({ level: null as Level | null, problems: [] as LevelProblem[], built: 0 }),
  actions: {},
  systems: [{
    id: "compile",
    run(s, { rng }) {
      const row = () => Array.from({ length: 6 }, () => rng.pick([".", ".", ".", ".", ".", "o", "#"])).join("");
      const source: LevelSource = {
        legend: { ".": "floor", "o": "hole", "#": { name: "wall", height: 128 } },
        rooms: [{ id: "low", map: [row(), row(), row(), "......"] }, { id: "high", at: [0, 4], z: 48, map: ["......", row(), row()] }],
        connections: [{ id: "stairs", kind: "stairs", path: [{ room: "low", at: [0, 3], size: [6, 1] }, { room: "high", at: [0, 0], size: [6, 1] }] }],
        walker: { height: 96, uses: ["stairs"] },
        entrance: { id: "in", room: "low", at: [0, 3] },
        exits: [{ id: "out", room: "high", at: [rng.int(0, 5), rng.int(0, 1)] }],
        decoration: ["moss", "fern \u{1F33F}"].map((id) => ({ id, room: rng.pick(["low", "high"]), density: rng.float() * 1.5, seed: rng.int(-9, 9) })),
      };
      const problems = levelProblems(source);
      return { problems, level: problems.length > 0 ? null : compileLevel(source), built: s.built + (problems.length > 0 ? 0 : 1) };
    },
  }],
});

function landing(solids: readonly Volume[], walker: Volume, dx: number, dy: number): Volume | null {
  const { x0, y0, x1, y1 } = walker.area;
  const area = { x0: x0 + dx, y0: y0 + dy, x1: x1 + dx, y1: y1 + dy };
  // A step up of 48 units is allowed.
  const floor = surfaceBelow(solids, area.x0, area.y0, walker.bottom + 48);
  const moved = floor && { ...walker, area, bottom: floor.top, top: floor.top + 90 };
  return moved && occupants(solids, moved).length === 0 ? moved : null;
}

/** Random lines through the ruin, with positions that have to be rounded. The upper floor lets sight through. */
const lines = defineGame({
  id: "lines",
  revision: 1,
  setup: () => ({ hits: [] as SegmentHit[], checks: [] as LineCheck[], drawn: null as LineOverlay | null }),
  actions: {},
  systems: [{
    id: "look",
    run(_, { rng }) {
      const point = (): Point3 => ({ x: rng.int(-40, 360), y: rng.int(-40, 360), z: rng.int(-20, 280) });
      const [from, to] = [point(), point()];
      const volumes = ruin.solids.map((solid): Volume => solid.id === "upper" ? { ...solid, passes: ["sight"] } : solid);
      const checks = ["sight", "projectile"].map((kind) => checkLine(volumes, from, to, kind));
      return { hits: traceSegment(volumes, from, to), checks, drawn: lineOverlay(checks[0], volumes, { tileW: 101, tileH: 47, tileZ: 37 }) };
    },
  }],
});

/** A puppet somewhere between two random motions: its bones, its hand and every vertex. */
const poses = defineGame({
  id: "poses",
  revision: 1,
  setup: () => ({ bones: [] as unknown[], hand: null as unknown, vertices: [] as number[][] }),
  actions: {},
  systems: [{
    id: "pose",
    run(_, { rng }) {
      const motion = () => ({ clip: rng.pick(Object.keys(clips) as (keyof typeof clips)[]), time: rng.float() * 3 });
      const { bones, hand } = standOf(newPuppet(rng.float() * 800, rng.float() * 600, {
        motion: { ...motion(), time: rng.float() * 0.25 }, before: motion(), facesLeft: rng.int(0, 1) === 1,
      }));
      return { bones: [...bones.bones], hand, vertices: parts.map((part) => [...deformMesh(part, bones)]) };
    },
  }],
});

/** A random map each tick, with walls and swamps: how far every tile is from two exits, where to go next, a path, and a view. */
const maps = defineGame({
  id: "maps",
  revision: 1,
  setup: () => ({ distances: [] as number[], nexts: [] as string[], path: null as unknown, seen: "" }),
  actions: {},
  systems: [{
    id: "search",
    run(_, { rng }) {
      const [width, height] = [13, 9];
      const tiles = Array.from({ length: width * height }, () => rng.pick([1, 1, 1, 2, 3.7, 0]));
      const grid = { width, height, isWalkable: (x: number, y: number) => tiles[y * width + x] > 0, cost: (x: number, y: number) => tiles[y * width + x] };
      const somewhere = () => ({ x: rng.int(0, width - 1), y: rng.int(0, height - 1) });
      const options = { diagonal: rng.int(0, 3) > 0, corners: rng.pick(["cut", "around", "squeeze"] as const) };
      const from = somewhere();
      tiles[from.y * width + from.x] = 1; // Nobody can look out of a wall
      const view = fieldOfView({ width, height, blocksSight: (x, y) => tiles[y * width + x] === 0 }, from, rng.float() * 10);
      const field = distanceField(grid, [somewhere(), { ...somewhere(), cost: rng.float() * 5 }], options);
      const all = tiles.map((_, i) => ({ x: i % width, y: Math.floor(i / width) }));
      return {
        distances: all.map(({ x, y }) => Math.min(field.at(x, y), 999)), // A state cannot hold Infinity
        nexts: all.map((tile) => { const to = field.next(tile); return to ? `${to.x},${to.y}` : "-"; }),
        path: findPath(grid, somewhere(), somewhere(), options),
        seen: view.tiles.map(({ x, y }) => `${x},${y}`).join(" "),
      };
    },
  }],
});

type Trace = Readonly<{
  /** Play it here and return the recording as text. */
  record(): string;
  /** Play a recording from another host here. */
  replay(text: string): ReplayResult;
}>;

/** Play `length` steps with actions drawn from `choose`. Some are refused, which must also be the same. */
function trace<G extends AnyGame>(
  game: G, start: NewWorld<G>, length: number, choose: (rng: Rng, i: number, state: StateOf<G>) => ActionOf<G>[],
): Trace {
  return {
    record() {
      const rng = createRng(start.seed);
      const recorder = createRecorder(game, start, { checkpointEvery: 1 });
      for (let i = 0; i < length; i++) recorder.record(step(game, recorder.world, choose(rng, i, recorder.world.state)));
      return encodeRecording(recorder.recording());
    },
    replay: (text) => replay(game, decodeRecording<G>(text)) as ReplayResult,
  };
}

/** A branch of another trace, taken where it has no checkpoint and played on from there. */
function branch<G extends AnyGame>(
  game: G, parent: Trace, tick: number, length: number, choose: (rng: Rng, i: number) => ActionOf<G>[],
): Trace {
  return {
    ...parent,
    record() {
      const { checkpoints: _, ...recording } = decodeRecording<G>(parent.record());
      const recorder = createRecorder(game, fork(game, recording, tick, "branch"), { checkpointEvery: 1 });
      const rng = createRng(tick);
      for (let i = 0; i < length; i++) recorder.record(step(game, recorder.world, choose(rng, i)));
      return encodeRecording(recorder.recording());
    },
  };
}

const LEVEL = "#######\n#     #\n# .$. #\n# $.$ #\n# .$. #\n#  @  #\n#######";
const each = (seeds: number[], name: string, make: (seed: number) => Trace): Record<string, Trace> =>
  Object.fromEntries(seeds.map((seed) => [`${name} ${seed}`, make(seed)]));

const breakoutRun = trace(breakout, { seed: 1, options: { width: 800, height: 600 } }, 1_500, (rng, i) => [
  ...(i % 60 < 40 ? [{ type: "move", direction: i % 240 < 120 ? "left" : "right" } as const] : []),
  ...(rng.int(1, 20) === 1 ? [{ type: "launch" } as const] : []),
]);

/** Not a game: what may differ in a browser, and on other systems than Linux x64. There Node and embedded V8 give the same, and games may have come to rely on it. */
export const LOOSE_NUMBERS = "loose numbers";

export const traces: Record<string, Trace> = {
  [LOOSE_NUMBERS]: trace(loose, { seed: 5 }, 400, () => []),
  ...each([1, 2, 3, 4], "encounter", (seed) => trace(encounter, { seed }, 40, (rng) => [rng.pick([
    { type: "equip" }, { type: "focus" }, ...DIRECTIONS.map((direction) => ({ type: "move", direction }) as const),
    { type: "move", direction: "right" }, { type: "move", direction: "right" },
  ] as const)])),
  // Mostly to the right, where the skeleton is. Beside it, half of the turns wait, so that armor wears out and poison lasts.
  ...each([1, 2, 3, 4], "encounter with modules", (seed) => trace(hardEncounter, { seed }, 40, (rng) => [rng.pick([
    { type: "equip" }, { type: "focus" }, { type: "drink" }, { type: "move", direction: "left" },
    ...[1, 2, 3].map(() => ({ type: "move", direction: "right" }) as const),
  ] as const)])),
  ...each([1, 2], "card battler", (seed) => trace(battler, { seed }, 300, (rng) => [rng.pick([
    { type: "startTurn" }, { type: "endTurn" },
    ...[0, 1, 2, 3].map((card) => ({ type: "playCard", card }) as const),
  ] as const)])),
  ...each([1, 2], "sokoban", (seed) => trace(sokoban, { seed, options: { level: LEVEL } }, 200,
    (rng) => [{ type: "move", direction: rng.pick(DIRECTIONS) } as const])),
  // Mostly right and down, where the dungeon and its enemies are.
  ...each([1, 2, 3], "generated roguelike", (seed) => trace(generatedRoguelike, { seed, options: { dungeon: seed } }, 150,
    (rng) => [{ type: "move", direction: rng.pick(["right", "right", "down", "down", "left", "up", "wait"] as const) } as const])),
  "breakout": breakoutRun,
  "breakout, forked at tick 700": branch(breakout, breakoutRun, 700, 300, (rng) =>
    [{ type: "move", direction: rng.pick(["left", "right"] as const) } as const]),
  "maps": trace(maps, { seed: 3 }, 400, () => []),
  "heights": trace(heights, { seed: 9 }, 600, (rng) => [
    { type: "step", dx: rng.int(-40, 40), dy: rng.int(-40, 40) } as const,
    ...(rng.int(1, 30) === 1 ? [{ type: "smash", x: rng.int(0, 300), y: rng.int(0, 300) } as const] : []),
  ]),
  // The hero walks off, the raven gets in the way and the ghoul finds a path every turn.
  ...each([1, 2, 3, 4], "ruin hunt", (seed) => trace(hunt, { seed }, 40, (rng, i, { space, hero, raven }) => [
    i % 3 === 0 ? { type: "fly", ...rng.pick(legalSteps(space, MOVERS.raven, raven)) } as const
      : { type: "walk", ...rng.pick(legalSteps(space, MOVERS.hero, hero)) } as const,
  ])),
  // Any legal action, and more often a step, so that the two meet.
  ...each([1, 2, 3], "two-storey encounter", (seed) => trace(gatehouse, { seed }, 60, (rng, i, state) => {
    const actions = legalActions(gatehouse, state);
    const steps = actions.filter(({ type }) => type === "walk");
    return actions.length ? [rng.pick(i % 3 && steps.length ? steps : actions)] : [];
  })),
  "levels": trace(levels, { seed: 34 }, 200, () => []),
  "lines": trace(lines, { seed: 31 }, 500, () => []),
  // Piles, a rope, a seesaw and balls that come and go: see docs/rfcs/0002-physics-in-the-world.md
  "yard with physics": trace(yard, { seed: 1, options: { bodies: 20 } }, 300, (_rng, i) => played(i + 1, 20)),
  "poses": trace(poses, { seed: 27 }, 200, () => []),
  "number stress": trace(numbers, { seed: 5 }, 400, (rng) => [
    ...(rng.int(1, 3) === 1 ? [{ type: "turn", by: rng.float() * 3 } as const] : []),
    ...(rng.int(1, 5) === 1 ? [{ type: "kick" } as const] : []),
  ]),
  "tower defense": trace(towerDefense, { seed: 1 }, 2_500, (rng) => [
    { type: "startWave" } as const,
    { type: "placeTower", x: rng.int(0, 14), y: rng.int(0, 9), tower: rng.pick(["arrow", "slow", "splash"] as const) } as const,
    ...(rng.int(1, 200) === 1 ? [{ type: "restart" } as const] : []),
  ]),
  "platformer": trace(platformer, { seed: 1 }, 1_500, (rng, i) => [
    ...(i % 90 < 80 ? [{ type: "move", direction: i % 700 < 400 ? "right" : "left" } as const] : []),
    ...(rng.int(1, 20) === 1 ? [{ type: "jump" } as const] : []),
  ]),
  "asteroids": trace(asteroids, { seed: 42, options: { width: 800, height: 600 } }, 1_800, () => [
    { type: "turn", direction: "left" } as const, { type: "thrust" } as const, { type: "shoot" } as const,
  ]),
  "hex strategy": trace(hexStrategy, { seed: 1 }, 60, (rng, _i, state) => [rng.pick(legalActions(hexStrategy, state))]),
  "isometric dungeon": trace(dungeon, { seed: 1 }, 2_000, (rng) => [
    { type: "walk", direction: rng.pick(["up", "down", "left", "right"] as const) } as const,
    ...(rng.int(1, 100) === 1 ? [{ type: "goTo", x: rng.int(0, 15), y: rng.int(0, 15) } as const] : []),
  ]),
  "gamepad platformer": trace(gamepadPlatformer, { seed: 1 }, 1_000, (rng, i) => [
    { type: "move", direction: i % 300 < 170 ? "right" : "left" } as const,
    ...(rng.int(1, 20) === 1 ? [{ type: "jump" } as const] : []), ...(rng.int(1, 90) === 1 ? [{ type: "dash" } as const] : []),
  ]),
  "character controller": trace(characterController, { seed: 1 }, 1_000, (rng, i) => [
    { type: "move", direction: i % 700 < 500 ? "right" : "left" } as const,
    ...(rng.int(1, 20) === 1 ? [{ type: "jump" } as const] : []), ...(rng.int(1, 20) === 1 ? [{ type: "attack" } as const] : []),
  ]),
  "menu flow": trace(targets, { seed: 1, options: { width: 800, height: 600 } }, 1_900, (rng, _i, state) =>
    state.targets.length > 0 && rng.int(1, 30) === 1 ? [{ type: "click", x: state.targets[0].x + rng.float() * 30, y: state.targets[0].y } as const] : []),
};
