/** Fingers: which is which, what they came down on, and a stick that comes to the thumb. */
import type { TouchPoint } from "../../../runtime/rendering/index.ts";
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { GENTLE } from "./controls.ts";
import { touchLayout } from "./layout.ts";
import { follow, stickOf, touched } from "./touch.ts";
import type { Finger } from "./touch.ts";

const size = { width: 390, height: 763 }, layout = touchLayout(size), { stick, buttons } = layout;
const on = (at: { x: number; y: number }): string | null => touched(layout, size, at);

type Place = Readonly<{ x: number; y: number }>;
const touch = (id: number, { x, y }: Place, phase: TouchPoint["phase"] = "hold"): TouchPoint => ({ id, x, y, phase });

describe("fingers", () => {
  it("stay on what they came down on, also when another one comes or goes", () => {
    let fingers: readonly Finger[] = follow([], [touch(1, stick, "start")], on);
    fingers = follow(fingers, [touch(1, stick), touch(2, buttons.jump, "start")], on);
    assert.deepEqual(fingers.map((finger) => finger.on), ["stick", "jump"]);
    fingers = follow(fingers, [touch(2, buttons.jump)], on);
    assert.deepEqual(fingers.map((finger) => finger.on), ["jump"]);
    fingers = follow([], [touch(1, stick, "start")], on);
    fingers = follow(fingers, [touch(1, buttons.paw)], on);
    assert.deepEqual([fingers[0].on, fingers[0].from], ["stick", { x: stick.x, y: stick.y }]);
  });
});

describe("the stick", () => {
  const push = (by: number, from = { x: 60, y: 600 }) => stickOf(layout, follow(follow([], [touch(1, from, "start")], on), [touch(1, { x: from.x + by, y: from.y })], on));

  it("stands under the thumb, wherever on the left it comes down", () => {
    assert.deepEqual(push(0), { x: 60, y: 600, right: 0, down: 0 });
    assert.equal(stickOf(layout, []).x, stick.x);
  });
  it("sneaks when it is pushed a little, and walks when it is pushed far", () => {
    assert.ok(push(stick.r * 0.4).right > 0.2 && push(stick.r * 0.4).right < GENTLE);
    assert.ok(push(stick.r * 0.8).right > GENTLE);
  });
  it("is never pushed more than all the way, and follows the thumb", () => {
    const far = push(120);
    assert.ok(Math.abs(far.right - 1) < 1e-9);
    assert.ok(far.x > 60);
  });
  it("does not begin at the top, or on the right", () => {
    assert.equal(on({ x: 60, y: 100 }), null);
    assert.equal(on({ x: 300, y: 400 }), null);
    assert.equal(on(layout.pause), "pause");
  });
});
