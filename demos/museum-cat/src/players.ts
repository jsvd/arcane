/**
 * Scripted players, to measure levels. They get no more than a person has: they look at the state and hold keys.
 *
 * - `careless` knows where the vases are and walks there on the shortest way, whoever is looking.
 * - `watchful` has never seen the level. It stays out of the light that it sees now, guesses where a guard will be in a
 *   second, runs when it is seen, and tries the lamp or a meow when nothing else comes to its mind.
 *
 * The good player who knows a level is a way of `pilot.ts` with time to think, see `measure.ts`.
 */
import type { Rng } from "../../../runtime/state/index.ts";
import { lampInReach, onCushion, pat, vaseInReach } from "./cat.ts";
import { CAT, DOG, GUARD, MEOW, PACES, T, TICK_RATE } from "./config.ts";
import type { Context } from "./game.ts";
import { landingOf } from "./jump.ts";
import { lampSpot, levelOf } from "./level.ts";
import type { Point } from "./level.ts";
import { keysTowards } from "./pilot.ts";
import { nearestPlace, routesOf, wayBetween } from "./routes.ts";
import type { Routes, Step } from "./routes.ts";
import { sees } from "./sight.ts";
import { distance, startOf, towards } from "./state.ts";
import type { Guard, Spot, State } from "./state.ts";

/** Asked once for each tick: which keys are down now. */
export type Player = (state: State) => readonly string[];

const NOBODY = { emit: () => {} } as unknown as Context;
const starts = new Map<string, State>();
const startFor = ({ level }: State): State => {
  let start = starts.get(level);
  if (!start) starts.set(level, start = startOf(level));
  return start;
};

const pushes = new Map<string, readonly number[]>();
/** The places from which a vase can be pushed down, as it stands at the start. */
function placesFor(state: State, routes: Routes, vase: string): readonly number[] {
  const key = `${state.level} ${vase}`;
  let places = pushes.get(key);
  if (!places) {
    const start = startFor(state);
    places = routes.places.flatMap((place, i) => {
      let now: State = { ...start, phase: "playing", cat: { ...start.cat, ...place, asleep: false, jump: null } };
      for (let n = 0; n < 9; n++) {
        if (vaseInReach(now)?.id !== vase) return [];
        now = pat(now, NOBODY);
        if (now.vases.some(({ id, phase }) => id === vase && phase === "falls")) return [i];
      }
      return [];
    });
    if (places.length === 0) throw new Error(`Nobody can push the vase "${vase}" down in ${state.level}`);
    pushes.set(key, places);
  }
  return places;
}

/** Keys for the first step of a way. */
function keysAlong(state: State, routes: Routes, way: readonly Step[], from: number): readonly string[] {
  const { cat } = state;
  if (cat.jump || from < 0) return [];
  const here = routes.places[from];
  if (way.length === 0) return distance(cat, here) > 5 ? keysTowards(cat, here) : [];
  const [step] = way;
  if (!step.jump) {
    // From between two places, it goes straight to the next one if that is not a way back.
    return keysTowards(cat, routes.places[step.to]);
  }
  const to = routes.places[step.to];
  const landing = landingOf(state);
  // Before anything else: the step that turns the cat to the jump can lead it off its place
  if (landing && landing.z === to.z && distance(landing, to) < T / 2) return ["Space"];
  if (distance(cat, here) > 5) return keysTowards(cat, here);
  return keysTowards({ x: 0, y: 0 }, { x: step.jump.dx * T, y: step.jump.dy * T });
}

/** Beside a vase: pats, or goes the last bit until its paw gets there. */
function patting(state: State): readonly string[] {
  if (vaseInReach(state)) return ["e"];
  const vases = state.vases.filter(({ phase }) => phase === "stands");
  return vases.length === 0 ? [] : keysTowards(state.cat, vases.reduce((a, b) => (distance(state.cat, b) < distance(state.cat, a) ? b : a)));
}

/** In front of its bed: the last steps to the middle of the cushion. */
function toBed(state: State): readonly string[] | null {
  const { cushion } = levelOf(state);
  const far = distance(state.cat, cushion);
  return state.cat.z === 0 && !state.cat.asleep && far < 34 ? (far > 6 ? keysTowards(state.cat, cushion) : []) : null;
}

/** Walks over the places of a level to a goal, and plans again when something has changed. */
function walker() {
  let steps: readonly Step[] = [];
  let from = -1;
  return {
    plan(state: State, goals: ReadonlySet<number>, price?: (place: number, ticks: number) => number): boolean {
      const routes = routesOf(state, startFor(state));
      from = nearestPlace(routes, state.cat);
      const way = wayBetween(routes, from, (place) => goals.has(place), price);
      steps = way ?? [];
      return way !== null;
    },
    keys(state: State): readonly string[] {
      const routes = routesOf(state, startFor(state));
      const at = (place: Spot): boolean => place.z === state.cat.z && distance(place, state.cat) < 5;
      while (steps.length > 0 && !state.cat.jump && at(routes.places[steps[0].to])) { from = steps[0].to; steps = steps.slice(1); }
      return keysAlong(state, routes, steps, from);
    },
    leadsToBed(state: State): boolean {
      const routes = routesOf(state, startFor(state));
      const end = routes.places[steps.at(-1)?.to ?? from];
      return end !== undefined && onCushion(levelOf(state), end);
    },
    arrived: (state: State): boolean => steps.length === 0 && from >= 0 && distance(state.cat, routesOf(state, startFor(state)).places[from]) <= 5,
  };
}

const cushionPlaces = (state: State, routes: Routes): ReadonlySet<number> =>
  new Set(routes.places.flatMap((place, i) => (onCushion(levelOf(state), place) && distance(place, levelOf(state).cushion) < 24 ? [i] : [])));

export function careless(rng: Rng): Player {
  const go = walker();
  let wait = rng.int(20, 12 * TICK_RATE);
  let clock = 0;
  return (state) => {
    if (state.phase !== "playing") { wait = rng.int(20, 12 * TICK_RATE); return []; }
    if (wait-- > 0) return [];
    const routes = routesOf(state, startFor(state));
    const left = state.vases.filter(({ phase }) => phase === "stands");
    if (state.cat.jump) return [];
    if (clock++ % 12 === 0 || go.arrived(state)) {
      go.plan(state, left.length > 0 ? new Set(left.flatMap(({ id }) => placesFor(state, routes, id))) : cushionPlaces(state, routes));
      }
    if (go.arrived(state)) return left.length > 0 ? patting(state) : toBed(state) ?? [];
    return go.keys(state);
  };
}

/** How long a person needs to see what has changed, how far ahead he guesses, and after how long he tries something else. */
const PATIENCE = 11 * TICK_RATE;

/** Who plays the first time, with a thumb: sees everything half a second late, hardly guesses ahead, and sneaks only past the dog. */
export const newcomer = (rng: Rng): Player => lookingOut(rng, { LATE: 30, AHEAD: 30, sneaks: false });
export const watchful = (rng: Rng): Player => lookingOut(rng, { LATE: 14, AHEAD: 70, sneaks: true });

function lookingOut(rng: Rng, { LATE, AHEAD, sneaks }: { LATE: number; AHEAD: number; sneaks: boolean }): Player {
  const go = walker();
  const past: (readonly Guard[])[] = [];
  let wait = rng.int(20, 6 * TICK_RATE), clock = 0, stuck = 0, hurry = 0, broken = 0, tries = 0;
  let trick: "lamp" | "meow" | null = null;
  let tricks = 0;
  let avoid: { at: Point; until: number } | null = null;
  let pawed = false, atVase = false, sleepy = false;
  return (state) => {
    if (state.phase !== "playing" || state.tries !== tries) {
      tries = state.tries; past.length = 0; stuck = 0; trick = null; avoid = null; broken = 0;
      wait = rng.int(20, 6 * TICK_RATE);
      return [];
    }
    past.push(state.guards);
    if (past.length > LATE) past.shift();
    if (wait-- > 0) return [];
    clock++;
    const { cat } = state;
    if (cat.jump) return [];
    const level = levelOf(state);
    const routes = routesOf(state, startFor(state));
    const guards = past[0];

    /** Whether a guard may see the cat there in so many ticks. */
    const danger = (place: Spot, ticks: number): boolean => guards.some((guard) => {
      const ahead = guard.path.length > 0 ? (Math.min(ticks + LATE, AHEAD) / TICK_RATE) * (guard.doing === "search" ? GUARD.hurry : GUARD.stroll) : 0;
      const then: Guard = { ...guard, x: guard.x + guard.dx * ahead, y: guard.y + guard.dy * ahead };
      return [guard, then].some((one) => {
        const far = distance(one, place);
        if (far < 1.05 * T && place.z < GUARD.knees) return true;
        const way = towards(one, place, one);
        return way.dx * one.dx + way.dy * one.dy > 0.74 && sees(level, { ...one, ...way }, { x: place.x, y: place.y, z: place.z + CAT.middle });
      });
    });
    const left = state.vases.filter(({ phase }) => phase === "stands");
    if (state.vases.length - left.length !== broken) { broken = state.vases.length - left.length; stuck = 0; trick = null; }

    // In bed it stays until everybody has gone back to his round.
    if (cat.asleep && (danger(cat, 0) || guards.some((guard) => distance(guard, cat) < 3 * T) || guards.some(({ doing }) => doing !== "round"))) return [];
    if (sleepy && !cat.asleep) {
      const bed = toBed(state);
      if (bed) return bed;
    }
    sleepy = false;

    const inDanger = !cat.asleep && danger(cat, 0);
    if (clock % 8 === 0 || go.arrived(state)) {
      const price = (place: number, ticks: number): number => {
        const spot = routes.places[place];
        const lit = danger(spot, ticks);
        const quiet = state.dogs.some((dog) => dog.doing === "sleeps" && distance(dog, spot) < DOG.ears) ? 14 : 0;
        const away = avoid && state.clock < avoid.until && distance(avoid.at, spot) < 3 * T ? 25 : 0;
        if (inDanger) return (lit ? 40 : 0) + quiet;
        return quiet + away + (lit ? (ticks < AHEAD ? Infinity : 30) : 0);
      };
      atVase = false;
      if (inDanger) {
        const safe = new Set(routes.places.flatMap((place, i) => (!danger(place, 40) ? [i] : [])));
        for (const place of cushionPlaces(state, routes)) safe.add(place);
        go.plan(state, safe, price);
        sleepy = go.leadsToBed(state);
        hurry = 30;
      } else {
        const lamp = trick === "lamp" ? level.lights.findIndex((light, i) => light.lamp && state.lights[i]) : -1;
        const spot = lamp >= 0 ? lampSpot(level.lights[lamp])! : null;
        // It calls him from where he hears it, does not see it, and is not near to what it wants.
        const callFrom = (place: Spot): boolean => !danger(place, 60)
          && guards.some((guard) => distance(guard, place) < 0.92 * MEOW.heard && distance(guard, place) > 2.5 * T)
          && left.every((vase) => distance(vase, place) > 3 * T);
        const calls = trick === "meow" ? routes.places.flatMap((place, i) => (callFrom(place) ? [i] : [])) : [];
        // Best from above, where he does not find it, and then over his head.
        const above = calls.filter((i) => routes.places[i].z >= 100);
        const goals = trick === "meow" ? new Set(above.length > 0 ? above : calls)
          : spot
          ? new Set(routes.places.flatMap((place, i) => (place.z === 0 && lampInReach({ ...state, cat: { ...cat, ...place } }) === lamp ? [i] : [])))
          : left.length > 0 ? new Set(left.flatMap(({ id }) => placesFor(state, routes, id))) : cushionPlaces(state, routes);
        // Somebody comes to look, or will: up on a shelf, into bed, or just far away, until all is quiet.
        const falling = state.vases.filter(({ phase }) => phase === "falls").map((vase) => ({ clue: vase as Point }));
        const coming = [...guards.filter(({ doing, clue }) => clue && (doing === "listen" || doing === "search")), ...falling];
        const called = avoid !== null && state.clock < avoid.until && falling.length === 0;
        const way = (left.length > 0 || cat.z >= 100) && coming.length > 0 && !called ? false : go.plan(state, goals, price);
        if (!way && coming.length > 0) {
          const beds = cushionPlaces(state, routes);
          const refuge = new Set(routes.places.flatMap((place, i) => (beds.has(i) || (!danger(place, 60)
            && (place.z >= 100 || (coming.every(({ clue }) => distance(clue!, place) > 4.2 * T) && guards.every((guard) => distance(guard, place) > 3.5 * T)))) ? [i] : [])));
          if (go.plan(state, refuge, price)) {
            sleepy = go.leadsToBed(state);
            return go.arrived(state) ? [] : go.keys(state);
          }
        }
        if (way && go.arrived(state) && trick === "meow") {
          trick = null; stuck = 0;
          avoid = { at: { x: cat.x, y: cat.y }, until: state.clock + 400 };
          return ["m"];
        }
        if (way && go.arrived(state) && spot) {
          trick = null; stuck = 0;
          pawed = !pawed;
          return pawed ? ["e"] : [];
        }
        atVase = trick === null && way && go.arrived(state) && left.length > 0;
        stuck += way ? 0 : clock % 8 === 0 ? 8 : 1;
        if (!way && stuck > PATIENCE) {
          stuck = 0;
          tricks++;
          trick = trick === null ? (level.lights.some((light, i) => light.lamp && state.lights[i]) && tricks % 2 === 1 ? "lamp" : "meow") : null;
        }
      }
    }
    pawed = false;
    if (atVase && !inDanger) return patting(state);
    if (left.length === 0 && toBed(state)) { sleepy = true; return toBed(state)!; }
    const keys = go.keys(state);
    if (keys.length === 0 || keys.includes("Space")) return keys;
    if (hurry > 0) { hurry--; return keys; }
    const near = (sneaks && guards.some((guard) => distance(guard, cat) < PACES.walk.heard + 0.6 * T)) || state.dogs.some((dog) => dog.doing === "sleeps" && distance(dog, cat) < DOG.ears + 0.3 * T);
    return near ? [...keys, "Shift"] : keys;
  };
}
