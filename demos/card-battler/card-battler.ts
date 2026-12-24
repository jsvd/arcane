/**
 * Card Battler — Phase 1 Demo
 *
 * Validates: zone-based state (not entity-position), shuffles, turn phases,
 * and rules that react to each other. Runs headless — no renderer needed.
 *
 * Two players draw from shuffled decks, play cards to deal damage.
 * First to 0 HP loses.
 */

import { defineGame } from "../../runtime/sim/index.ts";
import type { RuleContext } from "../../runtime/sim/index.ts";

// --- Types ---

export type Card = Readonly<{
  id: number;
  name: string;
  cost: number;
  damage: number;
  heal: number;
}>;

export type Zone = readonly Card[];

export type Player = Readonly<{
  name: string;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  deck: Zone;
  hand: Zone;
  discard: Zone;
}>;

export type Phase = "draw" | "play" | "end" | "game_over";

export type BattlerState = {
  players: [Player, Player];
  activePlayer: 0 | 1;
  phase: Phase;
  turn: number;
  winner: 0 | 1 | null;
  log: string[];
};

// --- Card definitions ---

export const CARD_TEMPLATES: Omit<Card, "id">[] = [
  { name: "Strike", cost: 1, damage: 6, heal: 0 },
  { name: "Defend", cost: 1, damage: 0, heal: 4 },
  { name: "Bash", cost: 2, damage: 10, heal: 0 },
  { name: "Heal", cost: 1, damage: 0, heal: 6 },
  { name: "Quick Strike", cost: 0, damage: 3, heal: 0 },
];

/** Build a starter deck: 4x Strike, 3x Defend, 1x Bash, 1x Heal, 1x Quick Strike */
export function buildStarterDeck(): Card[] {
  let nextId = 0;
  const deck: Card[] = [];
  const add = (template: Omit<Card, "id">, count: number) => {
    for (let i = 0; i < count; i++) {
      deck.push({ ...template, id: nextId++ });
    }
  };

  add(CARD_TEMPLATES[0], 4); // Strike x4
  add(CARD_TEMPLATES[1], 3); // Defend x3
  add(CARD_TEMPLATES[2], 1); // Bash x1
  add(CARD_TEMPLATES[3], 1); // Heal x1
  add(CARD_TEMPLATES[4], 1); // Quick Strike x1

  return deck;
}

// --- Rules ---

const events = {
  damage: { player: "int", amount: "int" },
  healed: { player: "int", amount: "int" },
  defeated: { player: "int" },
} as const;
type Context = RuleContext<typeof events>;

const other = (player: 0 | 1): 0 | 1 => (player === 0 ? 1 : 0);

function newPlayer(name: string, deck: Zone): Player {
  return { name, hp: 30, maxHp: 30, energy: 3, maxEnergy: 3, deck, hand: [], discard: [] };
}

function withPlayer(state: BattlerState, index: number, change: Partial<Player>): BattlerState {
  const players: BattlerState["players"] = [...state.players];
  players[index] = { ...players[index], ...change };
  return { ...state, players };
}

const say = (state: BattlerState, line: string): BattlerState => ({ ...state, log: [...state.log, line] });

function drawCards({ deck, hand, discard }: Player, count: number, rng: Context["rng"]): Partial<Player> {
  for (let i = 0; i < count; i++) {
    if (deck.length === 0) {
      if (discard.length === 0) break; // no cards anywhere
      deck = rng.shuffle(discard);
      discard = [];
    }
    hand = [...hand, deck[0]];
    deck = deck.slice(1);
  }
  return { deck, hand, discard };
}

function hurt(state: BattlerState, player: number, amount: number, ctx: Context): BattlerState {
  ctx.emit("damage", { player, amount });
  return withPlayer(state, player, { hp: Math.max(0, state.players[player].hp - amount) });
}

function heal(state: BattlerState, player: number, amount: number, ctx: Context): BattlerState {
  const { hp, maxHp } = state.players[player];
  ctx.emit("healed", { player, amount });
  return withPlayer(state, player, { hp: Math.min(maxHp, hp + amount) });
}

export const battler = defineGame({
  id: "card-battler",
  revision: 1,
  turnBased: true,
  events,

  setup: (rng): BattlerState => ({
    players: [
      newPlayer("Player 1", rng.shuffle(buildStarterDeck())),
      newPlayer("Player 2", rng.shuffle(buildStarterDeck().map((c) => ({ ...c, id: c.id + 100 })))),
    ],
    activePlayer: 0,
    phase: "draw",
    turn: 1,
    winner: null,
    log: [],
  }),

  actions: {
    startTurn: {
      description: "Draw three cards and refill energy",
      available: ({ phase }) => phase === "draw" || "The turn has already started",
      run(state, _args, { rng }): BattlerState {
        const player = state.players[state.activePlayer];
        const change = { ...drawCards(player, 3, rng), energy: player.maxEnergy };
        const next = withPlayer(state, state.activePlayer, change);
        return say({ ...next, phase: "play" }, `--- Turn ${state.turn}: ${player.name} ---`);
      },
    },

    playCard: {
      description: "Play a card by its position in the hand, starting at 0",
      args: { card: "int" },
      choices: ({ players, activePlayer }) => players[activePlayer].hand.map((_, card) => ({ card })),
      available({ phase, players, activePlayer }, args) {
        if (phase !== "play") return "Cards can only be played after startTurn";
        const { hand, energy } = players[activePlayer];
        const card = hand[args.card];
        if (!card) return `There is no card ${args.card} in a hand of ${hand.length}`;
        return card.cost <= energy || `${card.name} costs ${card.cost} energy, and ${energy} is left`;
      },
      run(state, args, ctx) {
        const { activePlayer } = state;
        const player = state.players[activePlayer];
        const opponent = other(activePlayer);
        const card = player.hand[args.card];

        let next = withPlayer(state, activePlayer, {
          hand: player.hand.filter((held) => held !== card),
          discard: [...player.discard, card],
          energy: player.energy - card.cost,
        });
        const effects: string[] = [];
        if (card.damage > 0) {
          next = hurt(next, opponent, card.damage, ctx);
          effects.push(`${card.damage} damage to ${state.players[opponent].name}`);
        }
        if (card.heal > 0) {
          next = heal(next, activePlayer, card.heal, ctx);
          effects.push(`heal ${card.heal} to ${player.name}`);
        }
        return say(next, `${player.name} plays ${card.name} (${effects.join(", ")})`);
      },
    },

    endTurn: {
      description: "Discard the hand and pass the turn",
      available: ({ phase }) => phase === "play" || "The turn has not started",
      run(state): BattlerState {
        const { hand, discard } = state.players[state.activePlayer];
        const next = withPlayer(state, state.activePlayer, { hand: [], discard: [...discard, ...hand] });
        return { ...next, activePlayer: other(state.activePlayer), phase: "draw", turn: state.turn + 1 };
      },
    },
  },

  reactions: [
    {
      id: "defeat",
      on: "damage",
      run(state, { player }, ctx): BattlerState {
        if (state.players[player].hp > 0 || state.phase === "game_over") return state;
        const winner = player === 0 ? 1 : 0;
        const { [player]: loser, [winner]: victor } = state.players;
        ctx.emit("defeated", { player });
        return say({ ...state, phase: "game_over", winner }, `${loser.name} is defeated! ${victor.name} wins!`);
      },
    },
  ],

  invariants: [
    {
      id: "cards-stay-put",
      revision: 1,
      description: "Each player keeps the same ten cards, each in exactly one zone",
      state({ players }) {
        for (const [index, { name, deck, hand, discard }] of players.entries()) {
          const held = [...deck, ...hand, ...discard].map(({ id }) => id).sort((a, b) => a - b);
          if (held.join() !== buildStarterDeck().map(({ id }) => id + index * 100).join()) return `${name} has cards ${held}`;
        }
        return true;
      },
    },
    {
      id: "hp-and-energy-in-range",
      revision: 1,
      description: "HP and energy stay between zero and their maximum",
      state({ players }) {
        const bad = players.find(({ hp, maxHp, energy, maxEnergy }) => hp < 0 || hp > maxHp || energy < 0 || energy > maxEnergy);
        return !bad || `${bad.name} has ${bad.hp} HP and ${bad.energy} energy`;
      },
    },
    {
      id: "winner-is-standing",
      revision: 1,
      description: "The game ends exactly when a player has no HP, and the other one wins",
      state({ players, phase, winner }) {
        const loser = players.findIndex(({ hp }) => hp === 0);
        const expected = loser < 0 ? null : 1 - loser;
        return (winner === expected && (phase === "game_over") === (winner !== null)) || `phase ${phase}, winner ${winner}`;
      },
    },
    {
      id: "cards-cost-energy",
      revision: 1,
      description: "A played card uses up its cost in energy and goes to the discard pile",
      when: ({ actions, rejected }) => actions.length === 1 && actions[0].type === "playCard" && rejected.length === 0,
      step({ before, actions: [action], after }) {
        const player = before.activePlayer;
        const [from, to] = [before.players[player], after.players[player]];
        const card = action.type === "playCard" ? from.hand[action.card] : undefined;
        return (to.energy === from.energy - card!.cost && to.discard.at(-1) === card)
          || `${card?.name} left ${to.energy} of ${from.energy} energy`;
      },
    },
  ],
});

/** Get a summary of the current state */
export function summary(s: BattlerState): string {
  const active = s.players[s.activePlayer];
  const lines = [
    `Turn ${s.turn} | Phase: ${s.phase} | Active: ${active.name}`,
    ...s.players.map((p) =>
      `${p.name}: ${p.hp}/${p.maxHp} HP, ${p.energy} energy, ${p.hand.length} hand, ${p.deck.length} deck, ${p.discard.length} discard`),
  ];
  if (s.phase === "play") {
    lines.push(`Hand: ${active.hand.map((c, i) => `[${i}] ${c.name} (${c.cost}e)`).join(", ")}`);
  }
  if (s.winner !== null) lines.push(`Winner: ${s.players[s.winner].name}`);
  return lines.join("\n");
}
