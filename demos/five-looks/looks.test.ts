import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/index.ts";
import type { FrameInput } from "../../runtime/host/types.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { HIGH, STEP, WIDE, game } from "./game.ts";
import type { Cell } from "./game.ts";
import { newGame, shown, viewOf } from "./five-looks.ts";
import { LOOKS } from "./looks/index.ts";
import { WAYS, actionsOf } from "./ways.ts";

const PHONE = { width: 390, height: 763, scale: 3 };
let fingers = 0;
const frame = (input: Partial<FrameInput> = {}) => playFrame({ viewport: PHONE, dt: 1 / 10, ...input });
const wait = (frames: number) => { for (let i = 0; i < frames; i++) frame(); };
/** A finger that comes down, moves and is lifted. */
function press(x: number, y: number, toX = x, toY = y): void {
  const id = ++fingers;
  frame({ touches: [{ id, x, y }] });
  frame({ touches: [{ id, x: toX, y: toY }] });
  frame();
}
function button(id: string): void {
  const { x, y, w, h } = viewOf(PHONE.width, PHONE.height).buttons.find((each) => each.id === id)!;
  press(x + w / 2, y + h / 2);
}
const placeOf = (cell: Cell) => shown().look.placeOf(cell, viewOf(PHONE.width, PHONE.height));

describe("five looks of one game", () => {
  it("has five looks, and the page has a button for each and one for a new game", () => {
    assert.deepEqual(LOOKS.map(({ id }) => id), ["ink", "tube", "pixels", "clay", "paper"]);
    const { buttons, area } = viewOf(PHONE.width, PHONE.height);
    assert.deepEqual(buttons.map(({ id }) => id), [...LOOKS.map(({ id }) => id), "new"]);
    for (const { x, y, w, h } of buttons) assert.ok(w >= 44 && h >= 44 && x >= 0 && x + w <= PHONE.width && y + h <= PHONE.height && y >= area.y + area.h);
  });

  for (const look of LOOKS) {
    it(`plays a whole game by taps in ${look.name}, and finds the same world as the rules alone after every turn`, () => {
      const { moves, outcome } = WAYS[0];
      button(look.id);
      wait(7);
      newGame(0);
      assert.equal(shown().look, look);
      let world = createWorld(game, { seed: 1, options: { room: 0 } });
      assert.deepEqual(shown().world.state, world.state);
      actionsOf(moves).forEach((action, i) => {
        const { hero } = world.state;
        const to = action.type === "go" ? STEP[action.direction] : { x: 0, y: 0 };
        const at = placeOf(hero), there = placeOf({ x: hero.x + to.x, y: hero.y + to.y });
        // A tap on the tile, or a swipe that way
        if (i % 3 === 2 && action.type === "go") press(195, 300, 195 + (there.x - at.x), 300 + (there.y - at.y));
        else press(there.x, there.y);
        world = step(game, world, [action]).world;
        assert.deepEqual([shown().world.tick, shown().world.state], [world.tick, world.state]);
        for (let k = 0; k < 3; k++) {
          const { sprites, meshes } = frame();
          assert.ok(sprites.length + meshes.length > 2);
          for (const { x, y, w, h } of sprites) assert.ok([x, y, w, h].every(Number.isFinite));
          for (const { vertices } of meshes) assert.ok(vertices.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
        }
        assert.deepEqual(shown().world.state, world.state);
      });
      assert.equal(world.state.outcome, outcome);
      wait(14);
    });

    it(`finds every tile under a finger in ${look.name}`, () => {
      const view = viewOf(PHONE.width, PHONE.height);
      for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
        const at = look.placeOf({ x, y }, view);
        assert.deepEqual(look.cellAt(at.x, at.y, view), { x, y });
        assert.ok(at.x > 0 && at.x < PHONE.width && at.y > 0 && at.y < view.area.y + view.area.h);
      }
    });
  }

  it("begins the next room after a win, with a tap anywhere or a key", () => {
    newGame(2);
    button("new");
    for (const next of [0, 1, 2]) {
      const { moves } = WAYS.find((way) => way.room === shown().world.state.room && way.outcome === "won")!;
      for (const action of actionsOf(moves)) frame({ keysPressed: ["direction" in action ? `Arrow${action.direction[0].toUpperCase()}${action.direction.slice(1)}` : "Space"] });
      assert.equal(shown().world.state.outcome, "won");
      press(195, 300); // Too early: the end was not seen yet
      assert.equal(shown().world.state.outcome, "won");
      wait(14);
      press(195, 300);
      assert.deepEqual([shown().world.tick, shown().world.state.room], [0, next]);
    }
  });

  it("changes the look in the middle of a turn, and nothing else", () => {
    newGame(0);
    button("ink");
    wait(7);
    frame({ keysPressed: ["ArrowUp"] });
    LOOKS.forEach((look, i) => {
      const before = shown().world;
      frame({ keysPressed: [`${i + 1}`] });
      wait(2);
      assert.deepEqual([shown().look.id, shown().world === before], [look.id, true]);
      frame({ keysPressed: [`Arrow${i % 2 ? "Up" : "Down"}`] });
    });
  });
});
