/**
 * One extension reacting to a real hit, as an ordered reaction inside a step. The store observers it
 * replaced are recorded in docs/audits/state-ownership.md.
 */
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { defineGame, step } from "../../runtime/sim/index.ts";
import type { ReactionRule, World } from "../../runtime/sim/index.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import { createEncounter, encounter, routes } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";

/** The fixture's last step: the hero deals 8 of 10 HP, then the skeleton deals 4 of 20. */
const [approach, hit] = [routes.damage.slice(0, -1), routes.damage[routes.damage.length - 1]];
const hitPoints = ({ state: { game } }: World<Encounter>) => ({ hero: game.player.hp, enemy: game.entities[0].hp });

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
