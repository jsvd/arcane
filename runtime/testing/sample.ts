/** @internal Plays a game to find out what its rules do, for tools that have no recordings of it. */

import { _candidates, _ungenerated } from "../sim/candidates.ts";
import { createRecorder } from "../sim/recording.ts";
import type { Recording, StartOf } from "../sim/recording.ts";
import { _runStep } from "../sim/step.ts";
import type { AnyGame, World } from "../sim/types.ts";
import { _changesBetween, _isObject } from "../sim/compare.ts";
import { createRng } from "../state/rng.ts";
import type { Rng } from "../state/rng.ts";

export type Sample = Readonly<{
  /** Short games, each with something that none before it had. By name, `random-1` first. */
  runs: Readonly<Record<string, Readonly<{ recording: Recording<AnyGame> }>>>;
  steps: number;
  /** What random play could not try, or why it ended early. */
  gaps: readonly string[];
}>;

/** A place to go on from: the actions that lead there from the start. */
type Camp = { path: readonly (readonly any[])[]; world: World<any>; visits: number; seed: number; good: boolean };

/** All of the same every time, so that two answers about a game agree. */
const SEED = 1, STEPS = 6000, LEG = 40, LONGEST = 400;
/** Most games take far less. A slow one should still get an answer. */
const LIMIT_MS = 5000;

/** Any entry of a list, because a rule that writes one entry writes the others too. */
const pathOf = (path: string, owner: object, key: string): string => (Array.isArray(owner) ? `${path}[]` : `${path}.${key}`);

/** Names what a rule did: that it ran, and each field that it changed. */
function watched(game: AnyGame, note: (what: string) => void): AnyGame {
  const watch = (name: string, run: (state: any, ...rest: any[]) => any) => (state: any, ...rest: any[]) => {
    const ctx = rest.at(-1);
    if (typeof ctx?.emit === "function") rest = [...rest.slice(0, -1), { ...ctx, emit: (type: string, values: unknown) => { note(`${name} emits ${type}`); ctx.emit(type, values); } }];
    const next = run(state, ...rest);
    note(name);
    if (next !== state) _changesBetween(state, next, "", pathOf, (path) => note(`${name} ${path}`));
    return next;
  };
  return {
    ...game,
    actions: Object.fromEntries(Object.entries(game.actions).map(([id, action]) => [id, { ...action, run: watch(`action ${id}`, action.run) }])),
    systems: game.systems?.map((rule) => ({ ...rule, run: watch(`system ${rule.id}`, rule.run) })),
    reactions: game.reactions?.map((rule) => ({ ...rule, run: watch(`reaction ${rule.id}`, rule.run) })),
    modifiers: game.modifiers?.map((rule) => ({ ...rule, run: watch(`modifier ${rule.id}`, rule.run) })),
  } as AnyGame;
}

const size = (value: number): number => Math.abs(value) < 64 ? Math.round(value) : Math.sign(value) * 64;

/**
 * What stands out in a state: texts and switches, which make up its mode, and small numbers and places. Larger numbers
 * would make nearly every state a new one.
 */
function look(value: unknown, path: string, mode: string[], places: string[], depth = 0): void {
  if (Array.isArray(value)) {
    // A short list of names is a hand or a bag, and a long list of values is a map, which would be slow to look through
    const flat = value.length > 0 && !_isObject(value[0]);
    mode.push(`${path} ${flat && value.length <= 8 ? value.join() : value.length > 0}`);
    if (depth < 5 && !flat) for (const entry of value.slice(0, 20)) look(entry, `${path}[]`, mode, places, depth + 1);
  } else if (_isObject(value)) {
    const entries = Object.entries(value);
    // Such as { x, y }: being at both is more than having been at each
    if (entries.length > 1 && entries.length < 4 && entries.every(([, inner]) => typeof inner === "number")) {
      places.push(`${path} ${entries.map(([, inner]) => size(inner as number)).join()}`);
    }
    if (depth < 5) for (const [key, inner] of entries) look(inner, `${path}.${key}`, mode, places, depth + 1);
  } else if (typeof value === "number") places.push(`${path} ${size(value)}`);
  else mode.push(`${path} ${String(value).slice(0, 40)}`);
}

/**
 * Play random games that go on from wherever something new happened, and keep one short game for each new thing that a
 * rule did. What it did not reach is unknown, and not unused.
 */
export function sampleGame(game: AnyGame, start: StartOf<AnyGame> | readonly StartOf<AnyGame>[]): Sample {
  const rng = createRng(SEED);
  const starts = Array.isArray(start) ? start : [start];
  const done = new Set<string>();
  const seen = new Set<string>();
  let news: string[] = [];
  const watching = watched(game, (what) => { if (!done.has(what)) { done.add(what); news.push(what); } });
  const kept: Camp[] = [];
  const camps: Camp[] = starts.map((from, seed) => ({ path: [], world: createRecorder(game, from, { hashes: false }).world, visits: 0, seed, good: true }));
  const used = new Map<string, number>();
  const deadline = Date.now() + LIMIT_MS;
  let steps = 0;
  let failed = "";

  while (steps < STEPS && Date.now() < deadline) {
    // Half of the games go on from where a rule did something new, and the others from anywhere new
    const pool = rng.int(0, 1) ? camps.filter(({ good }) => good) : camps;
    const least = Math.min(...pool.map(({ visits }) => visits));
    const camp = rng.pick(pool.filter(({ visits }) => visits <= least));
    camp.visits++;
    let { world, path } = camp;
    for (let leg = 0; leg < LEG && path.length < LONGEST && steps < STEPS; leg++, steps++) {
      const actions = choose(game, world, rng, used);
      if (!actions) break;
      try {
        world = _runStep(watching, world, actions).world;
      } catch (error) {
        failed ||= `A rule threw: ${error instanceof Error ? error.message : error}`;
        break;
      }
      path = [...path, actions];
      const mode: string[] = [], places: string[] = [];
      look(world.state, "", mode, places);
      // A place counts again after a switch was thrown, because the way back may lead somewhere now
      const name = mode.join();
      const before = seen.size;
      for (const what of ["", ...places]) seen.add(`${name} ${what}`);
      const isNew = seen.size > before;
      if (news.length > 0) kept.push({ path, world, visits: 0, seed: camp.seed, good: true });
      if (news.length > 0 || isNew) camps.push({ path, world, visits: 0, seed: camp.seed, good: news.length > 0 });
      news = [];
    }
  }
  // A game that goes on from another one has all of it
  const longest = kept.filter(({ path }, i) => !kept.some((other, j) => j !== i && other.path.length > path.length && path.every((actions, at) => other.path[at] === actions)));
  const runs = Object.fromEntries(longest.map(({ path, seed }, i) => {
    const recorder = createRecorder(game, starts[seed], { keep: "all" });
    for (const actions of path) recorder.record(_runStep(game, recorder.world, actions));
    return [`random-${i + 1}`, { recording: recorder.recording() }];
  }));
  return { runs: runs as Sample["runs"], steps, gaps: [..._ungenerated(game), ...(failed ? [failed] : []), ...(steps < STEPS && Date.now() >= deadline ? [`Time ran out after ${steps} steps`] : [])] };
}

/** One legal action, rather one that was used less. Null if a game with turns is over. */
function choose(game: AnyGame, world: World<any>, rng: Rng, used: Map<string, number>): readonly any[] | null {
  const legal = _candidates(game, world.state).filter((candidate) => candidate.legal).map(({ action }) => action);
  if (legal.length === 0) return game.turnBased ? null : [];
  if (!game.turnBased && rng.int(1, 3) === 1) return [];
  const names = [...new Set(legal.map(({ type }) => type))];
  const fewest = Math.min(...names.map((name) => used.get(name) ?? 0));
  const type = rng.int(1, 3) === 1 ? names.find((name) => (used.get(name) ?? 0) === fewest)! : rng.pick(names);
  used.set(type, (used.get(type) ?? 0) + 1);
  return [rng.pick(legal.filter((action) => action.type === type))];
}
