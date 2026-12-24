// Set while `setup` and `step` run a game's rules. Functions that read something outside the world
// refuse to run then. Their answers cannot be recorded, so no replay could be trusted.
type RuleScope = { active: boolean };
export const _ruleScope: RuleScope = { active: false };

function refuse(call: string, why: string): void {
  if (_ruleScope.active) throw new Error(`${call}() cannot be used in a rule. ${why}`);
}

export function _refuseDeviceInRule(call: string): void {
  refuse(call, "Its answer depends on the machine and the moment, so a replay would differ. " +
    "Read it outside the rules and pass the value in, as an action or a start option");
}

export function _refusePhysicsInRule(call: string): void {
  refuse(call, "Native physics keeps its bodies outside the world, so saves and recordings miss them. " +
    "Keep positions in the state and use aabbOverlap or circleAABBResolve, " +
    "or run physics outside the game and pass its results in as an action");
}
