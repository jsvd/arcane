/**
 * Card effects added to the finished game as reactions, to see what the design allows.
 * The results are in docs/simulation.md under "What a reaction cannot do".
 */
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import type { ReactionRule } from "../../runtime/sim/index.ts";
import { battler } from "./card-battler.ts";
import type { BattlerState, Card } from "./card-battler.ts";

type Status = { thorns?: number; lastStand?: boolean; armor?: number };
/** Optional, so the original actions still fit the larger state. */
type State = BattlerState & { status?: [Status, Status] };
type Effect = ReactionRule<State, NonNullable<typeof battler.events>>;

const statusOf = (state: State, player: number): Status => state.status?.[player] ?? {};
function setHp(state: State, player: number, hp: number): State {
  const players: State["players"] = [...state.players];
  players[player] = { ...players[player], hp };
  return { ...state, players };
}

/** Whoever attacks a player with thorns is hurt. Reads the cause, so thorns do not answer thorns. */
const thorns: Effect = {
  id: "thorns", on: "damage",
  run(state, { player, cause }, ctx) {
    const { thorns: amount = 0 } = statusOf(state, player);
    if (!("action" in cause) || amount === 0) return state;
    const attacker = player === 0 ? 1 : 0;
    ctx.emit("damage", { player: attacker, amount });
    return setHp(state, attacker, Math.max(0, state.players[attacker].hp - amount));
  },
};

/** Survive one lethal hit with 1 HP. */
const lastStand: Effect = {
  id: "lastStand", on: "damage",
  run(state, { player }): State {
    if (state.players[player].hp > 0 || !statusOf(state, player).lastStand) return state;
    const status: State["status"] = [statusOf(state, 0), statusOf(state, 1)];
    status[player] = { ...status[player], lastStand: false };
    return { ...setHp(state, player, 1), status };
  },
};

const strike: Card = { id: 1, name: "Strike", cost: 0, damage: 6, heal: 0 };

/** Player 1 hits player 2 with a strike. */
function hit(reactions: readonly Effect[], hp: [number, number], status: [Status, Status]) {
  const game = defineGame({ ...battler, setup: (): State => createWorld(battler, { seed: 1 }).state, reactions });
  const world = createWorld(game, { seed: 1 });
  const [one, two] = world.state.players;
  const state: State = {
    ...world.state, phase: "play", status, players: [{ ...one, hand: [strike], hp: hp[0] }, { ...two, hp: hp[1] }],
  };
  const result = step(game, { ...world, state }, [{ type: "playCard", card: 0 }]);
  return { hp: result.world.state.players.map((player) => player.hp), winner: result.world.state.winner, events: result.events };
}

const [defeat] = battler.reactions!;
const defeatLast: Effect = { ...defeat, after: ["lastStand"] };

describe("card effects as reactions", () => {
  it("hurts the attacker once, also when both players have thorns", () => {
    const { hp, events } = hit([defeat, thorns], [10, 10], [{ thorns: 2 }, { thorns: 3 }]);
    assert.deepEqual(hp, [7, 4]);
    assert.deepEqual(events.map(({ type, cause }) => [type, cause]), [
      ["damage", { action: "playCard", index: 0 }], ["damage", { reaction: "thorns", event: 0 }],
    ]);
  });

  it("settles the first hit before the thorns it causes, so the attacker wins a double defeat", () => {
    const { hp, winner } = hit([defeat, thorns], [3, 6], [{}, { thorns: 3 }]);
    assert.deepEqual([hp, winner], [[0, 0], 0]);
  });

  it("saves a player only if defeat is declared to come later", () => {
    const status: [Status, Status] = [{}, { lastStand: true }];
    assert.deepEqual(hit([defeatLast, lastStand], [10, 6], status).winner, null);
    assert.deepEqual(hit([defeatLast, lastStand], [10, 6], status).hp, [10, 1]);
    // Without a declared order the IDs decide, and "defeat" sorts before "lastStand".
    assert.deepEqual(hit([lastStand, defeat], [10, 6], status).winner, 0);
  });

  it("cannot reduce a hit correctly, because the hit has already happened", () => {
    const armor: Effect = {
      id: "armor", on: "damage",
      run: (state, { player, amount }) =>
        setHp(state, player, state.players[player].hp + Math.min(amount, statusOf(state, player).armor ?? 0)),
    };
    const { hp, events } = hit([armor], [10, 5], [{}, { armor: 3 }]);
    // 6 damage against 3 armor should leave 2 HP. HP stopped at 0 first, and the event still says 6.
    assert.deepEqual(hp, [10, 3]);
    assert.equal(events[0].type === "damage" && events[0].amount, 6);
  });
});
