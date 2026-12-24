// The dead end as an invariant, so that it can be saved as a failure and played again. A failure
// file cannot hold the goal of a search. The puzzle itself is left as it is.
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { puzzle } from "./key-puzzle.ts";

export const puzzleWithWayOut = defineGame({
  ...puzzle,
  invariants: [...puzzle.invariants!, {
    id: "way-out",
    revision: 1,
    description: "The exit can be reached from here",
    state(state) {
      // The rules draw nothing, so any random cursor will do.
      const world = { ...createWorld(puzzle, { seed: 1, options: { chest: state.chestHolds } }), state };
      const { results } = checkReachableStates(puzzle, { world, goal: ({ escaped }) => escaped });
      const { verdict } = results.find(({ property }) => property.id === "engine.goal-reachable")!;
      if (verdict === "unknown") throw new Error("the search did not finish");
      return verdict !== "failed" || { code: "dead-end", reason: `no way out with ${state.keys} keys and the door ${state.door}` };
    },
  }],
});
