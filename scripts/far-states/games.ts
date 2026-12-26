/**
 * The three games of the study, each with its kinds of situations and defects from deep to shallow. All of it was
 * written before the prototype played any of them.
 */
import { battler, type BattlerState } from "../../demos/card-battler/card-battler.ts";
import { encounter, focusLeft, type Encounter } from "../../demos/roguelike/encounter.ts";
import { isWalkable } from "../../demos/roguelike/dungeon.ts";
import { generatedRoguelike } from "../../demos/roguelike/generated.ts";
import type { Level, Vec2 } from "../../demos/roguelike/roguelike.ts";
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";

/** A mistake in the rules. `happens` says where, and `after` what the rules then do wrong. */
export type Defect<S = any> = Readonly<{
  name: string;
  happens(before: S, after: S): boolean;
  after(state: S, before: S): S;
}>;

export type Subject<S = any> = Readonly<{
  game: AnyGame;
  options?: unknown;
  /** What a kind of situation is, as the author of the game might say it without knowing the defects. */
  cell(state: S): string;
  /** The invariant that the game already had, and that each of the defects breaks. */
  breaks: string;
  /** Deepest first. */
  defects: readonly Defect<S>[];
}>;

/** The game with a defect: every action goes through it. */
export function plant({ game }: Subject, defect: Defect): AnyGame {
  const actions = Object.fromEntries(Object.entries<any>(game.actions).map(([name, action]) => [name, {
    ...action,
    run(state: any, args: any, ctx: any) {
      const next = action.run(state, args, ctx);
      return defect.happens(state, next) ? defect.after(next, state) : next;
    },
  }]));
  return defineGame({ ...game, id: `${game.id} with a defect`, actions } as any) as AnyGame;
}

const at = ({ x, y }: Vec2): string => `${x},${y}`;

// --- The encounter: one room, one skeleton, and stairs that end the game. ---

/** The hero walks up to the wall at the top and one tile too far, but only after this much has happened. */
const intoTheWall = (name: string, when: (state: Encounter, before: Encounter) => boolean): Defect<Encounter> => ({
  name,
  happens: (before, after) => after.game.phase === "playing" && after.game.player.pos.y === 1 && at(before.game.player.pos) !== at(after.game.player.pos)
    && after.game.entities[0].hp <= 0 && when(after, before),
  after: (state) => ({ ...state, game: { ...state.game, player: { ...state.game.player, pos: { ...state.game.player.pos, y: 0 } } } }),
});
const corner = ({ game }: Encounter): boolean => game.player.pos.x === 10;

const encounterSubject: Subject<Encounter> = {
  game: encounter as AnyGame,
  cell: ({ game: { player, entities }, equipment }) => `${at(player.pos)}:${equipment}:${entities[0].hp > 0 ? "skeleton" : "alone"}`,
  breaks: "units-on-free-tiles",
  defects: [
    intoTheWall("in the far corner from below, skeleton dead, sword drawn, Focus begun the turn before, 16 HP or more",
      (state, before) => corner(state) && before.game.player.pos.y === 2 && state.equipment === "Sword" && focusLeft(state) === 3 && state.game.player.hp >= 16),
    intoTheWall("in the far corner, skeleton dead, sword drawn, Focus begun the turn before, 16 HP or more",
      (state) => corner(state) && state.equipment === "Sword" && focusLeft(state) === 3 && state.game.player.hp >= 16),
    intoTheWall("in the far corner, skeleton dead, sword drawn, Focus on, 16 HP or more",
      (state) => corner(state) && state.equipment === "Sword" && focusLeft(state) > 0 && state.game.player.hp >= 16),
    intoTheWall("in the far corner, skeleton dead, sword drawn, Focus on, 12 HP or more",
      (state) => corner(state) && state.equipment === "Sword" && focusLeft(state) > 0 && state.game.player.hp >= 12),
    intoTheWall("in the far corner, skeleton dead, sword drawn, Focus on",
      (state) => corner(state) && state.equipment === "Sword" && focusLeft(state) > 0),
    intoTheWall("in the far corner, skeleton dead, sword drawn", (state) => corner(state) && state.equipment === "Sword"),
    intoTheWall("in the far corner, skeleton dead", corner),
    intoTheWall("anywhere at the top, skeleton dead", () => true),
  ],
};

// --- The card battler: two decks of ten cards, 30 HP each. ---

/** Late in a game, a card is lost when the discard pile goes back into the deck. */
const lostCard = (turn: number): Defect<BattlerState> => ({
  name: `a reshuffle from turn ${turn} on loses a card`,
  happens: (before, after) => before.phase === "draw" && after.phase === "play" && after.turn >= turn
    && before.players[before.activePlayer].discard.length > 0 && after.players[before.activePlayer].discard.length === 0,
  after(state) {
    const players: BattlerState["players"] = [...state.players];
    const player = players[state.activePlayer];
    players[state.activePlayer] = { ...player, hand: player.hand.slice(1) };
    return { ...state, players };
  },
});

const fives = (hp: number): number => Math.ceil(hp / 5);
const battlerSubject: Subject<BattlerState> = {
  game: battler as AnyGame,
  cell: ({ players: [one, two], activePlayer, phase }) => `${phase}:${activePlayer}:${fives(one.hp)}:${fives(two.hp)}`,
  breaks: "cards-stay-put",
  defects: [150, 120, 100, 90, 80, 70, 60, 50, 40, 30, 20, 10].map(lostCard),
};

// --- The generated roguelike: dungeon 1, about twenty rooms with one or two enemies in each. ---

const DUNGEON = { dungeon: 1 };

/** Steps to each tile from the hero, around no one. */
function distances({ dungeon: { tiles }, player }: Level): Map<string, number> {
  const far = new Map([[at(player.pos), 0]]);
  const queue = [player.pos];
  for (const { x, y } of queue) {
    for (const next of [{ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 }]) {
      if (far.has(at(next)) || !isWalkable(tiles[next.y]?.[next.x])) continue;
      far.set(at(next), far.get(at({ x, y }))! + 1);
      queue.push(next);
    }
  }
  return far;
}

const level: Level = createWorld(generatedRoguelike, { seed: 1, options: DUNGEON }).state;
const far = distances(level);

/** One enemy that was hit and lives charges, and does not look who stands there. */
const charge = (enemy: number): Defect<Level> => ({
  name: `${level.entities[enemy].id}, a ${level.entities[enemy].name} ${far.get(at(level.entities[enemy].pos))} steps away, runs into the hero after it was hit`,
  happens: (before, after) => after.entities[enemy].hp < before.entities[enemy].hp && after.entities[enemy].hp > 0 && after.player.hp > 0,
  after: (state) => ({ ...state, entities: state.entities.map((unit, i) => (i === enemy ? { ...unit, pos: state.player.pos } : unit)) }),
});

const generatedSubject: Subject<Level> = {
  game: generatedRoguelike as AnyGame,
  options: DUNGEON,
  cell: ({ player, entities }) => `${at(player.pos)}:${entities.filter(({ hp }) => hp <= 0).length} defeated`,
  breaks: "units-apart",
  // A rat dies of one hit, so it cannot charge
  defects: level.entities.map((unit, i) => ({ unit, i })).filter(({ unit }) => unit.hp > level.player.attack)
    .sort((a, b) => far.get(at(b.unit.pos))! - far.get(at(a.unit.pos))!).map(({ i }) => charge(i)),
};

export const subjects: Readonly<Record<"encounter" | "battler" | "generated", Subject>> = {
  encounter: encounterSubject, battler: battlerSubject, generated: generatedSubject,
};
