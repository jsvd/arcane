/**
 * One extension reacting to a real hit, for the state audit (docs/audits/state-ownership.md).
 *
 * The first suite uses store observers. The second runs the same extension as an ordered
 * reaction inside a step.
 */
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { defineGame, step } from "../../runtime/sim/index.ts";
import type { ReactionRule, World } from "../../runtime/sim/index.ts";
import { createStore, decodeSnapshot, encodeSnapshot, update } from "../../runtime/state/index.ts";
import type { GameStore, Mutation, Unsubscribe } from "../../runtime/state/index.ts";
import { createEncounter, encounter, routes } from "./encounter.ts";
import type { Action, Encounter } from "./encounter.ts";

const HERO_HP = "state.game.player.hp";
const ENEMY_HP = "state.game.entities.0.hp";
/** The fixture's last step: the hero deals 8 of 10 HP, then the skeleton deals 4 of 20. */
const [approach, hit] = [routes.damage.slice(0, -1), routes.damage[routes.damage.length - 1]];
const hitPoints = ({ state: { game } }: World<Encounter>) => ({ hero: game.player.hp, enemy: game.entities[0].hp });

// --- Observers on the store ---

const act = (action: Action): Mutation<World<Encounter>> => ({
  type: "action", path: "root", description: action.type, apply: (world) => step(encounter, world, [action]).world,
});
const hurt = (path: string, amount: number) => update<World<Encounter>>(path, (hp) => (hp as number) - amount);

/** Whoever hits the hero loses 1 HP. */
function installThorns(store: GameStore<World<Encounter>>): Unsubscribe {
  return store.observe<number>(HERO_HP, (to, from) => {
    if (to < from) store.dispatch([hurt(ENEMY_HP, 1)]);
  });
}

/** When the hero is hit, finish an enemy that has 1 HP left. */
function installFinisher(store: GameStore<World<Encounter>>): Unsubscribe {
  return store.observe<number>(HERO_HP, (to, from) => {
    if (to < from && store.get<number>(ENEMY_HP) === 1) store.dispatch([hurt(ENEMY_HP, 1)]);
  });
}

function playToHit(...install: ((store: GameStore<World<Encounter>>) => Unsubscribe)[]) {
  const store = createStore(createEncounter());
  const unsubscribe = install.map((extension) => extension(store));
  for (const action of approach) store.dispatch([act(action)]);
  return { store, unsubscribe, finish: () => {
    store.dispatch([act(hit)]);
    return hitPoints(store.getState() as World<Encounter>);
  } };
}

describe("damage extension on store observers", () => {
  it("reacts to the hit in a second transaction", () => {
    const { store, finish } = playToHit(installThorns);
    assert.deepEqual(finish(), { hero: 16, enemy: 1 });
    // Six actions and one reaction. Nothing links the reaction to the action that caused it.
    assert.equal(store.getHistory().length, routes.damage.length + 1);
  });

  it("applies twice when an extension is reinstalled without unsubscribing the old one", () => {
    const stale = playToHit(installThorns);
    installThorns(stale.store);
    assert.deepEqual(stale.finish(), { hero: 16, enemy: 0 });

    const clean = playToHit(installThorns);
    clean.unsubscribe[0]();
    installThorns(clean.store);
    assert.deepEqual(clean.finish(), { hero: 16, enemy: 1 });
  });

  it("resolves the hit differently when two extensions register in the other order", () => {
    assert.deepEqual(playToHit(installThorns, installFinisher).finish(), { hero: 16, enemy: 0 });
    assert.deepEqual(playToHit(installFinisher, installThorns).finish(), { hero: 16, enemy: 1 });
  });
});

// --- Reactions inside a step ---

type Extended = Encounter & { extensions?: { thorns: { charges: number } } };
const { events } = encounter;
type Extension = ReactionRule<Extended, NonNullable<typeof events>>;

const withExtensions = (...reactions: Extension[]) =>
  defineGame({ ...encounter, setup: (): Extended => createEncounter().state, reactions, maxEvents: 16 });

function wound(state: Extended, target: "hero" | "skeleton", amount: number): Extended {
  const { game } = state;
  if (target === "hero") return { ...state, game: { ...game, player: { ...game.player, hp: game.player.hp - amount } } };
  return { ...state, game: { ...game, entities: game.entities.map((enemy) => ({ ...enemy, hp: enemy.hp - amount })) } };
}

const thorns: Extension = { id: "thorns", on: "damage", run(state, { target }, ctx) {
  const charges = state.extensions?.thorns.charges ?? 0;
  if (target !== "hero" || charges === 0) return state;
  ctx.emit("damage", { target: "skeleton", amount: 1 });
  return { ...wound(state, "skeleton", 1), extensions: { thorns: { charges: charges - 1 } } };
} };
const finisher: Extension = { id: "finisher", on: "damage", after: ["thorns"], run(state, { target }, ctx) {
  if (target !== "hero" || state.game.entities[0].hp !== 1) return state;
  ctx.emit("damage", { target: "skeleton", amount: 1 });
  return wound(state, "skeleton", 1);
} };
const spite: Extension = { id: "spite", on: "damage", run(state, { target }, ctx) {
  if (target !== "skeleton") return state;
  ctx.emit("damage", { target: "hero", amount: 1 });
  return wound(state, "hero", 1);
} };

function beforeHit(charges: number): World<Extended> {
  const world = approach.reduce((world, action) => step(encounter, world, [action]).world, createEncounter());
  return { ...world, state: { ...world.state, extensions: { thorns: { charges } } } };
}
const resolve = (world: World<Extended>, ...extensions: Extension[]) => step(withExtensions(...extensions), world, [hit]);

describe("damage extension as a reaction", () => {
  it("returns the hit and its reaction together, in order, with causes", () => {
    const { world, events } = resolve(beforeHit(1), thorns);
    assert.deepEqual(hitPoints(world), { hero: 16, enemy: 1 });
    assert.deepEqual(events, [
      { type: "damage", target: "skeleton", amount: 8, cause: { action: "move", index: 0 } },
      { type: "damage", target: "hero", amount: 4, cause: { system: "enemies" } },
      { type: "damage", target: "skeleton", amount: 1, cause: { reaction: "thorns", event: 1 } },
      { type: "focusEnded", cause: { system: "focus" } },
    ]);
  });

  it("gives the same result for either registration order", () => {
    const forward = resolve(beforeHit(1), thorns, finisher);
    assert.deepEqual(hitPoints(forward.world), { hero: 16, enemy: 0 });
    assert.deepEqual(resolve(beforeHit(1), finisher, thorns), forward);
  });

  it("rejects duplicate IDs and order cycles at load", () => {
    assert.throws(() => withExtensions(thorns, thorns), /"thorns" is used twice/);
    assert.throws(() => withExtensions(finisher, { ...thorns, after: ["finisher"] }), /cycle: "finisher" after "thorns" after "finisher"/);
  });

  it("stops a reaction cycle without changing the world", () => {
    const world = beforeHit(100);
    const saved = encodeSnapshot(world);
    assert.throws(() => resolve(world, thorns, spite), /more than 16 events.*damage by spite, damage by thorns/);
    assert.equal(encodeSnapshot(world), saved);
  });

  it("unloads by leaving the list, and resumes from a snapshot with its own state", () => {
    const saved = encodeSnapshot(beforeHit(1));
    const load = () => decodeSnapshot<World<Extended>>(saved);
    assert.deepEqual(resolve(load()), step(encounter, load(), [hit]));
    // Both branches spend the same charge. A counter in the extension's closure would be spent once.
    assert.deepEqual(resolve(load(), thorns), resolve(load(), thorns));
    assert.equal(resolve(load(), thorns).world.state.extensions!.thorns.charges, 0);
  });
});
