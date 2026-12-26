/**
 * Prototype for #209: random play that remembers one world for each kind of situation and goes on from the ones it
 * saw least. After Go-Explore, https://arxiv.org/abs/2209.00570. Nothing in it can say that something cannot be reached.
 */
import { _candidates, _malformed } from "../../runtime/sim/candidates.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { AnyGame, World } from "../../runtime/sim/types.ts";
import { createRng } from "../../runtime/state/rng.ts";
import type { Rng } from "../../runtime/state/rng.ts";
import { _pickAction } from "../../runtime/testing/random-play.ts";

export type FarOptions = Readonly<{
  seed: number;
  /** Options for `setup`. */
  options?: unknown;
  /** Names what kind of situation a state is. */
  cell(state: any): string;
  steps: number;
  /** Steps to play from a kept world before going back to another one. */
  leg?: number;
  /** Kinds to keep a world of. */
  maxKinds?: number;
  /** Sees every step, in order. */
  look?(before: any, after: any): void;
}>;

/** How a game got somewhere: the step before, and what was done then. */
type Way = Readonly<{ before: Way; actions: readonly any[] }> | Readonly<{ seed: number }>;
type Camp = { world: World<any>; way: Way; depth: number; seen: number; over: boolean };

export type Far = Readonly<{ kinds: number; steps: number; farthest: Readonly<{ kind: string; depth: number }>; full: boolean }>;

/** One new game in this many legs. Its dice are new, so a game with dice does not depend on the first ones. */
const NEW_GAME = 10;

export function playFar(game: AnyGame, { seed, options, cell, steps, leg = 20, maxKinds = 10_000, look }: FarOptions): Far {
  const rng = createRng(seed);
  const malformed = _malformed(game);
  const camps = new Map<string, Camp>();
  let full = false;

  /** Count a world, and keep it if it is the first of its kind or was reached in fewer steps. */
  function visit(world: World<any>, way: Way, depth: number): Camp | undefined {
    const kind = cell(world.state);
    let camp = camps.get(kind);
    if (!camp) {
      if (camps.size >= maxKinds) { full = true; return undefined; }
      camp = { world, way, depth, seen: 0, over: false };
      camps.set(kind, camp);
    } else if (depth < camp.depth) Object.assign(camp, { world, way, depth, over: false });
    camp.seen++;
    return camp;
  }

  function newGame() {
    const gameSeed = rng.int(0, 2 ** 31 - 1);
    const world = createWorld(game, { seed: gameSeed, options } as never) as World<any>;
    const way: Way = { seed: gameSeed };
    visit(world, way, 0);
    return { world, way, depth: 0 };
  }

  /** The same choice as in `checkRandomPlay`: one in five is refused, and names come before arguments. */
  function pick({ state }: World<any>): any | null {
    const candidates = _candidates(game, state);
    const legal = candidates.filter((candidate) => candidate.legal).map(({ action }) => action);
    if (legal.length === 0) return null;
    const refused = [...candidates.filter((candidate) => !candidate.legal).map(({ action }) => action), ...malformed];
    return _pickAction(rng, rng.int(1, 5) === 1 && refused.length > 0 ? refused : legal);
  }

  let taken = 0;
  newGame();
  while (taken < steps) {
    const camp = rng.int(1, NEW_GAME) === 1 ? undefined : pickSeldom(camps, rng);
    let { world, way, depth } = camp ?? newGame();
    for (let i = 0; i < leg && taken < steps; i++) {
      const wanted = Array.from({ length: game.turnBased ? 1 : rng.int(0, 2) }, () => pick(world));
      if (game.turnBased && wanted[0] === null) {
        const ended = camps.get(cell(world.state));
        if (ended?.world === world) ended.over = true;
        break;
      }
      const actions = wanted.filter((action) => action !== null);
      const next = step(game, world, actions as never).world;
      taken++;
      look?.(world.state, next.state);
      if (next !== world) {
        world = next;
        way = { before: way, actions };
        depth++;
      }
      visit(world, way, depth);
    }
  }
  const [kind, { depth }] = [...camps].reduce((far, camp) => (camp[1].depth > far[1].depth ? camp : far));
  return { kinds: camps.size, steps: taken, farthest: { kind, depth }, full };
}

/** A kind that was seen four times as often is chosen half as often. */
function pickSeldom(camps: ReadonlyMap<string, Camp>, rng: Rng): Camp | undefined {
  const open = [...camps.values()].filter(({ over }) => !over);
  const weights = open.map(({ seen }) => 1 / Math.sqrt(seen));
  let left = rng.float() * weights.reduce((sum, weight) => sum + weight, 0);
  return open.find((_, i) => (left -= weights[i]) < 0) ?? open.at(-1);
}
