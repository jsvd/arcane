import { createRng, decodeSnapshot, encodeSnapshot, type Rng } from "../../../runtime/state/index.ts";
import { isWalkable, STAIRS_DOWN } from "../dungeon.ts";
import { createEncounter } from "../encounter.ts";
import { computeFOV } from "../fov.ts";
import { movePlayer, type Direction, type EnemyRules, type Level, type RoguelikeState, type Vec2 } from "../roguelike.ts";
import type { Experiment, PolicyId } from "./experiment.ts";

type Policy = { version: number; choose(state: RoguelikeState, contacted: boolean, rng: Rng): Direction };
type CheckId = "save-roundtrip" | "legal-movement";

export type Trial = {
  seed: number;
  policy: PolicyId;
  outcome: "won" | "dead" | "turn-limit";
  turns: number;
  damage: number;
  /** First turn that ended with the living skeleton next to the hero, or null. */
  contactTurn: number | null;
  /** After contact, the hero opened the registered gap from a skeleton that was still alive. */
  disengaged: boolean;
  skeletonAlive: boolean;
  inputs: Direction[];
  final: string;
  problems: { check: CheckId; turn: number; detail: string }[];
};

const STEP: Record<Direction, Vec2> = {
  up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, wait: { x: 0, y: 0 },
};
const DIRECTIONS = Object.keys(STEP) as Direction[];

export const steps = (a: Vec2, b: Vec2): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const after = ({ x, y }: Vec2, direction: Direction): Vec2 => ({ x: x + STEP[direction].x, y: y + STEP[direction].y });
const tileAt = ({ dungeon }: Level, { x, y }: Vec2) => dungeon.tiles[y][x];

function openTiles(state: Level): Vec2[] {
  return state.dungeon.tiles.flatMap((row, y) => row.flatMap((tile, x) => isWalkable(tile) ? [{ x, y }] : []));
}

/** The room has no inner walls, so a step along the longer axis is always walkable. */
function toward(from: Vec2, to: Vec2): Direction {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "down" : "up";
}

/** Bump the version when a change makes a policy choose differently. */
export const policies: Record<PolicyId, Policy> = {
  "random-legal": {
    version: 1,
    choose: (state, _, rng) =>
      rng.pick(DIRECTIONS.filter(direction => isWalkable(tileAt(state, after(state.player.pos, direction))))),
  },
  "goal-seeking": {
    version: 1,
    choose: state =>
      toward(state.player.pos, openTiles(state).find(tile => tileAt(state, tile) === STAIRS_DOWN)!),
  },
  // Walk up to the skeleton, then run. It avoids the stairs so that only distance ends the chase.
  "break-away": {
    version: 1,
    choose: (state, contacted) => {
      const hero = state.player.pos, skeleton = state.entities[0].pos;
      const safe = DIRECTIONS.filter(direction => {
        const tile = tileAt(state, after(hero, direction));
        return isWalkable(tile) && tile !== STAIRS_DOWN;
      });
      const sign = contacted ? 1 : -1;
      const score = (direction: Direction) => sign * steps(after(hero, direction), skeleton);
      return safe.reduce((best, direction) => score(direction) > score(best) ? direction : best);
    },
  },
  "loiter": { version: 1, choose: () => "wait" },
};

/** The #43 room with the start tiles drawn from the seed. The distance is drawn first, so each is equally likely. */
export function startState({ encounter }: Experiment, rng: Rng): RoguelikeState {
  const { game } = createEncounter().state;
  const tiles = openTiles(game).filter(tile => tileAt(game, tile) !== STAIRS_DOWN);
  const stairs = openTiles(game).find(tile => tileAt(game, tile) === STAIRS_DOWN)!;
  const distance = rng.pick(encounter.startDistances);
  const starts = tiles
    .filter(hero => steps(hero, stairs) >= encounter.minStairsDistance)
    .flatMap(hero => tiles.filter(tile => steps(hero, tile) === distance).map(skeleton => ({ hero, skeleton })));
  const { hero, skeleton } = rng.pick(starts);
  return {
    ...game,
    rng,
    player: { ...game.player, pos: hero },
    entities: [{ ...game.entities[0], pos: skeleton }],
    fov: computeFOV(game.dungeon, hero.x, hero.y, 8),
  };
}

/** Test oracle for one turn. It shares no code with the movement it checks. */
export function movementProblems(before: RoguelikeState, next: RoguelikeState): string[] {
  const problems: string[] = [];
  const old = new Map([before.player, ...before.entities].map(actor => [actor.id, actor]));
  const taken = new Map<string, string>();
  for (const actor of [next.player, ...next.entities]) {
    const { id, pos, hp } = actor;
    const from = old.get(id)!;
    const at = `${pos.x},${pos.y}`;
    const moved = steps(from.pos, pos);
    if (moved > 1) problems.push(`${id} moved ${moved} tiles`);
    if (moved && from.hp <= 0) problems.push(`${id} moved while dead`);
    if (!isWalkable(next.dungeon.tiles[pos.y]?.[pos.x])) problems.push(`${id} is not on a walkable tile at (${at})`);
    if (hp <= 0) continue;
    if (taken.has(at)) problems.push(`${id} shares (${at}) with ${taken.get(at)}`);
    taken.set(at, id);
  }
  return problems;
}

/** Play one seed with one policy, checking the save and the movement on every turn. */
export function runTrial(experiment: Experiment, seed: number, policy: PolicyId, rules: EnemyRules): Trial {
  const rng = createRng(seed);
  let state = startState(experiment, rng);
  const policyRng = rng.fork();
  const inputs: Direction[] = [];
  const problems: Trial["problems"] = [];
  let contactTurn: number | null = null;
  let disengaged = false;

  while (state.phase === "playing" && state.turn < experiment.budget.maxTurns) {
    const input = policies[policy].choose(state, contactTurn !== null, policyRng);
    const saved = encodeSnapshot(state);
    const loaded = decodeSnapshot<RoguelikeState>(saved);
    const next = movePlayer(state, input, rules);
    const turn = next.turn;
    if (turn !== state.turn + 1) throw new Error(`${policy} chose an illegal move on seed ${seed}: ${input}`);
    if (encodeSnapshot(loaded) !== saved || encodeSnapshot(movePlayer(loaded, input, rules)) !== encodeSnapshot(next)) {
      problems.push({ check: "save-roundtrip", turn, detail: "a loaded save plays differently" });
    }
    problems.push(...movementProblems(state, next).map(detail => ({ check: "legal-movement" as const, turn, detail })));
    inputs.push(input);
    state = next;

    const [skeleton] = state.entities;
    const distance = steps(state.player.pos, skeleton.pos);
    if (skeleton.hp > 0 && state.phase === "playing") {
      if (distance <= 1) contactTurn ??= turn;
      else if (contactTurn !== null && distance >= experiment.preferences.primary.gapTiles) disengaged = true;
    }
  }

  return {
    seed, policy, inputs, contactTurn, disengaged, problems,
    outcome: state.phase === "playing" ? "turn-limit" : state.phase,
    turns: state.turn,
    damage: state.player.maxHp - state.player.hp,
    skeletonAlive: state.entities[0].hp > 0,
    final: encodeSnapshot(state),
  };
}

/** Whether recorded inputs still win from the start of a seed and end in the recorded state. */
export function witnessHolds(experiment: Experiment, trial: Trial, rules: EnemyRules): boolean {
  const rng = createRng(trial.seed);
  const start = startState(experiment, rng);
  rng.fork(); // a trial takes its policy stream here
  const end = trial.inputs.reduce((state, input) => movePlayer(state, input, rules), start);
  return end.phase === "won" && encodeSnapshot(end) === trial.final;
}
