import type { Explanation } from "../sim/trace.ts";
import type { BranchComparison, PlayedBranch } from "./branches.ts";

const LIMIT = 10;

function show(value: unknown): string {
  const text = JSON.stringify(value) ?? "nothing";
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function actionText(action: unknown): string {
  const { type, ...args } = action as Record<string, unknown>;
  return [type, ...Object.values(args)].join(" ");
}
const actionsText = (actions: readonly unknown[] | null): string => actions === null ? "not played" : actions.map(actionText).join(" + ") || "nothing";

function whyText(name: string, explanation: Explanation | null): string[] {
  if (!explanation) return [`  ${name}: cause unknown`];
  const { from, to, writes, unknown } = explanation;
  const [first] = writes;
  if (!first) return [`  ${name}: stays ${show(to)}. ${unknown[0] ?? "No rule changed it"}`];
  const rules = writes.map(({ by, causes }) => {
    const [cause] = causes;
    const because = causes.length > 1 || cause?.action ? ` after ${cause.action ? actionText(cause.action) : cause.by}` : "";
    return `${by ?? "something outside the rules"}${because} (${causes.at(-1)?.source ?? "line unknown"})`;
  });
  return [`  ${name}: ${show(from)} -> ${show(to)} by ${rules.join(", then ")}`];
}

function branchText({ name, recording, outcome, reason, refused, contracts }: PlayedBranch): string[] {
  const bad = contracts.results.filter(({ verdict }) => verdict === "failed" || verdict === "unknown");
  const held = contracts.results.filter(({ verdict }) => verdict === "passed-within-bounds").length;
  return [
    `${name}: ${recording.game} revision ${recording.revision}, ${recording.ticks.length} ticks, ${outcome}${reason ? ` (${reason})` : ""}`,
    ...refused.slice(0, LIMIT).map(({ tick, action, reason, then }) => `  refused for tick ${tick}: ${actionText(action)}. ${reason}. Then: ${then}`),
    ...(refused.length > LIMIT ? [`  ... ${refused.length - LIMIT} more refused`] : []),
    `  invariants: ${held} held, ${bad.length} broken or unknown, ${contracts.results.length - held - bad.length} not tested`,
    ...bad.map(({ property, reason }) => `  BROKEN ${property.id}: ${reason}`),
  ];
}

/** A comparison of two branches as short text. */
export function branchesText(comparison: BranchComparison): string {
  const { from, play, branches, first, explanations, changedActions, control } = comparison;
  const [one, other] = branches.map(({ name }) => name);
  const explained = explanations.find((explanation) => explanation !== null)?.field;
  return [
    `Both start at tick ${from.tick}, world ${from.world}. ` + (play.kind === "fixed"
      ? `Fixed inputs for ${play.ticks} ticks. After a refused one: ${play.refused}`
      : `Policy ${play.policy} plays each branch and reacts to it`),
    ...branches.flatMap(branchText),
    ...(first === null ? ["No difference: every tick is the same"]
      : first.ended !== null ? [`First difference at tick ${first.tick}: "${first.ended}" had already ended`]
      : [`First difference at tick ${first.tick} (${one} | ${other}):`,
        ...first.fields.slice(0, LIMIT).map(({ path, values }) => `  ${path}: ${show(values[0])} | ${show(values[1])}`),
        ...(first.fields.length > LIMIT ? [`  ... ${first.fields.length - LIMIT} more fields`] : []),
        ...(explained ? [`Why ${explained}:`, ...branches.flatMap(({ name }, i) => whyText(name, explanations[i]))] : [])]),
    ...(changedActions.length === 0 ? ["The actions were the same"] : ["Other actions:",
      ...changedActions.slice(0, LIMIT).map(({ tick, actions }) => `  tick ${tick}: ${actionsText(actions[0])} | ${actionsText(actions[1])}`),
      ...(changedActions.length > LIMIT ? [`  ... ${changedActions.length - LIMIT} more ticks`] : [])]),
    control === null ? `Control: ${one} played twice is the same`
      : `CONTROL FAILED: ${one} played twice differs at tick ${control.tick}. The rules read something outside the world, so the differences may not come from the rules`,
  ].join("\n");
}
