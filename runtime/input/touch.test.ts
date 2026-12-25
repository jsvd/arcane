import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { setMaxPixelRatio, setMinViewport } from "../rendering/index.ts";
import { createInputMap, setTouchControls } from "./index.ts";

/** What the page is told in the next frame. */
const told = () => {
  recordFrame(() => {});
  return headless!.lastFrame!;
};
const map = createInputMap({
  left: ["GamepadDPadLeft", "ArrowLeft", "a"], jump: { bindings: [" ", "GamepadA"] }, dash: [{ type: "key", key: "KeyX" }], aim: ["MouseLeft", "GamepadB"],
});

describe("setTouchControls", () => {
  it("shows nothing unless a game asks", () => {
    assert.deepEqual(told().touchControls, { buttons: [], directions: {}, diagonals: false });
  });

  it("gives each button the first key of its action, until it is set again", () => {
    setTouchControls(map, { directions: { left: "left", right: undefined }, buttons: { jump: "Jump", dash: "Dash!" }, diagonals: true });
    const expected = { directions: { left: "ArrowLeft" }, buttons: [{ label: "Jump", key: "Space", lit: false }, { label: "Dash!", key: "x", lit: false }], diagonals: true };
    assert.deepEqual([told().touchControls, told().touchControls], [expected, expected]);
    setTouchControls(map, {});
    assert.deepEqual(told().touchControls, { buttons: [], directions: {}, diagonals: false });
  });

  it("lights up the buttons that a game names", () => {
    setTouchControls(map, { buttons: { jump: "Jump", dash: "Dash" }, lit: ["dash"] });
    assert.deepEqual(told().touchControls.buttons.map(({ key, lit }) => [key, lit]), [["Space", false], ["x", true]]);
    assert.throws(() => setTouchControls(map, { buttons: { jump: "Jump" }, lit: ["dash"] }), /"dash" has no button that could light up/);
    setTouchControls(map, {});
  });

  it("refuses an action that it cannot press, and says why", () => {
    assert.throws(() => setTouchControls(map, { buttons: { fly: "Fly" } }), /no action "fly"\. It has left, jump, dash, aim/);
    assert.throws(() => setTouchControls(map, { directions: { up: "aim" } }), /"aim" has no key/);
  });
});

describe("setMinViewport", () => {
  it("is the size of a new window until a game says something else", () => {
    assert.deepEqual(told().minViewport, { width: 800, height: 600 });
    setMinViewport(480, 0);
    assert.deepEqual(told().minViewport, { width: 480, height: 0 });
    for (const [width, height] of [[-1, 5], [NaN, 5], [5, Infinity]]) assert.throws(() => setMinViewport(width, height), /is not a size/);
    setMinViewport(800, 600);
  });
});

describe("setMaxPixelRatio", () => {
  it("is no limit until a game sets one, and cannot make a picture coarser than the game", () => {
    assert.equal(told().maxPixelRatio, null);
    setMaxPixelRatio(1.5);
    assert.equal(told().maxPixelRatio, 1.5);
    for (const most of [0.99, 0, -1, NaN]) assert.throws(() => setMaxPixelRatio(most), /is not 1 or more/);
    setMaxPixelRatio(Infinity);
    assert.equal(told().maxPixelRatio, null);
  });
});
