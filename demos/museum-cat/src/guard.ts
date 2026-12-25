/** Rules of the guards: their round, what they notice, and what they do about it. */
import { cos, sin } from "../../../runtime/sim/index.ts";
import { CAT, GUARD, NOTICE } from "./config.ts";
import type { Context } from "./game.ts";
import { topAt } from "./footing.ts";
import { darkAt, lampSpot, levelOf, middleOf, tileOf, WALKER } from "./level.ts";
import type { Direction, Level, Point } from "./level.ts";
import { radians, sees, sightOf } from "./sight.ts";
import { distance, towards } from "./state.ts";
import type { Clue, Guard, State } from "./state.ts";
import { facing, turn, turned, turnOf, walk, wayTo } from "./walking.ts";

const TURN = turnOf(GUARD.turn);
const TO_PLAYER: Direction = { dx: Math.SQRT1_2, dy: Math.SQRT1_2 };
const ASIDE_COS = cos(radians(65));
const ASIDE_SIN = sin(radians(65));

/** Looks in each direction of his list for a while. */
function lookAround(guard: Guard): Guard {
  const looking = turn(guard, guard.gaze[0], TURN);
  if (facing(looking, guard.gaze[0]) < 0.999) return looking;
  if (guard.wait > 0) return { ...looking, wait: guard.wait - 1 };
  return { ...looking, gaze: guard.gaze.slice(1), wait: GUARD.gaze };
}

const backToRound = (guard: Guard): Guard => ({ ...guard, doing: "round", path: [], gaze: [], wait: GUARD.gaze, clue: null });

/** Goes to look at the place of his clue. */
const goAndLook = (level: Level, guard: Guard, clue: Clue): Guard =>
  ({ ...guard, doing: "search", clue, path: wayTo(level, WALKER, guard, clue), gaze: [], wait: GUARD.gaze });

/** Whether a colleague on the same round is too near, so that one light would do for both. The later one in the list waits. */
function tooNear(level: Level, guard: Guard, guards: readonly Guard[]): boolean {
  const places = (id: string): string[] => level.rounds[id].map(({ at }) => at.join());
  const mine = places(guard.id);
  return guards.slice(0, guards.findIndex(({ id }) => id === guard.id)).some((other) =>
    other.doing === "round" && distance(guard, other) < GUARD.apart && places(other.id).some((at) => mine.includes(at)));
}

function onRound(level: Level, guard: Guard, guards: readonly Guard[]): Guard {
  // Somebody has switched off the light here. He stops, thinks of the lamp, and goes there.
  const dark = level.dark.length > 0 ? darkAt(level, guard) : null;
  const lamp = dark?.on ? lampSpot(dark) : null;
  if (lamp) return { ...guard, doing: "listen", clue: { ...lamp, what: "click" }, path: [], gaze: [], wait: GUARD.listen };
  if (guard.gaze.length > 0) return lookAround(guard);
  const round = level.rounds[guard.id];
  const { at, look } = round[guard.stop];
  if (guard.path.length > 0) {
    const moved = walk(guard, GUARD.stroll, TURN);
    return moved.path.length > 0 ? moved : { ...moved, stop: (guard.stop + 1) % round.length, gaze: look, wait: GUARD.gaze };
  }
  const [here] = round.filter((_, i) => (i + 1) % round.length === guard.stop);
  if (guards.length > 1 && distance(guard, middleOf(here.at)) < 1 && tooNear(level, guard, guards)) return { ...guard, gaze: [turned(guard, 0, 1)], wait: GUARD.gaze };
  return { ...guard, path: wayTo(level, WALKER, guard, middleOf(at)) };
}

function onSearch(guard: Guard): Guard {
  if (guard.path.length > 0) {
    const moved = walk(guard, GUARD.hurry, TURN);
    if (moved.path.length > 0) return moved;
    const ahead = towards(moved, guard.clue ?? moved, moved);
    return {
      ...moved, wait: GUARD.gaze,
      gaze: [ahead, turned(ahead, ASIDE_COS, ASIDE_SIN), turned(ahead, ASIDE_COS, -ASIDE_SIN)],
    };
  }
  return guard.gaze.length > 0 ? lookAround(guard) : backToRound(guard);
}

function act(level: Level, guard: Guard, guards: readonly Guard[]): Guard {
  switch (guard.doing) {
    case "listen":
    case "nod":
    case "stare": {
      const looking = guard.clue ? turn(guard, towards(guard, guard.clue, guard), TURN) : guard;
      if (guard.wait > 0) return { ...looking, wait: guard.wait - 1 };
      if (guard.doing === "nod") return { ...backToRound(looking), wait: 0 };
      return guard.doing === "listen" && guard.clue ? goAndLook(level, looking, guard.clue) : looking;
    }
    case "search": return onSearch(guard);
    default: return onRound(level, guard, guards);
  }
}

/** Follows what he sees of the cat, or lost of it. */
function watch(level: Level, guard: Guard, { cat }: State): Guard {
  const visible = !cat.asleep && sees(level, guard, { x: cat.x, y: cat.y, z: cat.z + CAT.middle });
  if (!visible) {
    const notice = Math.max(0, guard.notice - NOTICE.fade);
    if (guard.doing !== "stare") return { ...guard, notice };
    if (guard.notice < NOTICE.glimpse || !guard.clue) return { ...backToRound(guard), notice };
    return { ...goAndLook(level, guard, guard.clue), notice };
  }
  const near = 1 - distance(guard, cat) / sightOf(cat.z);
  // Somebody who has heard something does not take the cat for a shadow. Without this, a glimpse made him forget the noise.
  const known = guard.doing === "listen" || guard.doing === "search" ? Math.max(guard.notice, NOTICE.glimpse) : guard.notice;
  const notice = Math.min(NOTICE.full, known + Math.round(NOTICE.far + (NOTICE.near - NOTICE.far) * near));
  const clue: Clue = { x: cat.x, y: cat.y, what: "cat" };
  // Up there he cannot follow. He stands still and does not take his eyes off it.
  if (notice < NOTICE.sure || cat.z >= GUARD.knees) return { ...guard, notice, clue, doing: "stare", path: [], gaze: [], wait: 0 };
  const goal = guard.path.at(-1);
  const [column, row] = tileOf(cat);
  const onIt = guard.doing === "search" && goal && goal[0] === column && goal[1] === row;
  return onIt ? { ...guard, notice, clue } : { ...goAndLook(level, guard, clue), notice };
}

/** A guard who has come to look at a lamp switches it on again. */
function lightsAfter(level: Level, { lights }: State, guards: readonly Guard[], ctx: Context): State["lights"] {
  if (level.dark.length === 0) return lights;
  return lights.map((on, i) => {
    const light = level.lights[i], lamp = lampSpot(light);
    if (on || !light.on || !lamp) return on;
    const found = guards.some(({ doing, path, clue }) => doing === "search" && path.length === 0 && clue?.what === "click" && distance(clue, lamp) < 1);
    if (found) ctx.emit("switched", { light: light.id, on: true });
    return found;
  });
}

export function moveGuards(state: State, ctx: Context): State {
  // After a win he still comes to look. The cat is asleep, so he finds nobody.
  if (state.phase === "caught") return state;
  const level = levelOf(state);
  const guards = state.guards.map((guard) => {
    const watching = watch(level, guard, state);
    if (guard.notice === 0 && watching.notice > 0) ctx.emit("spotted", { guard: guard.id });
    return act(level, watching, state.guards);
  });
  const taker = guards.find((guard) =>
    guard.notice >= NOTICE.full || (!state.cat.asleep && state.cat.z < GUARD.knees && distance(guard, state.cat) < GUARD.touch));
  const lights = lightsAfter(level, state, guards, ctx);
  if (!taker) return { ...state, guards, lights };
  ctx.emit("caught", { guard: taker.id, why: taker.notice >= NOTICE.full ? "seen" : "touched" });
  return {
    ...state, lights, phase: "caught", after: 0,
    // In the middle of a jump, it freezes on what is below it.
    cat: { ...state.cat, pace: "still", wish: null, jump: null, z: topAt(level, state.cat.x, state.cat.y, state.cat.z) },
    guards: guards.map((guard): Guard => guard === taker
      ? { ...guard, doing: "fetch", notice: NOTICE.full, path: wayTo(level, WALKER, guard, state.cat), gaze: [] }
      : guard),
  };
}

/**
 * A guard who hears a noise stops, turns to it, and goes to look. If he has his eyes on the cat already, they stay there,
 * and after the noise he does not take it for a shadow any more: he goes to look when he loses it.
 *
 * Of several who hear it, only the nearest goes. The others keep walking their rounds, so that nobody can empty a room with one meow.
 */
export function hear(state: State, noise: Clue & { readonly reach: number }, ctx: Context): State {
  if (state.phase === "caught") return state;
  const { x, y, what, reach } = noise;
  const first = state.guards.filter((guard) => distance(guard, noise) <= reach)
    .reduce<Guard | null>((best, guard) => (!best || distance(guard, noise) < distance(best, noise) ? guard : best), null);
  return {
    ...state,
    guards: state.guards.map((guard): Guard => {
      if (distance(guard, noise) > reach) return guard;
      if (guard.doing === "stare") return { ...guard, notice: Math.max(guard.notice, NOTICE.glimpse) };
      if (guard.doing === "search" && guard.notice >= NOTICE.sure) return guard;
      ctx.emit("heard", { guard: guard.id, what: noise.what === "cat" ? "meow" : noise.what });
      if (guard !== first) return guard.doing === "round" ? { ...guard, doing: "nod", clue: { x, y, what }, path: [], gaze: [], wait: GUARD.listen } : guard;
      const again = guard.doing === "listen";
      return { ...guard, doing: "listen", clue: { x, y, what }, path: [], gaze: [], wait: again ? guard.wait : GUARD.listen };
    }),
  };
}

/** After he has seen enough: he comes for the cat, picks it up, and walks to the door with it. */
export function fetchCat(state: State, ctx: Context): State {
  if (state.phase !== "caught") return state;
  const level = levelOf(state);
  let { cat } = state;
  const guards = state.guards.map((guard): Guard => {
    if (guard.doing === "fetch") {
      const moved = walk(guard, GUARD.dash, TURN);
      if (distance(moved, cat) > GUARD.touch + 8 && moved.path.length > 0) return moved;
      ctx.emit("lifted", { guard: guard.id });
      return { ...moved, doing: "carry", wait: GUARD.carry, path: wayTo(level, WALKER, moved, level.door) };
    }
    if (guard.doing !== "carry") return guard;
    const moved = guard.wait > GUARD.carry - GUARD.show ? turn(guard, TO_PLAYER, TURN) : walk(guard, GUARD.stroll, TURN);
    cat = { ...cat, x: moved.x, y: moved.y, z: 0, dx: moved.dx, dy: moved.dy };
    return { ...moved, wait: guard.wait - 1 };
  });
  return { ...state, cat, guards };
}
