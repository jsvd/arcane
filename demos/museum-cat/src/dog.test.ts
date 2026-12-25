/** The dog, and the lamp: what they do, and that the player can see it coming. */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import type { Action } from "./controls.ts";
import { CAT, DOG, GUARD, LIGHT, T } from "./config.ts";
import { lampSpot, levelOf } from "./level.ts";
import { playOn, withCat } from "./play.ts";
import { sees } from "./sight.ts";
import { distance, startOf } from "./state.ts";
import type { State } from "./state.ts";

const start = startOf("sleeping-dog");
const bed = levelOf(start).cushion;
/** Without guards, to look at the dog alone. */
const alone: State = { ...start, guards: [] };
const [dog] = alone.dogs;
const walking = (x: number, y: number, pace: "walk" | "sneak") => (): Action[] => [{ type: "walk", x, y, pace }];
const woke = ({ dogs }: State): boolean => dogs[0].doing !== "sleeps";

describe("the dog", () => {
  it("sleeps while the cat sneaks past its nose, and wakes when it walks", () => {
    const from = withCat(alone, { x: 5.2 * T, y: 5.5 * T });
    assert.ok(!woke(playOn(from, 240, walking(100, 0, "sneak")).state), "sneaking");
    const { state, ticks } = playOn(from, 240, walking(100, 0, "walk"), woke);
    assert.ok(woke(state) && ticks > 40, `after ${ticks} ticks`);
  });

  it("forgives one step, and shows that it has heard it", () => {
    const { state } = playOn(withCat(alone, { x: 6 * T, y: 5.5 * T }), 24, walking(100, 0, "walk"));
    assert.ok(state.dogs[0].stir > 0 && !woke(state));
    assert.equal(playOn(state, 120).state.dogs[0].stir, 0);
  });

  it("hears nothing beyond its circle, not even a crash", () => {
    const far = withCat(alone, { x: dog.x - DOG.ears - 8, y: dog.y });
    assert.ok(!woke(playOn(far, 60, (_state, tick) => (tick === 0 ? [{ type: "meow" }] : [])).state));
    const near = withCat(alone, { x: dog.x - DOG.ears + 8, y: dog.y });
    assert.ok(woke(playOn(near, 60, (_state, tick) => (tick === 0 ? [{ type: "meow" }] : [])).state));
  });

  it("stretches, runs to the cat, barks four times, and goes home to sleep", () => {
    const called = withCat(alone, { x: 5.6 * T, y: 4.5 * T });
    const { state, events } = playOn(called, 1500, (_state, tick) => (tick === 0 ? [{ type: "meow" }] : []), ({ dogs, clock }) => clock > 60 && dogs[0].doing === "sleeps");
    assert.equal(events.filter((event) => event.type === "noise" && event.what === "bark").length, DOG.barks);
    assert.equal(state.dogs[0].doing, "sleeps");
    assert.ok(distance(state.dogs[0], dog) < 1);
  });

  it("leaves a cat in bed alone", () => {
    const awake: State = { ...alone, dogs: [{ ...dog, doing: "plays", barks: DOG.barks }] };
    const { events } = playOn({ ...awake, cat: { ...awake.cat, ...bed, asleep: true } }, 400);
    assert.ok(!events.some(({ type }) => type === "noise"));
  });

  it("calls a guard with its barking, and he sends it to bed", () => {
    const state = withCat({ ...start, dogs: [{ ...dog, doing: "plays", barks: DOG.barks }] }, { x: 9.9 * T, y: 1.4 * T, z: 120 });
    const { state: after, events } = playOn(state, 900, () => [], ({ dogs }) => dogs[0].doing === "home");
    assert.ok(events.some((event) => event.type === "heard" && event.what === "bark"));
    assert.equal(after.dogs[0].doing, "home");
  });
});

describe("a lamp", () => {
  const hall = startOf("lights-out");
  const level = levelOf(hall);
  const lamp = lampSpot(level.lights[0])!;
  const beside = withCat(hall, { x: lamp.x - 32, y: lamp.y });
  const click = (_state: State, tick: number): Action[] => (tick === 0 ? [{ type: "paw" }] : []);

  it("goes off with a pat, and the guard sees only two tiles far, and only there", () => {
    const { state, events } = playOn(beside, 1, click);
    assert.deepEqual(state.lights, [false]);
    assert.ok(events.some((event) => event.type === "noise" && event.what === "click"));
    const guard = { ...hall.guards[0], x: 7.3 * T, y: 5.5 * T, dx: 1, dy: 0 };
    const at = (far: number) => ({ x: guard.x + far, y: guard.y, z: CAT.middle });
    const dark = levelOf(state);
    assert.ok(sees(level, guard, at(GUARD.sight - 4)) && !sees(dark, guard, at(LIGHT.sight + 4)) && sees(dark, guard, at(LIGHT.sight - 4)));
    // From the dark he looks well into the other half: it matters where the cat is.
    const out = { ...guard, x: 7.5 * T, y: 8.5 * T, dx: -1 };
    assert.ok(sees(dark, out, { x: 4.5 * T, y: 8.5 * T, z: CAT.middle }));
  });

  it("is switched on again by the guard, who heard it", () => {
    const off = playOn(beside, 1, click).state;
    const { events, ticks } = playOn({ ...off, cat: { ...off.cat, ...level.cushion, asleep: true } }, 900, () => [], ({ lights: [on] }) => on);
    assert.ok(events.some((event) => event.type === "switched" && event.on));
    assert.ok(ticks > 120, `the cat has only ${ticks} ticks`);
  });

  it("is noticed by a guard who did not hear it, when he walks into the dark", () => {
    const { state, events } = playOn({ ...hall, lights: [false] }, 900, () => [], ({ lights: [on] }) => on);
    assert.deepEqual(state.lights, [true]);
    assert.ok(events.some((event) => event.type === "switched"));
  });
});

describe("two guards", () => {
  const hall = startOf("two-guards");
  it("do not both go to look: the nearest goes, and the other keeps walking", () => {
    const { state } = playOn(withCat(hall, { x: 4.5 * T, y: 3.4 * T }), 2, (_state, tick) => (tick === 0 ? [{ type: "meow" }] : []));
    assert.equal(state.guards[0].doing, "listen");
    const both: State = { ...hall, guards: [hall.guards[0], { ...hall.guards[1], x: 9.5 * T, y: 3.5 * T }] };
    const called = playOn(withCat(both, { x: 5.5 * T, y: 3.4 * T }), 2, (_state, tick) => (tick === 0 ? [{ type: "meow" }] : [])).state;
    assert.deepEqual(called.guards.map(({ doing }) => doing), ["listen", "nod"]);
    const later = playOn({ ...called, cat: { ...called.cat, ...levelOf(hall).cushion, asleep: true } }, 60).state;
    assert.deepEqual(later.guards.map(({ doing }) => doing), ["search", "round"]);
  });

  it("find their distance again after they have met", () => {
    const met: State = { ...hall, guards: hall.guards.map((guard) => ({ ...guard, x: 2.5 * T, y: 2.5 * T, stop: guard.id === "guard" ? 1 : 3 })) };
    const { state } = playOn(met, 40 * 60);
    assert.ok(distance(state.guards[0], state.guards[1]) > 4 * T, JSON.stringify(state.guards));
  });

  it("do not step onto the bed when they come to look at it", () => {
    const { cushion } = levelOf(hall);
    let { state } = playOn(hall, 1, () => [{ type: "meow" }]);
    state = { ...state, cat: { ...state.cat, asleep: true } };
    for (let i = 0; i < 600; i++) {
      state = playOn(state, 1).state;
      assert.ok(state.guards.every((guard) => distance(guard, cushion) > 40));
    }
  });
});
