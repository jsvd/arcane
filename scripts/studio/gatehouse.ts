/** The gatehouse for the studio: names, words, picking and drawing. The rules and the drawing are those of the demo. */
import { drawEncounter, openView, pointedAt, topOf, VIEW } from "../../demos/two-storey-encounter/encounter-view.ts";
import { BAT_HP, encounter, GUARD_HP, HERO_HP, MOVERS, others, same } from "../../demos/two-storey-encounter/encounter.ts";
import type { Encounter } from "../../demos/two-storey-encounter/encounter.ts";
import { gatehouse } from "../../demos/two-storey-encounter/level.ts";
import type { Action } from "../../demos/two-storey-encounter/routes.ts";
import { legalActions } from "../../runtime/sim/index.ts";
import { bodyAt, findSpacePath, inReach, spaceToPixels, supports, tileArea, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import type { Point, StudioGameOf, Thing } from "./game.ts";

const { places } = gatehouse;
const isSpot = (value: unknown): value is Spot => typeof value === "object" && value !== null && "surface" in value;
const spotId = ({ surface, gx, gy }: Spot): string => `${surface}(${gx},${gy})`;
const turns = (n: number): string => n === 1 ? "1 turn" : `${n} turns`;

/** The name of a place, as in "to the gate". */
function placeName(spot: Spot): string {
  if (same(spot, places.gate)) return "the gate";
  if (same(spot, places.crack)) return "the cracked tile";
  if (spot.surface.startsWith("stairs.")) return `step ${spot.surface.slice("stairs.".length)} of the stairs`;
  if (spot.surface === "upper" && spot.gx === 4 && spot.gy === 0) return "the head of the stairs";
  return `the ${spot.surface === "upper" ? "upper" : "ground"} floor, column ${spot.gx + 1}, row ${spot.gy + 1}`;
}
const where = (spot: Spot): string => `${/^the (gate|head)/.test(placeName(spot)) ? "at" : "on"} ${placeName(spot)}`;

const isWhole = ({ space }: Encounter): boolean =>
  supports(space.solids.find(({ id }) => id === "upper")!, tileArea(places.crack.gx, places.crack.gy));

/** Where a thing is, or null for one that is not in the game. */
function spotOf(state: Encounter, id: string): Spot | null {
  if (id === "hero" || id === "guard" || id === "bat") return state[id].at;
  if (id === "key") return typeof state.key === "string" ? state[state.key].at : state.key;
  if (id === "gate" || id === "crack") return places[id];
  const [, surface, gx, gy] = /^(.+)\((\d+),(\d+)\)$/.exec(id) ?? [];
  if (surface === undefined || !state.space.solids.some((solid) => solid.id === surface)) return null;
  return { surface, gx: Number(gx), gy: Number(gy) };
}

/** Where the key is drawn while someone has it: over their head. The picking of the demo does not know it there. */
function keyOverhead(state: Encounter): Point | null {
  if (typeof state.key !== "string") return null;
  const { at } = state[state.key];
  const { x, y } = spaceToPixels(at.gx * T + T / 2, at.gy * T + T / 2, topOf(state, at.surface), VIEW);
  return { x, y: y - (state.key === "hero" ? 49 : state.guard.dazed ? 29 : 53) };
}

function thing(state: Encounter, id: string): Thing | null {
  const { hero, guard, bat, key } = state;
  switch (id) {
    case "hero": return {
      id, name: "The hero", fields: ["state.hero.hp", "state.hero.equipment", "state.hero.at"],
      words: [`${hero.hp} of ${HERO_HP} HP`, where(hero.at), [hero.equipment.hand ? "sword in hand" : "bare hands", ...(hero.equipment.arm ? ["shield on the arm"] : []), ...(key === "hero" ? ["has the key"] : [])].join(", ")],
    };
    case "guard": return {
      id, name: "The guard", fields: ["state.guard.hp", "state.guard.at", "state.guard.dazed", "state.guard.seen"],
      words: guard.hp === 0 ? ["dead", where(guard.at)] : [
        `${guard.hp} of ${GUARD_HP} HP`, where(guard.at),
        guard.dazed ? `dazed for ${turns(guard.dazed)} more` : guard.seen ? `has seen the hero ${where(guard.seen)}` : "has not seen the hero",
        ...(key === "guard" ? ["has the key"] : []),
      ],
    };
    case "bat": return {
      id, name: "The bat", fields: ["state.bat.hp", "state.bat.at", "state.bat.rest"],
      words: bat.hp === 0 ? ["dead"] : [`${bat.hp} of ${BAT_HP} HP`, where(bat.at), bat.rest ? `rests for ${turns(bat.rest)} more` : "comes when it sees the hero"],
    };
    case "key": return { id, name: "The key", fields: ["state.key"], words: [typeof key === "string" ? `the ${key} has it` : `lies ${where(key)}`] };
    case "gate": return { id, name: "The gate", fields: ["state.phase"], words: [state.phase === "escaped" ? "open" : "locked. It takes the key"] };
    case "crack": return { id, name: "The cracked tile", fields: ["state.space"], words: [isWhole(state) ? "whole. It breaks when someone smashes it from beside" : "broken. There is a hole"] };
  }
  const spot = spotOf(state, id);
  return spot && { id, name: "The floor", fields: ["state.space"], words: [where(spot)] };
}

function change(field: string, from: unknown, to: unknown): string {
  if (field.endsWith(".hp")) return to === 0 ? "died" : Number(to) < Number(from) ? `lost ${Number(from) - Number(to)} HP` : `went from ${from} to ${to} HP`;
  if (field.endsWith(".at") && isSpot(to)) return `went to ${placeName(to)}`;
  if (field.endsWith(".dazed")) return to === 0 ? "got up" : Number(to) > Number(from) ? "fell and is dazed" : `gets up in ${turns(Number(to))}`;
  if (field.endsWith(".rest")) return to === 0 ? "is rested" : Number(to) > Number(from) ? "flew off to rest" : `rests for ${turns(Number(to))} more`;
  if (field.endsWith(".seen")) return isSpot(to) ? (from === null ? "saw the hero" : `saw the hero ${where(to)}`) : "lost sight of the hero";
  if (field.endsWith(".equipment")) return "changed what it wears";
  if (field === "state.key") return typeof to === "string" ? `went to the ${to}` : "fell to the floor";
  if (field === "state.space") return "broke";
  if (field === "state.phase") return to === "escaped" ? "opened" : "changed";
  return "changed";
}

/** Corners of the building, and room for heads and a wall. */
const corners = [[0, 0, 4 * T], [5.25 * T, 0, 4 * T], [0, 5 * T, 0], [5.25 * T, 5.25 * T, -T / 2]].map(([x, y, z]) => spaceToPixels(x, y, z, VIEW));

export const studioGame: StudioGameOf<typeof encounter> = {
  title: "The Gatehouse",
  goal: "Get the key and leave through the gate. Tap a place to walk towards it.",
  over: ({ phase }) => phase === "playing" ? null : phase === "escaped" ? "You are out." : "The hero is dead.",
  game: encounter,
  thing,
  things: ({ bat }) => ["hero", "guard", ...(bat.hp > 0 ? ["bat"] : []), "key", "gate", "crack"],
  pick(state, { x, y }) {
    const key = keyOverhead(state);
    if (key && Math.abs(x - key.x) <= 13 && Math.abs(y - key.y) <= 9) return "key";
    const target = pointedAt(state, openView(state, "auto"), x, y);
    if (target === null || typeof target === "string") return target;
    if (typeof state.key === "object" && same(state.key, target)) return "key";
    if (same(target, places.gate)) return "gate";
    return same(target, places.crack) && isWhole(state) ? "crack" : spotId(target);
  },
  placeOf(state, id) {
    const key = id === "key" ? keyOverhead(state) : null;
    if (key) return key;
    const spot = spotOf(state, id)!;
    const body = id === "hero" || id === "guard" || id === "bat" ? (id === "guard" && state.guard.dazed ? 16 : MOVERS[id].height / 2) : 0;
    return spaceToPixels(spot.gx * T + T / 2, spot.gy * T + T / 2, topOf(state, spot.surface) + body, VIEW);
  },
  tap(state, id) {
    const { hero, guard, key, space } = state;
    if ((id === "guard" || id === "bat") && inReach(space, MOVERS[id], state[id].at, bodyAt(space, MOVERS.hero, hero.at))) {
      return id === "guard" && guard.dazed && key === "guard" ? { type: "steal" } : { type: "attack", target: id };
    }
    const goal = spotOf(state, id);
    if (!goal || id === "hero" || same(goal, hero.at)) return same(hero.at, places.gate) ? { type: "leave" } : { type: "wait" };
    const target = id === "guard" || id === "bat" ? id : "hero";
    const step = findSpacePath(space, MOVERS.hero, hero.at, goal, { obstacles: others(state, "hero", target) }).path[1];
    return step && !(same(step, goal) && target !== "hero") ? { type: "walk", ...step } : null;
  },
  buttons: (state) => legalActions(encounter, state).filter(({ type }) => type !== "walk") as Action[],
  draw(state, marked, isLit) {
    const spot = marked === null ? null : spotOf(state, marked);
    drawEncounter(state, { path: spot ? [spot] : [], light: isLit ? "rays" : "off" });
  },
  files: { drawing: ["art.ts", "encounter-view.ts"], elsewhere: ["encounter-visual.ts"] },
  bounds: { left: corners[2].x - 6, right: corners[1].x + 6, top: corners[0].y - 10, bottom: corners[3].y + 4 },
  background: rgb(69, 85, 101),
  say: {
    action(action) {
      switch (action.type) {
        case "walk": return `Walk to ${placeName(action)}`;
        case "equip": return action.item === "sword" ? "Take the sword" : "Take the shield";
        case "attack": return `Hit the ${action.target}`;
        case "steal": return "Take the key";
        case "smash": return "Smash the tile";
        case "leave": return "Leave";
        case "wait": return "Wait";
      }
    },
    event(event) {
      switch (event.type) {
        case "struck": return event.damage === 0 ? "The shield stops the bat" : `The ${event.target} loses ${event.damage} HP`;
        case "fell": return "The floor breaks and the guard falls";
        case "died": return `The ${event.who} is dead`;
        case "took": return `The ${event.who} has the key`;
        case "escaped": return "The gate opens";
      }
    },
    change,
    state: ({ hero, guard, bat, phase }) => phase === "escaped" ? `The hero is out with ${hero.hp} HP`
      : `Hero ${hero.hp}/${HERO_HP} · Guard ${guard.hp}/${GUARD_HP} · Bat ${bat.hp}/${BAT_HP}`,
  },
};
