import type { World } from "../sim/types.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";

// V8 throws when a Map grows past this, which would replace an incomplete result with a crash.
const MAX_MAP_SIZE = 2 ** 24;
export const _DEFAULT_MAX_STATES = 10_000;

type Node<A> = {
  /** Dropped once every move was tried, because only the key is needed then. */
  world: World<any> | null;
  depth: number;
  parent: number;
  actions: readonly A[];
};

type Search<A> = Readonly<{
  /** What to try in a state. Each entry is the actions of one step. */
  moves(state: any): readonly (readonly A[])[];
  maxSteps: number;
  maxStates: number;
  /** Take one step from a state. Return null when it leads nowhere. */
  step(world: World<any>, actions: readonly A[], from: number, wayTo: (id: number) => (readonly A[])[]): World<any> | null;
  /** Called for each new state. States are numbered in the order they are found. Return true to stop. */
  visit(world: World<any>, id: number): boolean;
  /** Called for each step that ended in a state, new or not. */
  link?(from: number, to: number): void;
  expired?(): boolean;
}>;

// What the future of a game depends on. The tick is not part of it, because no rule or invariant can
// see it, and it would make every state new. A turn counter that rules use is in the state.
const keyOf = ({ state, rng }: World<any>): string => encodeSnapshot({ state, rng });

export function _checkLimit(name: string, value: number, min: number, max: number): void {
  if ((Number.isInteger(value) || value === Infinity) && value >= min && value <= max) return;
  throw new Error(`${name} must be a whole number from ${min} to ${max}, got ${value}`);
}

/** @internal Breadth first over the distinct states of a game, so the way to each state is a shortest one. */
export function _search<A>(start: World<any>, search: Search<A>) {
  const { moves, maxSteps, maxStates, step, visit, link, expired } = search;
  _checkLimit("maxStates", maxStates, 1, MAX_MAP_SIZE);
  const ids = new Map<string, number>();
  const nodes: Node<A>[] = [];
  let tried = 0;

  function add(key: string, world: World<any>, parent: number, actions: readonly A[]): boolean {
    ids.set(key, nodes.length);
    nodes.push({ world, depth: parent < 0 ? 0 : nodes[parent].depth + 1, parent, actions });
    return visit(world, nodes.length - 1);
  }

  function wayTo(id: number): (readonly A[])[] {
    const way: (readonly A[])[] = [];
    for (let at = nodes[id]; at.parent >= 0; at = nodes[at.parent]) way.push(at.actions);
    return way.reverse();
  }

  /** Why the search ended. `"steps"` means that some states are too far away to go on from. */
  function run(): "found" | "states" | "steps" | "time" | "done" {
    if (add(keyOf(start), start, -1, [])) return "found";
    for (; tried < nodes.length; tried++) {
      const node = nodes[tried];
      const world = node.world!;
      if (node.depth >= maxSteps) return "steps";
      for (const actions of moves(world.state)) {
        if (expired?.()) return "time";
        const next = step(world, actions, tried, wayTo);
        if (!next) continue;
        const key = next === world ? undefined : keyOf(next);
        let to = key === undefined ? tried : ids.get(key);
        if (to === undefined) {
          if (nodes.length >= maxStates) return "states";
          to = nodes.length;
          if (add(key!, next, tried, actions)) return "found";
        }
        link?.(tried, to);
      }
      node.world = null;
    }
    return "done";
  }

  const ended = run();
  return {
    ended,
    states: nodes.length,
    /** States in which every move was tried. They are the first ones. */
    tried,
    /** Steps to the state found last. No state is further away. */
    depth: nodes.at(-1)!.depth,
    /** Every way of up to this many steps was looked at. */
    completeSteps: ended === "done" ? Infinity : nodes[Math.min(tried, nodes.length - 1)].depth,
    /** The number of a state that was reached. */
    idOf: (world: World<any>): number | undefined => ids.get(keyOf(world)),
    /** A shortest way to a state. */
    wayTo,
  };
}
