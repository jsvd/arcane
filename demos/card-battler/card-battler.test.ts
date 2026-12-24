// Type-check guard: ensures the visual entry point compiles (catches broken imports)
import "./card-battler.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, EventOf, Invariant } from "../../runtime/sim/index.ts";
import { checkRandomPlay } from "../../runtime/testing/random-play.ts";
import { assertPassed } from "../../runtime/testing/report.ts";
import { battler, buildStarterDeck, summary } from "./card-battler.ts";
import type { BattlerState } from "./card-battler.ts";

const createBattlerState = (seed: number): BattlerState => createWorld(battler, { seed }).state;

/** Hold one world and play it, reporting whether each action was accepted. */
function createBattlerGame(seed: number) {
  let world = createWorld(battler, { seed });
  const act = (action: ActionOf<typeof battler>): boolean => {
    const result = step(battler, world, [action]);
    world = result.world;
    return result.rejected.length === 0;
  };
  return {
    getState: () => world.state,
    setState: (state: BattlerState) => { world = { ...world, state }; },
    startTurn: () => act({ type: "startTurn" }),
    playCard: (card: number) => act({ type: "playCard", card }),
    endTurn: () => act({ type: "endTurn" }),
  };
}

describe("buildStarterDeck", () => {
  it("builds a 10-card starter deck", () => {
    const deck = buildStarterDeck();
    assert.equal(deck.length, 10);
  });

  it("has unique card ids", () => {
    const deck = buildStarterDeck();
    const ids = new Set(deck.map((c) => c.id));
    assert.equal(ids.size, 10);
  });

  it("contains the right card mix", () => {
    const deck = buildStarterDeck();
    const strikes = deck.filter((c) => c.name === "Strike");
    const defends = deck.filter((c) => c.name === "Defend");
    assert.equal(strikes.length, 4);
    assert.equal(defends.length, 3);
  });
});

describe("createBattlerState", () => {
  it("creates initial state with two players", () => {
    const state = createBattlerState(42);
    assert.equal(state.players.length, 2);
    assert.equal(state.players[0].hp, 30);
    assert.equal(state.players[1].hp, 30);
  });

  it("starts on turn 1 in draw phase", () => {
    const state = createBattlerState(42);
    assert.equal(state.turn, 1);
    assert.equal(state.phase, "draw");
    assert.equal(state.activePlayer, 0);
  });

  it("shuffles the decks", () => {
    const state = createBattlerState(42);
    const unshuffled = buildStarterDeck();
    // Very unlikely to be in the same order after shuffle
    const names = state.players[0].deck.map((c) => c.name).join(",");
    const originalNames = unshuffled.map((c) => c.name).join(",");
    // With 10 cards, probability of same order is 1/10! ≈ 0.000028%
    assert.notEqual(names, originalNames);
  });

  it("is deterministic (same seed = same state)", () => {
    const a = createBattlerState(42);
    const b = createBattlerState(42);
    assert.deepEqual(
      a.players[0].deck.map((c) => c.name),
      b.players[0].deck.map((c) => c.name),
    );
    assert.deepEqual(
      a.players[1].deck.map((c) => c.name),
      b.players[1].deck.map((c) => c.name),
    );
  });

  it("different seeds produce different shuffles", () => {
    const a = createBattlerState(1);
    const b = createBattlerState(2);
    const namesA = a.players[0].deck.map((c) => c.name).join(",");
    const namesB = b.players[0].deck.map((c) => c.name).join(",");
    assert.notEqual(namesA, namesB);
  });

  it("both players start with empty hands", () => {
    const state = createBattlerState(42);
    assert.equal(state.players[0].hand.length, 0);
    assert.equal(state.players[1].hand.length, 0);
  });

  it("no winner at start", () => {
    const state = createBattlerState(42);
    assert.equal(state.winner, null);
  });
});

describe("game flow", () => {
  it("draws cards on startTurn", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const state = game.getState();
    assert.equal(state.players[0].hand.length, 3);
    assert.equal(state.players[0].deck.length, 7);
    assert.equal(state.phase, "play");
  });

  it("resets energy on startTurn", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const state = game.getState();
    assert.equal(state.players[0].energy, 3);
  });

  it("plays a card from hand", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const handBefore = game.getState().players[0].hand;
    const card = handBefore[0];

    const played = game.playCard(0);
    assert.equal(played, true);

    const state = game.getState();
    assert.equal(state.players[0].hand.length, 2);
    assert.equal(state.players[0].discard.length, 1);
    assert.equal(state.players[0].discard[0].id, card.id);
  });

  it("spends energy when playing a card", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const card = game.getState().players[0].hand[0];
    game.playCard(0);

    const state = game.getState();
    assert.equal(state.players[0].energy, 3 - card.cost);
  });

  it("rejects playing a card that costs too much", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    // Spend energy by playing cards until we can't afford an expensive one
    const state = game.getState();
    const expensiveIndex = state.players[0].hand.findIndex((c) => c.cost > state.players[0].energy);
    if (expensiveIndex >= 0) {
      const played = game.playCard(expensiveIndex);
      assert.equal(played, false);
    }
  });

  it("rejects playing during wrong phase", () => {
    const game = createBattlerGame(42);
    // Still in draw phase
    const played = game.playCard(0);
    assert.equal(played, false);
  });

  it("deals damage to opponent", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const hand = game.getState().players[0].hand;
    const attackCard = hand.findIndex((c) => c.damage > 0);
    if (attackCard >= 0) {
      const card = hand[attackCard];
      game.playCard(attackCard);

      const state = game.getState();
      assert.equal(state.players[1].hp, 30 - card.damage);
    }
  });

  it("heals the active player", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    // Damage player 1 first so healing is visible
    const state = game.getState();
    game.setState({
      ...state,
      players: [
        { ...state.players[0], hp: 20 },
        state.players[1],
      ],
    });

    const hand = game.getState().players[0].hand;
    const healCard = hand.findIndex((c) => c.heal > 0);
    if (healCard >= 0) {
      const card = hand[healCard];
      const hpBefore = game.getState().players[0].hp;
      game.playCard(healCard);
      const hpAfter = game.getState().players[0].hp;
      assert.equal(hpAfter, Math.min(30, hpBefore + card.heal));
    }
  });

  it("ends turn and switches to opponent", () => {
    const game = createBattlerGame(42);
    game.startTurn();
    game.endTurn();

    const state = game.getState();
    assert.equal(state.activePlayer, 1);
    assert.equal(state.phase, "draw");
    assert.equal(state.turn, 2);
  });

  it("discards remaining hand on endTurn", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const handSize = game.getState().players[0].hand.length;
    assert.ok(handSize > 0);

    game.endTurn();

    const state = game.getState();
    assert.equal(state.players[0].hand.length, 0);
    assert.ok(state.players[0].discard.length >= handSize);
  });

  it("logs game actions", () => {
    const game = createBattlerGame(42);
    game.startTurn();
    game.playCard(0);

    const state = game.getState();
    assert.ok(state.log.length >= 2); // turn header + card play
    assert.ok(state.log[0].includes("Turn 1"));
  });
});

describe("rules", () => {
  const reason = (state: Partial<BattlerState>, action: ActionOf<typeof battler>) => {
    const world = createWorld(battler, { seed: 42 });
    return step(battler, { ...world, state: { ...world.state, ...state } }, [action]).rejected[0]?.reason;
  };
  const strike = { id: 1, name: "Strike", cost: 1, damage: 6, heal: 0 };
  const drain = { id: 2, name: "Drain", cost: 1, damage: 5, heal: 5 };

  /** Player 1 to play `hand` against an opponent with 5 HP. */
  function showdown(hand: BattlerState["players"][0]["hand"], energy = 3) {
    const world = createWorld(battler, { seed: 42 });
    const [one, two] = world.state.players;
    const state: BattlerState = {
      ...world.state, phase: "play", players: [{ ...one, hand, hp: 10, energy }, { ...two, hp: 5 }],
    };
    return { ...world, state };
  }

  it("says why an action is illegal", () => {
    assert.equal(reason({}, { type: "playCard", card: 0 }), "Cards can only be played after startTurn");
    assert.equal(reason({}, { type: "endTurn" }), "The turn has not started");
    assert.equal(reason({ phase: "play" }, { type: "startTurn" }), "The turn has already started");
    assert.equal(reason({ phase: "play" }, { type: "playCard", card: 7 }), "There is no card 7 in a hand of 0");
    assert.equal(reason(showdown([strike], 0).state, { type: "playCard", card: 0 }), "Strike costs 1 energy, and 0 is left");
  });

  it("defeats a player through a reaction, after the whole card has resolved", () => {
    const { world, events } = step(battler, showdown([drain]), [{ type: "playCard", card: 0 }]);
    assert.deepEqual(events, [
      { type: "damage", player: 1, amount: 5, cause: { action: "playCard", index: 0 } },
      { type: "healed", player: 0, amount: 5, cause: { action: "playCard", index: 0 } },
      { type: "defeated", player: 1, cause: { reaction: "defeat", event: 0 } },
    ]);
    assert.deepEqual([world.state.phase, world.state.winner, world.state.players[0].hp], ["game_over", 0, 15]);
    assert.deepEqual(world.state.log, [
      "Player 1 plays Drain (5 damage to Player 2, heal 5 to Player 1)", "Player 2 is defeated! Player 1 wins!",
    ]);
  });

  it("summarizes the hand and the winner", () => {
    const start = showdown([strike]);
    assert.ok(summary(start.state).includes("Hand: [0] Strike (1e)"));
    const { world } = step(battler, start, [{ type: "playCard", card: 0 }]);
    assert.ok(summary(world.state).endsWith("Winner: Player 1"));
  });
});

describe("full game simulation", () => {
  it("plays a deterministic game to completion", () => {
    const game = createBattlerGame(42);
    let turns = 0;
    const maxTurns = 50;

    while (turns < maxTurns) {
      const state = game.getState();
      if (state.phase === "game_over") break;

      if (state.phase === "draw") {
        game.startTurn();
      } else if (state.phase === "play") {
        // Play all affordable cards
        let played = true;
        while (played) {
          const s = game.getState();
          if (s.phase !== "play") break;

          const hand = s.players[s.activePlayer].hand;
          const affordable = hand.findIndex((c) => c.cost <= s.players[s.activePlayer].energy);
          if (affordable >= 0) {
            played = game.playCard(affordable);
          } else {
            played = false;
          }
        }

        if (game.getState().phase === "play") {
          game.endTurn();
        }
      }

      turns++;
    }

    const final = game.getState();
    assert.equal(final.phase, "game_over");
    assert.notEqual(final.winner, null);
    assert.ok(final.log.length > 0);
    assert.ok(
      final.players[0].hp === 0 || final.players[1].hp === 0,
      "One player should have 0 HP",
    );
  });

  it("same seed produces identical game", () => {
    function simulate(seedValue: number): string[] {
      const game = createBattlerGame(seedValue);
      let turns = 0;

      while (turns < 50) {
        const state = game.getState();
        if (state.phase === "game_over") break;

        if (state.phase === "draw") {
          game.startTurn();
        } else if (state.phase === "play") {
          let played = true;
          while (played) {
            const s = game.getState();
            if (s.phase !== "play") break;
            const hand = s.players[s.activePlayer].hand;
            const affordable = hand.findIndex((c) => c.cost <= s.players[s.activePlayer].energy);
            if (affordable >= 0) {
              played = game.playCard(affordable);
            } else {
              played = false;
            }
          }
          if (game.getState().phase === "play") {
            game.endTurn();
          }
        }
        turns++;
      }

      return game.getState().log;
    }

    const log1 = simulate(42);
    const log2 = simulate(42);
    assert.deepEqual(log1, log2);
  });
});

describe("zone integrity", () => {
  it("total cards across all zones stays constant", () => {
    const game = createBattlerGame(42);

    function totalCards(state: BattlerState, playerIndex: 0 | 1): number {
      const p = state.players[playerIndex];
      return p.deck.length + p.hand.length + p.discard.length;
    }

    const initial = game.getState();
    const initialTotal0 = totalCards(initial, 0);
    const initialTotal1 = totalCards(initial, 1);

    // Play several turns
    for (let i = 0; i < 6; i++) {
      const s = game.getState();
      if (s.phase === "game_over") break;
      if (s.phase === "draw") game.startTurn();
      else {
        game.playCard(0);
        game.endTurn();
      }
    }

    const after = game.getState();
    assert.equal(totalCards(after, 0), initialTotal0);
    assert.equal(totalCards(after, 1), initialTotal1);
  });

  it("cards move between zones correctly", () => {
    const game = createBattlerGame(42);
    game.startTurn();

    const s1 = game.getState();
    assert.equal(s1.players[0].hand.length, 3);
    assert.equal(s1.players[0].deck.length, 7);
    assert.equal(s1.players[0].discard.length, 0);

    game.playCard(0);

    const s2 = game.getState();
    assert.equal(s2.players[0].hand.length, 2);
    assert.equal(s2.players[0].discard.length, 1);
  });
});

describe("invariants", () => {
  it("hold in random play, with every action used", () => {
    const report = checkRandomPlay(battler, { seed: 1, steps: 100 });
    assertPassed(report);
    for (const [name, { applied, refused }] of Object.entries(report.actions!)) {
      assert.ok(applied > 0 && refused > 0, `${name}: ${applied} applied, ${refused} refused`);
    }
  });

  // Known and left alone: the events say what the card does, not what it changed.
  type Change = Extract<EventOf<typeof battler>, { amount: number }>;
  for (const [type, sign] of [["damage", -1], ["healed", 1]] as const) {
    it(`finds that a ${type} event can report more HP than changed`, () => {
      const exact: Invariant<BattlerState, any, NonNullable<typeof battler.events>> = {
        id: "exact-events", revision: 1, description: `A ${type} event says how much HP changed`,
        when: ({ events }) => events.some((event) => event.type === type),
        step({ before, after, events }) {
          const { player, amount } = events.find((event): event is Change => event.type === type)!;
          const changed = sign * (after.players[player].hp - before.players[player].hp);
          return changed === amount || `the event says ${amount}, HP changed by ${changed}`;
        },
      };
      const report = checkRandomPlay({ ...battler, invariants: [exact] }, { seed: 1, steps: 100 });
      const { verdict, reason = "" } = report.results.find(({ property }) => property.id === "exact-events")!;
      assert.equal(verdict, "failed");
      const [, said, changed] = reason.match(/^the event says (\d+), HP changed by (\d+)$/)!;
      assert.ok(Number(changed) < Number(said), reason);
    });
  }
});
