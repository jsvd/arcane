// Set while `setup` and `step` run a game's rules. Functions that read something outside the world
// refuse to run then. Their answers cannot be recorded, so no replay could be trusted.
type RuleScope = { active: boolean };
export const _ruleScope: RuleScope = { active: false };

// Call part of a game outside a step, such as a guard, with the same limits as inside one.
export function _asRule<T>(run: () => T): T {
  const nested = _ruleScope.active;
  _ruleScope.active = true;
  try {
    return run();
  } finally {
    _ruleScope.active = nested;
  }
}

// Drawing is no rule. This is for a function that draws and is called to see what it reads.
export function _outsideRules<T>(run: () => T): T {
  const nested = _ruleScope.active;
  _ruleScope.active = false;
  try {
    return run();
  } finally {
    _ruleScope.active = nested;
  }
}

// A script that `arcane dev` stopped because it hung may have been in a rule. Its `finally` blocks did not run.
// Call this where the host calls into the game, which never happens inside a rule.
export function _leaveStoppedRule(): void {
  _ruleScope.active = false;
}

function refuse(call: string, why: string): void {
  if (_ruleScope.active) throw new Error(`${call}() cannot be used in a rule. ${why}`);
}

export function _refuseDeviceInRule(call: string): void {
  refuse(call, "Its answer depends on the machine and the moment, so a replay would differ. " +
    "Read it outside the rules and pass the value in, as an action or a start option");
}

export function _refuseEffectInRule(call: string): void {
  refuse(call, "It would happen again in every replay, seek and preview. " +
    "Emit an event, and do this when a step returns it");
}

// Native physics is outside the world, so a game that has some cannot go back to another tick.
export const _physicsWorld: { exists: boolean } = { exists: false };

// Set while a branch is the live game. Its saves would replace those of the game that waits.
export const _branchScope: { live: string | null } = { live: null };

export function _refusePhysicsInRule(call: string): void {
  refuse(call, "Native physics keeps its bodies outside the world, so saves and recordings miss them. " +
    "Keep positions in the state and use aabbOverlap or circleAABBResolve, " +
    "or run physics outside the game and pass its results in as an action");
}
