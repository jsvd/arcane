// A project folder of the trial as a game that can be played from here, the same way for each arm.
import { registerHooks } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, next) {
    const [, module] = /^@arcane\/runtime\/(\w+)$/.exec(specifier) ?? [];
    if (!module) return next(specifier, context);
    const path = new URL(context.parentURL).pathname;
    return next(pathToFileURL(join(path.slice(0, path.indexOf(`${sep}src${sep}`)), "runtime", module, "index.ts")).href, context);
  },
});

export const ACTIONS = ["equip", "focus", "up", "down", "left", "right", "drink"];

/** `start(modules)`, `act(state, action)`, which gives the same state for a refused action, and `view(state)`. */
export async function openProject(project) {
  const load = (path) => import(pathToFileURL(join(project, "src", path)).href);
  const view = (game, focus, equipment, armor, poison) => ({
    turn: game.turn, phase: game.phase, heroHp: game.player.hp, hero: game.player.pos, equipment, focus,
    skeletonHp: game.entities[0].hp, skeleton: game.entities[0].pos, armor: armor?.points, poison: poison?.turns, antidotes: poison?.antidotes,
    messages: game.messages,
  });
  if (!existsSync(join(project, "src/modules/game.ts"))) {
    const { createEncounter, stepEncounter } = await load("encounter.ts");
    return {
      start: (modules) => createEncounter(modules),
      act: (state, action) => { const next = stepEncounter(state, action); return next.game === state.game ? state : next; },
      view: ({ game, effectTurns, equipment, armor, poison }) => view(game, effectTurns, equipment, armor, poison),
    };
  }
  const [{ encounter, focusLeft }, { armor }, { poison }, { hardEncounter }, { combine, createWorld, step }] = await Promise.all([
    load("encounter.ts"), load("modules/armor.ts"), load("modules/poison.ts"), load("modules/game.ts"),
    import(pathToFileURL(join(project, "runtime/sim/index.ts")).href)]);
  const only = { armor: combine(encounter, [armor]), poison: combine(encounter, [poison]), both: hardEncounter };
  const actionOf = (action) => ["equip", "focus", "drink"].includes(action) ? { type: action } : { type: "move", direction: action };
  return {
    start(modules = { armor: true, poison: true }) {
      const game = modules.armor && modules.poison ? only.both : modules.poison ? only.poison : modules.armor ? only.armor : encounter;
      return { game, world: createWorld(game, { seed: 1 }) };
    },
    act({ game, world }, action) {
      const next = step(game, world, [actionOf(action)]);
      return next.rejected.length > 0 ? arguments[0] : { game, world: next.world };
    },
    view: ({ world: { state } }) => view(state.game, focusLeft(state), state.equipment, state.armor, state.poison),
  };
}

/** The lines of a rule, from the first one that has `first`: a registered object up to its brace, a function, or a statement. */
export function blockOf(project, file, first) {
  const lines = readFileSync(join(project, file), "utf8").split("\n");
  const from = lines.findIndex((line) => line.includes(first));
  if (from < 0 || lines.slice(from + 1).some((line) => line.includes(first))) throw new Error(`"${first}" is not in ${file} exactly once`);
  const indentOf = (line) => /^\s*/.exec(line)[0].length;
  const indent = indentOf(lines[from]), start = lines[from].trim();
  const ends = start.startsWith("id:") ? (line, i) => indentOf(lines[i + 1]) < indent
    : start.endsWith("{") ? (line) => indentOf(line) === indent && line.trim().startsWith("}")
      : (line) => line.endsWith(";");
  let to = from;
  while (!ends(lines[to], to)) to++;
  return { file, from: from + 1, to: to + 1 };
}
