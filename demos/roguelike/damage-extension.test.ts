/**
 * One extension reacting to a real hit, for the state audit (docs/audits/state-ownership.md).
 *
 * The first suite uses store observers, the only reaction hook the engine has today.
 * The second runs the same extension as an ordered function inside the step. It is a
 * sketch of a lifecycle for #13 and #46, not an engine API.
 */
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { cloneSnapshot, createStore, decodeSnapshot, encodeSnapshot, update } from "../../runtime/state/index.ts";
import type { GameStore, Mutation, Unsubscribe } from "../../runtime/state/index.ts";
import { createEncounter, routes, stepEncounter } from "./encounter.ts";
import type { Action, Encounter } from "./encounter.ts";

const HERO_HP = "game.player.hp";
const ENEMY_HP = "game.entities.0.hp";
/** The fixture's last step: the hero deals 8 of 10 HP, then the skeleton deals 4 of 20. */
const [approach, hit] = [routes.damage.slice(0, -1), routes.damage[routes.damage.length - 1]];
const hitPoints = ({ game }: Encounter) => ({ hero: game.player.hp, enemy: game.entities[0].hp });

// --- Today: observers on the store ---

const act = (action: Action): Mutation<Encounter> => ({
  type: "action", path: "root", description: action, apply: (state) => stepEncounter(state, action),
});
const hurt = (path: string, amount: number) => update<Encounter>(path, (hp) => (hp as number) - amount);

/** Whoever hits the hero loses 1 HP. */
function installThorns(store: GameStore<Encounter>): Unsubscribe {
  return store.observe<number>(HERO_HP, (to, from) => {
    if (to < from) store.dispatch([hurt(ENEMY_HP, 1)]);
  });
}

/** When the hero is hit, finish an enemy that has 1 HP left. */
function installFinisher(store: GameStore<Encounter>): Unsubscribe {
  return store.observe<number>(HERO_HP, (to, from) => {
    if (to < from && store.get<number>(ENEMY_HP) === 1) store.dispatch([hurt(ENEMY_HP, 1)]);
  });
}

function playToHit(...install: ((store: GameStore<Encounter>) => Unsubscribe)[]) {
  const store = createStore(createEncounter());
  const unsubscribe = install.map((extension) => extension(store));
  for (const action of approach) store.dispatch([act(action)]);
  return { store, unsubscribe, finish: () => {
    store.dispatch([act(hit)]);
    return hitPoints(store.getState() as Encounter);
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

// --- Sketch: ordered reactions inside the step ---

type Damage = Readonly<{ target: "hero" | "enemy"; amount: number; cause: string }>;
type World = { encounter: Encounter; extensions: { thorns: { charges: number } } };
type Extension = Readonly<{
  id: string;
  after?: readonly string[];
  /** Edit the working copy. Returned events are handled later in the same step. */
  onDamage(world: World, event: Damage): readonly Damage[];
}>;
type StepResult = Readonly<{ ok: boolean; world: World; events: readonly Damage[]; error?: string }>;

/** Validate once at load. IDs break ties, so registration order has no effect. */
function orderExtensions(extensions: readonly Extension[]): readonly Extension[] {
  const pending = [...extensions].sort((a, b) => (a.id < b.id ? -1 : 1));
  const known = new Set(pending.map(({ id }) => id));
  if (known.size !== pending.length) throw new Error("Duplicate extension ID");
  const ordered: Extension[] = [];
  while (pending.length > 0) {
    // An absent dependency imposes no order, so removing one extension cannot break another.
    const next = pending.findIndex(({ after = [] }) =>
      after.every((id) => !known.has(id) || ordered.some((done) => done.id === id)));
    if (next < 0) throw new Error(`Extension order has a cycle: ${pending.map(({ id }) => id).join(", ")}`);
    ordered.push(...pending.splice(next, 1));
  }
  return ordered;
}

function dealDamage(world: World, event: Damage): Damage {
  const { player, entities } = world.encounter.game;
  (event.target === "hero" ? player : entities[0]).hp -= event.amount;
  return event;
}

/** One action, all its reactions, one result. The input world is unchanged. */
function step(input: World, action: Action, extensions: readonly Extension[], maxEvents = 16): StepResult {
  const before = hitPoints(input.encounter);
  const world = cloneSnapshot(input);
  world.encounter = stepEncounter(world.encounter, action);
  const after = hitPoints(world.encounter);
  // movePlayer reports hits only as text, so derive the events. A real step would emit them.
  const events: Damage[] = (["enemy", "hero"] as const)
    .filter((target) => after[target] < before[target])
    .map((target) => ({ target, amount: before[target] - after[target], cause: action }));

  for (let i = 0; i < events.length; i++) {
    if (events.length > maxEvents) {
      const error = `Reaction cycle: ${events.slice(-3).map(({ cause }) => cause).join(" > ")}`;
      return { ok: false, world: input, events: [], error };
    }
    for (const extension of extensions) events.push(...extension.onDamage(world, events[i]));
  }
  return { ok: true, world, events };
}

const thorns: Extension = { id: "thorns", onDamage(world, { target }) {
  const own = world.extensions.thorns;
  if (target !== "hero" || own.charges === 0) return [];
  own.charges--;
  return [dealDamage(world, { target: "enemy", amount: 1, cause: "thorns" })];
} };
const finisher: Extension = { id: "finisher", after: ["thorns"], onDamage(world, { target }) {
  if (target !== "hero" || world.encounter.game.entities[0].hp !== 1) return [];
  return [dealDamage(world, { target: "enemy", amount: 1, cause: "finisher" })];
} };
const spite: Extension = { id: "spite", onDamage: (world, { target }) =>
  target === "enemy" ? [dealDamage(world, { target: "hero", amount: 1, cause: "spite" })] : [] };

function beforeHit(charges: number): World {
  const encounter = approach.reduce(stepEncounter, createEncounter());
  return { encounter, extensions: { thorns: { charges } } };
}
const resolve = (world: World, ...extensions: Extension[]) => step(world, hit, orderExtensions(extensions));

describe("damage extension as an ordered step", () => {
  it("returns the hit and its reaction together, in order, with causes", () => {
    const { world, events } = resolve(beforeHit(1), thorns);
    assert.deepEqual(hitPoints(world.encounter), { hero: 16, enemy: 1 });
    assert.deepEqual(events, [
      { target: "enemy", amount: 8, cause: "right" },
      { target: "hero", amount: 4, cause: "right" },
      { target: "enemy", amount: 1, cause: "thorns" },
    ]);
  });

  it("gives the same result for either registration order", () => {
    const forward = resolve(beforeHit(1), thorns, finisher);
    assert.deepEqual(hitPoints(forward.world.encounter), { hero: 16, enemy: 0 });
    assert.deepEqual(resolve(beforeHit(1), finisher, thorns).events, forward.events);
  });

  it("rejects duplicate IDs and order cycles at load", () => {
    assert.throws(() => orderExtensions([thorns, thorns]), /Duplicate/);
    assert.throws(() => orderExtensions([finisher, { ...thorns, after: ["finisher"] }]), /cycle: finisher, thorns/);
  });

  it("rejects a reaction cycle without changing the world", () => {
    const world = beforeHit(100);
    const saved = encodeSnapshot(world);
    const result = resolve(world, thorns, spite);
    assert.equal(result.ok, false);
    assert.match(result.error!, /spite > thorns|thorns > spite/);
    assert.equal(result.world, world);
    assert.equal(encodeSnapshot(world), saved);
  });

  it("unloads by leaving the list, and resumes from a snapshot with its own state", () => {
    const saved = encodeSnapshot(beforeHit(1));
    const load = () => decodeSnapshot<World>(saved);
    const encounterAfter = (...extensions: Extension[]) =>
      encodeSnapshot(resolve(load(), ...extensions).world.encounter);
    assert.equal(encounterAfter(), encodeSnapshot(stepEncounter(load().encounter, hit)));
    // Both branches spend the same charge. A counter in the extension's closure would be spent once.
    assert.equal(encounterAfter(thorns), encounterAfter(thorns));
    assert.equal(resolve(load(), thorns).world.extensions.thorns.charges, 0);
  });
});
