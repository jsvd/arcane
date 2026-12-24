import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import type { ActionOf, EventOf, RuleContext, World } from "../../runtime/sim/index.ts";
import { FLOOR, isWalkable, STAIRS_DOWN, WALL } from "./dungeon.ts";
import { computeFOV } from "./fov.ts";
import { enemyTurn, heroTurn, type Direction, type Landing, type Level } from "./roguelike.ts";

export type Encounter = {
  game: Level;
  equipment: "Dagger" | "Sword";
  /** The last turn with Focus. */
  focusUntil: number;
};

const events = {
  equipped: { item: ["Dagger", "Sword"] },
  focusBegan: {},
  focusEnded: {},
  moved: { who: ["hero", "skeleton"] },
  damage: { target: ["hero", "skeleton"], amount: "int" },
  escaped: {},
  /** Asks the encounter to take HP from the hero, whatever armor there is. For modules: no rule here does. */
  hurt: { amount: "int" },
  /** Asks the encounter to let the hero wait. For modules too. */
  waited: {},
} as const;

const modifiable = { damage: { value: "int", about: { target: ["hero", "skeleton"] } } } as const;
type Context = RuleContext<typeof events, typeof modifiable>;

/** Turns of Focus left. */
export const focusLeft = ({ game, focusUntil }: Encounter): number => Math.max(0, focusUntil - game.turn);

/** Attack is worked out when needed, so equipment and Focus cannot leave an old value behind. */
export const attackOf = (state: Encounter): number =>
  state.game.player.attack + (state.equipment === "Sword" ? 1 : 0) + (focusLeft(state) > 0 ? 2 : 0);

/** Every hit comes through here before it lands, so that armor and the like can change it. */
export const landing = (ctx: Context): Landing => (amount, { type }) =>
  ctx.modify("damage", amount, { target: type === "player" ? "hero" : "skeleton" });

const act = (state: Encounter, direction: Direction, landing?: Landing): Encounter =>
  ({ ...state, game: heroTurn(state.game, direction, attackOf(state), landing) });

const playing = ({ game }: Encounter) => game.phase === "playing" || "The encounter is over";

/** The shared roguelike rules report only text, so read hits and moves from the change. */
export function report(before: Level, after: Level, ctx: Context): void {
  const actors = [["hero", before.player, after.player], ["skeleton", before.entities[0], after.entities[0]]] as const;
  for (const [name, from, to] of actors) {
    if (from.pos.x !== to.pos.x || from.pos.y !== to.pos.y) ctx.emit("moved", { who: name });
    if (to.hp < from.hp) ctx.emit("damage", { target: name, amount: from.hp - to.hp });
  }
}

export const encounter = defineGame({
  id: "roguelike-encounter",
  revision: 1,
  turnBased: true,
  events,
  modifiable,
  setup: (): Encounter => {
    const width = 12, height = 7;
    const tiles = Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x): number =>
        x === 0 || y === 0 || x === width - 1 || y === height - 1 ? WALL : FLOOR));
    tiles[4][5] = STAIRS_DOWN;
    const dungeon = { width, height, tiles, rooms: [{ x: 1, y: 1, w: 10, h: 5 }] };
    return {
      game: {
        dungeon, turn: 0, phase: "playing", messages: [],
        fov: computeFOV(dungeon, 2, 3, 8),
        player: {
          id: "player", type: "player", name: "Hero", glyph: "@",
          pos: { x: 2, y: 3 }, hp: 20, maxHp: 20, attack: 5,
        },
        entities: [{
          id: "enemy_0", type: "enemy", name: "skeleton", glyph: "s",
          pos: { x: 9, y: 3 }, hp: 10, maxHp: 10, attack: 4,
        }],
      },
      equipment: "Dagger", focusUntil: 0,
    };
  },

  actions: {
    equip: {
      description: "Spend a turn to draw the sword, for 1 more attack",
      available: playing,
      run(state, _args, ctx): Encounter {
        ctx.emit("equipped", { item: "Sword" });
        return { ...act(state, "wait"), equipment: "Sword" };
      },
    },
    focus: {
      description: "Spend a turn to gain 2 attack for the next four turns",
      available: playing,
      run(state, _args, ctx) {
        ctx.emit("focusBegan");
        const next = act(state, "wait");
        return { ...next, focusUntil: next.game.turn + 4 };
      },
    },
    move: {
      description: "Move one tile, or hit the skeleton there",
      args: { direction: ["up", "down", "left", "right"] },
      available(state, { direction }) {
        if (playing(state) !== true) return playing(state);
        return act(state, direction).game !== state.game || "A wall is in the way";
      },
      run(state, { direction }, ctx) {
        const next = act(state, direction, landing(ctx));
        report(state.game, next.game, ctx);
        if (next.game.phase === "won") ctx.emit("escaped");
        return next;
      },
    },
  },

  systems: [
    {
      id: "enemies",
      run(state, ctx) {
        if (state.game.phase !== "playing") return state;
        const game = enemyTurn(state.game, undefined, landing(ctx));
        report(state.game, game, ctx);
        return { ...state, game };
      },
    },
    {
      id: "focus",
      after: ["enemies"],
      run(state, ctx) {
        if (state.focusUntil === state.game.turn) ctx.emit("focusEnded");
        return state;
      },
    },
  ],

  reactions: [
    {
      id: "hurt",
      on: "hurt",
      run(state, { amount }) {
        const { player, phase } = state.game;
        const hp = player.hp - amount;
        return { ...state, game: { ...state.game, player: { ...player, hp }, phase: hp > 0 ? phase : "dead" } };
      },
    },
    { id: "wait", on: "waited", run: (state) => act(state, "wait") },
  ],

  invariants: [
    {
      id: "one-turn-per-action",
      revision: 1,
      description: "Every action that runs takes one turn",
      step: ({ before, applied, after }) =>
        after.game.turn - before.game.turn === applied.length
          || `turn ${before.game.turn} became ${after.game.turn}`,
    },
    {
      id: "units-on-free-tiles",
      revision: 1,
      description: "Living units stand on walkable tiles and never share one",
      state({ game: { dungeon, player, entities } }) {
        const tiles = [player, ...entities].filter(({ hp }) => hp > 0).map(({ pos }) => pos);
        if (tiles.some(({ x, y }) => !isWalkable(dungeon.tiles[y][x]))) return "a unit is in a wall";
        return new Set(tiles.map(({ x, y }) => `${x},${y}`)).size === tiles.length || "two units share a tile";
      },
    },
    {
      id: "steps-are-short",
      revision: 2,
      description: "A unit moves at most one tile per turn, and the dead do not move or hit",
      step({ before: { game: from }, after: { game: to }, events }) {
        const steps = [[from.player, to.player], ...from.entities.map((unit, i) => [unit, to.entities[i]])]
          .map(([a, b]) => ({ unit: a, steps: Math.abs(a.pos.x - b.pos.x) + Math.abs(a.pos.y - b.pos.y) }));
        const far = steps.find(({ unit, steps }) => steps > (unit.hp > 0 ? 1 : 0));
        if (far) return `${far.unit.name} moved ${far.steps} tiles with ${far.unit.hp} HP`;
        const asked = events.reduce((sum, event) => event.type === "hurt" ? sum + event.amount : sum, 0);
        return from.entities.some(({ hp }) => hp > 0) || to.player.hp === from.player.hp - asked || "a dead enemy hit the hero";
      },
    },
    {
      id: "focus-is-short",
      revision: 1,
      description: "Focus adds 2 attack for at most four turns",
      when: (state) => focusLeft(state) > 0,
      state: (state) => (focusLeft(state) <= 4 && attackOf(state) >= state.game.player.attack + 2)
        || `${attackOf(state)} attack with ${focusLeft(state)} turns of Focus left`,
    },
  ],
});

export type Action = ActionOf<typeof encounter>;

export const createEncounter = (): World<Encounter> => createWorld(encounter, { seed: 1 });

const approach: Action[] = [
  { type: "equip" }, { type: "focus" },
  { type: "move", direction: "right" }, { type: "move", direction: "right" }, { type: "move", direction: "right" },
];
export const routes: Record<"damage" | "escape", readonly Action[]> = {
  damage: [...approach, { type: "move", direction: "right" }],
  escape: [...approach, { type: "move", direction: "down" }],
};
export const reloadStep = 4;

/** One line of the event log. */
export function eventText(event: EventOf<typeof encounter>): string {
  switch (event.type) {
    case "equipped": return `Equipped ${event.item}.`;
    case "focusBegan": return "Focus begins.";
    case "focusEnded": return "Focus ends.";
    case "moved": return event.who === "hero" ? "Hero moves." : "Skeleton moves.";
    case "damage": return event.target === "hero"
      ? `The skeleton hits you for ${event.amount} damage!`
      : `You hit the skeleton for ${event.amount} damage.`;
    case "escaped": return "You descend the stairs... You win!";
    case "hurt": return `You lose ${event.amount} HP.`;
    case "waited": return "You wait.";
  }
}

/** The status panel as text. The manifest calls it too, to see which fields the screen reads. */
export function statusText(state: Encounter) {
  const { player, entities, phase, turn } = state.game;
  const enemy = entities.find(({ type, hp }) => type === "enemy" && hp > 0);
  const focus = focusLeft(state);
  return {
    turn: `Turn ${turn} / ${phase === "won" ? "Escaped" : phase === "dead" ? "Defeated" : "Playing"}`,
    hp: `HP ${player.hp}/${player.maxHp}`,
    weapon: `${state.equipment}  /  ATK ${attackOf(state)}`,
    focus: focus > 0 ? `${focus} ${focus === 1 ? "turn" : "turns"} remaining` : "Inactive",
    skeleton: enemy ? `${enemy.hp}/${enemy.maxHp} HP` : "Defeated",
  };
}
