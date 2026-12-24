import { _choicesOf, _valuesOf } from "../sim/candidates.ts";
import { _hashWorld } from "../sim/compare.ts";
import { _asRule } from "../sim/rule-scope.ts";
import { _refusal, step } from "../sim/step.ts";
import { _errorMessage, _seal } from "../sim/values.ts";
import type { ActionOf, Field, Fields, StateOf, World } from "../sim/types.ts";
import type { Adapter, Attempt } from "./adapter.ts";
import { _createReload } from "./reload.ts";
import { _createAsker } from "./ask.ts";
import { _answerBranches } from "./branches.ts";
import type { ActionChoice, ActionInfo, AnySimGame, SimAgentConfig } from "./types.ts";

/** Choices listed per action. A list that is much longer costs an agent more than it helps. */
const MAX_CHOICES = 50;

const typeText = (field: Field): string =>
  typeof field === "string" ? field : field.map((value) => JSON.stringify(value)).join(" | ");

/** Whether an action can run in a state, asked of the same check that every step makes. */
function availability(
  game: AnySimGame, name: string, state: unknown,
): Pick<ActionInfo, "availability" | "reason" | "choices" | "moreChoices"> {
  const fields: Fields = game.actions[name].args ?? {};
  const check = (args: ActionChoice["args"]): ActionChoice => {
    let reason: string | undefined;
    try {
      reason = _refusal(game, state, name, args)?.reason;
    } catch (error) {
      reason = `Action "${name}" failed: ${_errorMessage(error)}`;
    }
    return { args, available: reason === undefined, ...(reason === undefined ? {} : { reason }) };
  };
  if (Object.keys(fields).length === 0) {
    const { available, reason } = check({});
    return available ? { availability: "available" } : { availability: "unavailable", reason };
  }
  // `choices` are worth trying, but others may be legal too.
  const open = Object.keys(fields).filter((field) => _valuesOf(fields[field]) === null);
  const all = !game.actions[name].choices && open.length === 0;
  const checked = _choicesOf(game, name, state).map(check);
  const choices = [...checked.filter(({ available }) => available), ...checked.filter(({ available }) => !available)];
  return {
    availability: choices[0]?.available ? "available" : all ? "unavailable" : "unknown",
    ...(choices[0]?.available || all ? {} : {
      reason: game.actions[name].choices ? "None of the listed choices is legal now. Others may be"
        : `The game lists no values to try for ${open.join(", ")}. Simulate the action to find out`,
    }),
    choices: choices.slice(0, MAX_CHOICES),
    ...(choices.length > MAX_CHOICES ? { moreChoices: choices.length - MAX_CHOICES } : {}),
  };
}

// The agent side of a game that runs on `step`. Its actions take the same path as a player's:
// one step, then the game's own commit.
export function _createSimAdapter<G extends AnySimGame>(config: SimAgentConfig<G>): Adapter<StateOf<G>> {
  const { game, commit } = config;
  type State = StateOf<G>;
  const initial: World<State> = config.world();

  return {
    name: config.name ?? game.id,
    getState: () => config.world().state,
    // Worlds do not change
    keepState: () => config.world().state,
    tick: () => config.world().tick,
    world: () => _hashWorld(config.world()),

    ask: _createAsker(config),
    ...(config.branches ? { branch: (method, params) => _answerBranches(config.branches!, config.world, method, params) } : {}),

    listActions: () =>
      Object.entries<{ description: string; args?: Fields }>(game.actions).map(([name, { description, args }]) => ({
        name,
        description,
        ...(args ? { args: Object.entries(args).map(([arg, field]) => ({ name: arg, type: typeText(field) })) } : {}),
        ..._asRule(() => {
          try {
            return availability(game, name, _seal(config.world().state));
          } catch (error) {
            return { availability: "unknown" as const, reason: _errorMessage(error) };
          }
        }),
      })),

    attempt(name, args): Attempt<State> {
      const live = config.world();
      const result = step(game, live, [{ ...args, type: name } as ActionOf<G>]);
      if (result.rejected.length > 0) {
        // The step only gives the reason. Asking again gives its kind.
        const { code } = _asRule(() => _refusal(game, live.state, name, args)) ?? { code: "unavailable" as const };
        return { code, error: result.rejected[0].reason };
      }
      const { world, events } = result;
      return {
        state: world.state,
        events,
        commit: () => commit(result),
        isLive: () => config.world() === world,
      };
    },

    rewind(): State {
      commit({ world: initial, events: [], applied: [], rejected: [] });
      return config.world().state;
    },

    reload: _createReload(config),
  };
}
