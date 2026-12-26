import { _isObject } from "../sim/compare.ts";
import { _errorMessage } from "../sim/values.ts";
import { _listChanges, _view } from "./adapter.ts";
import type { Adapter } from "./adapter.ts";
import type { Question } from "./ask.ts";
import type { BranchParams } from "./branches.ts";
import type { ActionResult, AgentProtocol, PlayResult, PlayStep, Probes } from "./types.ts";

/** Frames in one request: a minute of game time. The tool waits as long, so a game that runs at full speed is done in time. */
const MAX_FRAMES = 3600;

type Params = Readonly<Record<string, unknown>>;

/** The parameters of each method. */
const METHODS: Readonly<Record<string, readonly string[]>> = {
  list_actions: [],
  execute_action: ["name", "args", "tick", "world", "paths"],
  simulate_action: ["name", "args", "tick", "world", "paths"],
  observe: ["paths", "probes"],
  play_frames: ["steps", "tick", "world", "paths", "probes"],
  understand: ["paths", "limit", "text"],
  explain: ["field", "tick", "run", "writers", "paths", "limit", "text"],
  impact: ["target", "paths", "limit", "text"],
  compare_branches: ["branches", "tick", "inputs", "refused", "policy", "field", "manifests", "limit", "text"],
  resume_branch: ["branch", "tick"],
  discard_branches: [],
};
const QUESTIONS = ["understand", "explain", "impact"];
const BRANCHES = ["compare_branches", "resume_branch", "discard_branches"];

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isList = <T>(value: unknown, is: (item: unknown) => item is T): value is readonly T[] =>
  Array.isArray(value) && value.every(is);

const isAction = (value: unknown): value is Params => _isObject(value) && isText(value.type);
const isBranch = (value: unknown): boolean => isText(value) || (_isObject(value) && isText(value.rules) &&
  (value.name === undefined || isText(value.name)) && (value.options === undefined || (_isObject(value.options) && !Array.isArray(value.options))) &&
  Object.keys(value).every((key) => ["rules", "options", "name"].includes(key)));

/** Say what is wrong with the parameters, or return null. */
function problem(method: string, params: unknown): string | null {
  if (!Object.hasOwn(METHODS, method)) return `Unknown method ${JSON.stringify(method)}`;
  const known = METHODS[method];
  if (!_isObject(params) || Array.isArray(params)) return "Expected an object";
  const extra = Object.keys(params).find((key) => !known.includes(key));
  if (extra !== undefined) {
    return `Unknown field ${JSON.stringify(extra)}. ${known.length ? `Expected ${known.join(", ")}` : "There are none"}`;
  }
  const { name, args, tick, world, paths, probes, steps, field, target, run, limit, writers, text } = params;
  const { branches, branch, inputs, refused, policy, manifests } = params;
  if (known.includes("name") && !isText(name)) return '"name" must be a non-empty string';
  if (args !== undefined && (!_isObject(args) || Array.isArray(args))) return '"args" must be an object';
  if (tick !== undefined && !isCount(tick)) return '"tick" must be a whole number from 0';
  if (world !== undefined && !isText(world)) return '"world" must be the text that an observation gave';
  if (paths !== undefined && !isList(paths, isText)) return '"paths" must be a list of paths, such as ["player.hp"]';
  if (probes !== undefined && !isList(probes, isText)) return '"probes" must be a list of names';
  if (method === "compare_branches" ? field !== undefined && !isText(field) : known.includes("field") && !isText(field)) return '"field" must be a path, such as "player.hp"';
  if (known.includes("target") && !isText(target)) return '"target" must be a field, rule or event, such as "player.hp" or "event:damage"';
  if (run !== undefined && !isText(run)) return '"run" must be the name of a run';
  if (limit !== undefined && !(isCount(limit) && limit > 0)) return '"limit" must be a whole number from 1';
  if (![undefined, true, false].includes(writers as boolean)) return '"writers" must be true or false';
  if (![undefined, true, false].includes(text as boolean)) return '"text" must be true or false';
  if (writers && (tick !== undefined || run !== undefined)) return '"writers" covers every run, so it takes no "tick" or "run"';
  if (known.includes("branches") && !(Array.isArray(branches) && branches.length === 2 && branches.every(isBranch))) {
    return '"branches" must be two names of rules, or {"rules", "options", "name"}, such as ["unchanged", "retreat"]';
  }
  if (known.includes("branch") && !isText(branch)) return '"branch" must be the name of a branch';
  if (inputs !== undefined && !isList(inputs, (actions): actions is unknown => isList(actions, isAction))) {
    return '"inputs" must be a list of ticks, each a list of actions, such as [[{"type":"jump"}],[]]';
  }
  if (refused !== undefined && !isText(refused)) return '"refused" must be "stop", "skip" or the name of a policy';
  if (policy !== undefined && !isText(policy)) return '"policy" must be the name of a policy';
  if (![undefined, true, false].includes(manifests as boolean)) return '"manifests" must be true or false';
  return known.includes("steps") ? stepsProblem(steps) : null;
}

function stepsProblem(steps: unknown): string | null {
  if (!Array.isArray(steps) || steps.length === 0) return '"steps" must be a list such as [{"keys":["d"],"frames":60}]';
  let total = 0;
  for (const [i, step] of steps.entries()) {
    if (!_isObject(step)) return `steps[${i}] must be an object`;
    const { frames, keys, mouse, ...rest } = step;
    const [extra] = Object.keys(rest);
    if (extra !== undefined) return `steps[${i}] has an unknown field ${JSON.stringify(extra)}. Expected frames, keys, mouse`;
    if (!isCount(frames) || frames === 0) return `steps[${i}].frames must be a whole number from 1`;
    if (keys !== undefined && !isList(keys, isText)) return `steps[${i}].keys must be a list of key names`;
    if (mouse !== undefined && !(_isObject(mouse) && Number.isFinite(mouse.x) && Number.isFinite(mouse.y) &&
      (mouse.buttons === undefined || isList(mouse.buttons, isCount)))) {
      return `steps[${i}].mouse must have x and y, and may have a list of buttons`;
    }
    // A wrong name would play the step without the button, and nobody would notice
    const strange = mouse && Object.keys(mouse).find((name) => !["x", "y", "buttons"].includes(name));
    if (strange !== undefined) return `steps[${i}].mouse has an unknown field ${JSON.stringify(strange)}. Expected x, y, buttons`;
    total += frames;
  }
  return total > MAX_FRAMES ? `${total} frames are too many. Play at most ${MAX_FRAMES} at once, and the rest in the next request` : null;
}

// Name the first probe that the game does not have, or return null.
export function _probeProblem(probes: Probes, names: readonly string[] = []): string | null {
  const unknown = names.find((name) => !Object.hasOwn(probes, name));
  if (unknown === undefined) return null;
  const known = Object.keys(probes);
  return `Unknown probe ${JSON.stringify(unknown)}. ${known.length ? `Use ${known.join(", ")}` : "The game has none"}`;
}

const STATUS = { stale: 409, unsupported: 501, error: 500 } as const;

const playStatus = ({ code }: PlayResult): number => code ? STATUS[code] : 200;
const actionStatus = ({ ok, code }: ActionResult<unknown>): number => ok ? 200 : code === "stale" ? 409 : 422;

// Answer one request of a tool: three digits of HTTP status, then JSON. Whole states are not sent, only
// what changed and the paths that were asked for.
export function _answer<S>(
  agent: AgentProtocol<S>, adapter: Adapter<S>, known: Probes, method: string, paramsJson: string,
): string {
  const reply = (status: number, body: unknown) => `${status}${JSON.stringify(body)}`;
  const refuse = (error: string) => reply(400, { code: "bad-request", error });
  let params: Params;
  try {
    params = JSON.parse(paramsJson || "{}");
  } catch (error) {
    return refuse(`Invalid JSON: ${_errorMessage(error)}`);
  }
  const wrong = problem(method, params);
  if (wrong) return refuse(wrong);

  if (QUESTIONS.includes(method)) {
    if (!adapter.ask) {
      return reply(501, { code: "unsupported", error: `This game does not run on step, so its rules are unknown. ${method} needs defineGame()` });
    }
    const { status, body } = adapter.ask(method, params as Question);
    return reply(status, body);
  }

  if (BRANCHES.includes(method)) {
    if (!adapter.branch) {
      return reply(501, { code: "unsupported", error: `This game has no other rules to compare. ${method} needs "branches" in registerAgent` });
    }
    const { status, body } = adapter.branch(method, params as BranchParams);
    return reply(status, body);
  }

  const { name, args, tick, world, paths, probes, steps } = params as {
    name: string; args?: Params; tick?: number; world?: string;
    paths?: readonly string[]; probes?: readonly string[]; steps: readonly PlayStep[];
  };
  if (world !== undefined && !adapter.world) return refuse("This game does not run on step, so it has no world to compare. Use tick");
  const noProbe = _probeProblem(known, probes);
  if (noProbe) return refuse(noProbe);
  const where = () => ({ tick: adapter.tick(), ...(adapter.world ? { world: adapter.world() } : {}) });
  switch (method) {
    case "list_actions":
      return reply(200, { ...where(), actions: agent.listActions() });
    case "observe":
      return reply(200, agent.observe({ paths, probes }));
    case "play_frames": {
      const result = agent.play(steps, { paths, probes }, { tick, world });
      return reply(playStatus(result), result);
    }
    default: {
      const before = adapter.keepState();
      const act = method === "execute_action" ? agent.executeAction : agent.simulateAction;
      const { state, ...result } = act(name, JSON.stringify(args ?? {}), { tick, world });
      return reply(actionStatus(result as ActionResult<S>), {
        ...result, ...where(), action: { ...args, type: name },
        ...(result.ok ? _listChanges(before, state, paths) : {}),
        ..._view(state, paths),
      });
    }
  }
}
