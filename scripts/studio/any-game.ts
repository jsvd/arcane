/**
 * The adapter for a game of one's own. All of it is worked out from what the game says anyway: its rules, their names and
 * descriptions, its state, and the `draw` that it gives to `registerAgent`. A person can point at each part of the state by
 * name, and at any place in the picture. What is drawn where nobody can guess, so a game can say it in src/studio.ts.
 */
import { draft } from "../../runtime/host/frame.ts";
import { _candidates } from "../../runtime/sim/candidates.ts";
import { _hashWorld, _isObject } from "../../runtime/sim/compare.ts";
import type { SimAgentConfig } from "../../runtime/agent/types.ts";
import type { AnyGame, Fields } from "../../runtime/sim/types.ts";
import type { World } from "../../runtime/sim/index.ts";
import { clearSprites, getCamera, getViewportSize } from "../../runtime/rendering/index.ts";
import type { Place, Point, StudioGame, Thing } from "./game.ts";
import { takeRegistered } from "./registered.ts";

/** Something that a person can point at, as a game describes it. */
type Named = Readonly<{
  /** Default: the name of its field. */
  name?: string;
  /** Its fields in the state, such as "hero" or "enemies.0". Default: the field with its ID. */
  fields?: readonly string[];
  /** Where it is drawn, as the drawing functions take it, and how far it reaches. Null: not in the picture now. */
  at?(state: any): Place | null;
}>;
type Action = Readonly<Record<string, unknown> & { type: string }>;

/** What src/studio.ts of a game can export. Everything has a default. */
export type Names = Readonly<{
  /** By ID, or a function of the state for things that come and go. */
  things?: Readonly<Record<string, Named>> | ((state: any) => Readonly<Record<string, Named>>);
  /** What a new player has to know. */
  goal?: string;
  /** Words for an action and an event. Undefined: the default ones. */
  action?(action: any): string | undefined;
  event?(event: any): string | undefined;
}>;
const NAMES: readonly string[] = ["things", "goal", "action", "event"];

// --- Words ---

/** "maxHp" as "max HP", and "enemyTurn" as "enemy turn". */
export const spoken = (name: string): string =>
  name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().replace(/\b(hp|xp|mp|ap|id|ai|npc)\b/g, (word) => word.toUpperCase()).trim();
const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

const isPlain = (value: unknown): boolean => !_isObject(value);
/** A value in a few words. */
export function textOf(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(Math.round(value * 100) / 100);
  if (typeof value === "string") return value || "empty";
  if (Array.isArray(value)) return value.length === 0 ? "none" : value.length <= 6 && value.every(isPlain) ? value.map(textOf).join(", ") : `${value.length} entries`;
  const entries = Object.entries(value as object);
  return entries.length <= 3 && entries.every(([, one]) => isPlain(one)) ? entries.map(([name, one]) => `${spoken(name)} ${textOf(one)}`).join(", ") : `${entries.length} entries`;
}

/** The parts of a field that are worth a word each, as paths. A place such as `{ x, y }` is one of them. */
function partsOf(value: unknown, path: string, isInside = false): string[] {
  if (!_isObject(value) || Array.isArray(value)) return [path];
  const entries = Object.entries(value);
  const isSmall = isInside && entries.length <= 3 && entries.every(([, one]) => typeof one === "number");
  if (isSmall || entries.length === 0 || entries.length > 12) return [path];
  return entries.flatMap(([name, one]) => partsOf(one, `${path}.${name}`, true));
}
const valueAt = (state: unknown, path: string): any => path.split(".").reduce((at: any, key) => at?.[key], state);
/** What a field is called beside the name of its thing: "state.hero.maxHp" is "max HP". */
function labelOf(path: string): string {
  const names = path.replace(/^state\./, "").split(".").filter((name) => !/^\d+$/.test(name));
  return names.slice(names.length > 1 ? 1 : 0).map(spoken).join(" ");
}

function factsOf(state: any, paths: readonly string[]): string[] {
  const roomOf = (path: string) => path.replace(/(\w+)$/, (name) => `max${sentence(name)}`);
  const taken = new Set(paths.map(roomOf));
  return paths.filter((path) => !taken.has(path)).map((path) => {
    const name = path.split(".").at(-1);
    if (name === "id" || name === "name") return textOf(valueAt(state, path));
    return `${labelOf(path)} ${textOf(valueAt(state, path))}${paths.includes(roomOf(path)) ? ` of ${textOf(valueAt(state, roomOf(path)))}` : ""}`;
  });
}

function change(field: string, from: unknown, to: unknown): string {
  const label = labelOf(field);
  if (Array.isArray(from) && Array.isArray(to) && [...from, ...to].every(isPlain)) {
    const [added, gone] = [to.filter((one) => !from.includes(one)), from.filter((one) => !to.includes(one))];
    const words = [added.length > 0 && `got ${added.map(textOf).join(", ")}`, gone.length > 0 && `lost ${gone.map(textOf).join(", ")}`].filter(Boolean);
    if (words.length > 0) return `${label} ${words.join(" and ")}`;
  }
  const [before, after] = [textOf(from), textOf(to)];
  return before === after ? `${label} changed` : `${label} went from ${before} to ${after}`;
}

const argsText = (fields: Fields, values: Readonly<Record<string, unknown>>): string[] =>
  Object.entries(fields).map(([name, field]) => typeof field === "string" && field !== "string" ? `${spoken(name)} ${textOf(values[name])}` : textOf(values[name]));

// --- The adapter ---

const PLACE = /^place\((\d+),(\d+)\)$/;
/** Fields of the state that a person can point at by name. A state with more needs src/studio.ts. */
const MOST_FIELDS = 12;
/** How far from a thing a finger may be, in pixels of the picture. */
const FINGER = 24;

/** Make the adapter for the game that was just loaded. `names`: what its src/studio.ts exports. */
export function adapt(names: Names): StudioGame {
  const config = takeRegistered();
  const problem = !config ? "does not call registerAgent()"
    : !config.game || !config.world || !config.commit ? "gives no game, world and commit to registerAgent()"
    : !config.draw ? "gives no draw(state) to registerAgent()"
    : !config.game.turnBased ? "is a real-time game, and this page only plays games with turnBased: true" : null;
  if (problem) throw new Error(`src/visual.ts ${problem}. A new game from "arcane new <name> --structured" shows how it is done`);
  const unknown = Object.keys(names).find((name) => !NAMES.includes(name));
  if (unknown) throw new Error(`src/studio.ts exports "${unknown}", and the page knows only ${NAMES.join(", ")}`);

  const { world: live, commit, restore, recording, draw, game } = config as SimAgentConfig<AnyGame> & Required<Pick<SimAgentConfig<AnyGame>, "draw">>;
  /** What the game gave to onFrame(). page.ts puts it there, and Node has no frames. */
  const run: (() => void) | undefined = (globalThis as any).__gameFrame;
  delete (globalThis as any).__gameFrame;
  const { background, minViewport } = draft;
  /** The world of the page that the code of the game goes on from. */
  let given: World<unknown> | null = null;

  const namedIn = (state: any): Readonly<Record<string, Named>> => (typeof names.things === "function" ? names.things(state) : names.things) ?? {};
  const fieldsOf = (id: string, { fields = [id] }: Named): readonly string[] => fields;
  /** Parts of the state that no thing has. */
  function others(state: any): string[] {
    const taken = new Set(Object.entries(namedIn(state)).flatMap(([id, named]) => fieldsOf(id, named)).map((field) => field.split(".")[0]));
    return Object.keys(state).filter((field) => !taken.has(field)).slice(0, MOST_FIELDS);
  }
  const legal = (state: any): Action[] => _candidates(game, state).filter((one) => one.legal).map(({ action }) => action);

  function thing(state: any, id: string): Thing | null {
    const named = Object.hasOwn(namedIn(state), id) ? namedIn(state)[id] : Object.hasOwn(state, id) ? {} : null;
    if (named) {
      const paths = fieldsOf(id, named).filter((field) => valueAt(state, field) !== undefined).flatMap((field) => partsOf(valueAt(state, field), `state.${field}`));
      const words = factsOf({ state }, paths);
      return { id, name: named.name ?? sentence(spoken(id)), words, fields: paths };
    }
    if (!PLACE.test(id)) return null;
    return { id, name: "This place", words: [summary(state)], fields: Object.keys(state).flatMap((field) => partsOf(state[field], `state.${field}`)) };
  }
  const things = (state: any): string[] => [...Object.keys(namedIn(state)), ...others(state)];
  const summary = (state: any): string => things(state).slice(0, 3).map((id) => {
    const { name, words } = thing(state, id)!;
    // A part of the state says its own name
    return namedIn(state)[id] ? `${name}: ${words.slice(0, 2).join(", ")}` : sentence(words[0] ?? "");
  }).join(" · ");

  function placeOf(state: any, id: string): Place | null {
    const [, x, y] = PLACE.exec(id) ?? [];
    if (x !== undefined) {
      const { width, height } = getViewportSize();
      return { x: Number(x) / 100 * width, y: Number(y) / 100 * height, screenSpace: true };
    }
    return namedIn(state)[id]?.at?.(state) ?? null;
  }

  return {
    title: sentence(spoken(game.id)), game, background, minViewport,
    goal: names.goal ?? "Play with the buttons here, or with the keys of the game.",
    start: recording?.().start ?? { world: live() },
    over(state) {
      if (legal(state).length > 0) return null;
      const reasons = _candidates(game, state).map(({ action: { type, ...args } }) => game.actions[type].available?.(state, args));
      const [reason] = reasons.filter((one) => typeof one === "string");
      return `${reason ?? "No action is possible any more"}.`;
    },
    thing, things, placeOf,
    pick(state, point, screen) {
      const near = Object.keys(namedIn(state)).flatMap((id) => {
        const place = placeOf(state, id);
        if (!place) return [];
        const from = place.screenSpace ? screen : point;
        const slack = place.screenSpace ? FINGER : FINGER / getCamera().zoom;
        const far = Math.hypot(place.x - from.x, place.y - from.y);
        return far <= Math.max(place.r ?? 0, slack) ? [{ id, far }] : [];
      }).sort((a, b) => a.far - b.far);
      if (near[0]) return near[0].id;
      const { width, height } = getViewportSize();
      const percent = (at: number, size: number) => Math.min(100, Math.max(0, Math.round(at / size * 100)));
      return `place(${percent(screen.x, width)},${percent(screen.y, height)})`;
    },
    tap: () => null,
    buttons: legal,
    draw(state) {
      clearSprites();
      draw(state);
    },
    ...(run ? { frame(world: World<unknown>) {
      if (world !== given) {
        // After its own action the game is there already, with its messages and its movement
        if (_hashWorld(world) !== _hashWorld(live())) {
          if (restore) restore(world);
          else commit({ world, events: [], applied: [], rejected: [] });
        }
        given = world;
      }
      const before = live();
      run();
      const after = live();
      if (after === before) return null;
      given = null;
      const steps = after.tick - before.tick;
      const ticks = recording?.().ticks ?? [];
      return steps > 0 && ticks.length >= steps ? { actions: ticks.slice(-steps).flat() } : { jumped: after };
    } } : {}),
    say: {
      action: (action: Action) => names.action?.(action) ?? sentence([spoken(action.type), ...argsText(game.actions[action.type].args ?? {}, action)].join(" ")),
      about: ({ type }: Action) => game.actions[type].description,
      event(event: any) {
        const words = names.event?.(event);
        if (words !== undefined) return words.replace(/\.$/, "");
        const values = argsText(game.events?.[event.type] ?? {}, event);
        return sentence(spoken(event.type)) + (values.length > 0 ? `: ${values.join(", ")}` : "");
      },
      change, state: summary,
    },
  };
}
