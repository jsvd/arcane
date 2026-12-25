import { createWorld, step } from "../../../runtime/sim/index.ts";
import type { ActionOf, EventOf } from "../../../runtime/sim/index.ts";
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { GUARD, MEOW, NOTICE, T, TICK_RATE } from "./config.ts";
import { game } from "./game.ts";
import { levelOf } from "./level.ts";
import { distance, startOf } from "./state.ts";
import type { Cat, Guard, State } from "./state.ts";

type Action = ActionOf<typeof game>;
function scene(cat: Partial<Cat>, guard: Partial<Guard>): State {
  const state = startOf();
  return { ...state, cat: { ...state.cat, asleep: false, idle: 0, ...cat }, guards: [{ ...state.guards[0], ...guard }] };
}
function play(state: State, until: (state: State) => boolean, most: number, actions: (state: State, tick: number) => Action[] = () => []) {
  let world = { ...createWorld(game, { seed: 1 }), state };
  const events: EventOf<typeof game>[] = [];
  let ticks = 0;
  for (; ticks < most && !until(world.state); ticks++) {
    const result = step(game, world, actions(world.state, ticks));
    world = result.world;
    events.push(...result.events);
  }
  return { state: world.state, events, ticks };
}
const never = (): boolean => false;
const caught = ({ phase }: State): boolean => phase === "caught";
/** In the free row 6, where nothing stands between them. */
const row = 6.5 * T;
const lookingWest = { x: 5.5 * T, y: row, dx: -1, dy: 0 };

describe("a guard", () => {
  it("walks his round and comes back to where he began", () => {
    const start = startOf();
    const { ticks } = play(start, ({ guards: [guard], clock }) => clock > 600 && guard.stop === 0 && guard.gaze.length === 0, 60 * TICK_RATE);
    assert.ok(ticks > 15 * TICK_RATE && ticks < 32 * TICK_RATE, `${ticks} ticks`);
  });

  it("needs time to notice the cat, and more when it is far away", () => {
    const near = play(scene({ x: 4.5 * T, y: row }, lookingWest), caught, 600);
    const far = play(scene({ x: 1.6 * T, y: row }, { ...lookingWest, x: 4.8 * T }), caught, 600);
    assert.ok(caught(near.state) && caught(far.state));
    assert.ok(near.ticks > 0.4 * TICK_RATE, `caught after ${near.ticks} ticks, nobody can react to that`);
    assert.ok(far.ticks > near.ticks + 25, `${near.ticks} near, ${far.ticks} far`);
    assert.deepEqual(near.events.map(({ type }) => type).slice(0, 2), ["spotted", "caught"]);
  });

  it("stares before he comes", () => {
    const seen = play(scene({ x: 2 * T, y: row }, lookingWest), ({ guards: [{ notice }] }) => notice > 100, 60);
    assert.equal(seen.state.guards[0].doing, "stare");
    const sure = play(seen.state, ({ guards: [{ doing }] }) => doing === "search", 200);
    assert.ok(sure.state.guards[0].notice >= NOTICE.sure);
    assert.equal(sure.state.guards[0].clue?.what, "cat");
  });

  it("forgets a glimpse and goes on with his round", () => {
    const glimpse = play(scene({ x: 2 * T, y: row }, lookingWest), ({ guards: [{ notice }] }) => notice > 60, 60).state;
    const gone = play({ ...glimpse, cat: { ...glimpse.cat, x: 9.5 * T, y: 8.5 * T } }, ({ guards: [{ doing }] }) => doing === "round", 60);
    assert.equal(gone.state.guards[0].doing, "round");
    assert.equal(play(gone.state, ({ guards: [{ notice }] }) => notice === 0, 60).state.guards[0].notice, 0);
  });

  it("does not suspect a sleeping cat, even right in front of him", () => {
    const { cat } = startOf();
    const { state } = play(scene({ ...cat, asleep: true }, { x: cat.x + 1.5 * T, y: cat.y, dx: -1, dy: 0 }), never, 120);
    assert.equal(state.phase, "playing");
    assert.equal(state.guards[0].notice, 0);
  });

  it("has the cat when he falls over it", () => {
    const { events } = play(scene({ x: lookingWest.x + 20, y: row }, lookingWest), caught, 5);
    assert.ok(events.some((event) => event.type === "caught" && event.why === "touched"));
  });

  it("goes to look where it meowed, finds nobody, and goes back to his round", () => {
    const from = { x: 2.5 * T, y: 3.5 * T };
    let state = scene(from, { x: 5.5 * T, y: row, dx: 0, dy: 1 });
    assert.ok(distance(from, state.guards[0]) < MEOW.heard);
    const called = play(state, never, 1, () => [{ type: "meow" }]);
    assert.ok(called.events.some((event) => event.type === "heard" && event.what === "meow"));
    assert.equal(called.state.guards[0].doing, "listen");
    state = { ...called.state, cat: { ...startOf().cat } };
    const there = play(state, ({ guards: [guard] }) => guard.doing === "search" && guard.path.length === 0, 400);
    assert.ok(there.ticks > GUARD.listen, "he listens first");
    assert.ok(distance(there.state.guards[0], from) < T);
    assert.equal(play(there.state, ({ guards: [{ doing }] }) => doing === "round", 400).state.guards[0].doing, "round");
  });

  it("does not forget a cat that meows while he stares at it", () => {
    const glimpse = play(scene({ x: 2 * T, y: row }, lookingWest), ({ guards: [{ notice }] }) => notice > 20, 60).state;
    const called = play(glimpse, never, 1, () => [{ type: "meow" }]).state;
    const gone = play({ ...called, cat: { ...startOf().cat } }, ({ guards: [{ doing }] }) => doing !== "stare", 60).state;
    assert.equal(gone.guards[0].doing, "search");
  });

  it("does not see so far when the cat is high up, and keeps his eyes on it when he does", () => {
    const start = startOf("shelves");
    const on = (id: string, x: number): State => {
      const { area, top } = levelOf(start).things[id].solid;
      return { ...start, cat: { ...start.cat, asleep: false, x: area.x0 + x, y: (area.y0 + area.y1) / 2, z: top } };
    };
    const below = (state: State, rows: number): State => ({ ...state, guards: [{ ...start.guards[0], x: state.cat.x, y: state.cat.y + rows * T, dx: 0, dy: -1, doing: "round" }] });
    const seen = (state: State): number => play(state, never, 2).state.guards[0].notice;
    assert.ok(seen(below(on("case", 40), 1.9)) > 0 && seen(below(on("case", 40), 2.6)) === 0, "a case");
    assert.ok(seen(below(on("shelf", 80), 1.2)) === 0, "a shelf");
    const { state, events } = play(below(on("case", 40), 1.9), caught, 400);
    assert.ok(caught(state) && events.some((event) => event.type === "caught" && event.why === "seen"));
  });

  it("hears nothing beyond the ring", () => {
    const place = { x: 1.6 * T, y: 1.6 * T };
    const state = scene(place, { x: 8.5 * T, y: row, dx: 0, dy: 1 });
    assert.ok(distance(place, state.guards[0]) > MEOW.heard);
    assert.ok(!play(state, never, 1, () => [{ type: "meow" }]).events.some(({ type }) => type === "heard"));
  });

  it("turns no faster than the player can see", () => {
    let { state } = play(scene({ x: 5.5 * T, y: 7.6 * T }, { x: 5.5 * T, y: row, dx: 0, dy: -1 }), never, 1, () => [{ type: "meow" }]);
    for (let i = 0; i < 60; i++) {
      const before = state.guards[0];
      state = play(state, never, 1).state;
      const { dx, dy } = state.guards[0];
      assert.ok(before.dx * dx + before.dy * dy > Math.cos((1.05 * GUARD.turn * Math.PI) / 180 / TICK_RATE));
    }
  });
});
