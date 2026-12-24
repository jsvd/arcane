/** What shows how the game goes: the runs that `arcane explain` and `arcane impact` play to see who writes a field, and traces as text. */
import { checked, createRecorder, createWorld, step } from "../../runtime/sim/index.ts";
import type { ManifestOptions, Recording, World } from "../../runtime/sim/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { routes } from "./routes.ts";
import type { Action, Route } from "./routes.ts";

/** Play a list of actions from the start. Actions that the rules refuse are left out. */
export function record(actions: readonly Action[]): Recording<typeof encounter> {
  const recorder = createRecorder(encounter, { seed: 1 });
  for (const action of actions) recorder.record(step(encounter, recorder.world, [action]));
  return recorder.recording();
}

export const evidence = (): ManifestOptions<typeof encounter> => ({
  runs: Object.fromEntries((Object.keys(routes) as Route[]).map((name) =>
    [name, { recording: record(routes[name]), test: "demos/two-storey-encounter/encounter.test.ts" }])),
  // What encounter-view.ts and the HUD draw. Written by hand, because drawing only runs in a frame.
  views: { screen: ["state.space.solids", "state.hero.at", "state.hero.hp", "state.hero.equipment", "state.guard.at", "state.guard.hp", "state.guard.dazed", "state.guard.seen", "state.bat.at", "state.bat.hp", "state.bat.rest", "state.key", "state.phase"] },
});

const spotText = ({ surface, gx, gy }: Spot): string => `${surface}(${gx},${gy})`;

export const wornText = ({ hero: { equipment: { hand, arm } } }: Pick<Encounter, "hero">): string => [hand, arm].filter(Boolean).join("+") || "bare";

/** One line about a world. It stays comparable when the shape of the state changes: new parts go at the end. */
export function traceLine({ tick, state: { hero, guard, bat, key, phase } }: World<Encounter>): string {
  return `${tick}  hero ${spotText(hero.at)} ${hero.hp} ${wornText({ hero })}  guard ${spotText(guard.at)} ${guard.hp}${guard.dazed ? ` dazed ${guard.dazed}` : ""}`
    + `  key ${typeof key === "string" ? key : spotText(key)}  ${phase}`
    + `  bat ${bat.hp ? spotText(bat.at) : "dead"}${bat.rest ? ` rests ${bat.rest}` : ""}`;
}

/** Play actions and return a line for the start and for each turn. A refused action adds its reason. */
export function traceOf(actions: readonly Action[], start = createWorld(encounter, { seed: 1 })): string[] {
  const lines = [traceLine(start)];
  let world = start;
  for (const action of actions) {
    const { world: next, rejected } = step(checked(encounter), world, [action]);
    lines.push(rejected.length ? `refused ${action.type}: ${rejected[0].reason}` : traceLine(next));
    world = next;
  }
  return lines;
}
