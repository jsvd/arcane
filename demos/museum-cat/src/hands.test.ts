/** The whole way from the title to a won room without a keyboard: with two thumbs on a phone, and with a gamepad. */
import { assert, describe, it, playFrame } from "../../../runtime/testing/index.ts";
import { menuLayout, touchLayout } from "./layout.ts";
import { createPilot, robFirstRoom, robTheShelves } from "./pilot.ts";
import type { State } from "./state.ts";
import { createThumbs, GENTLY, itemsNow, wayOf } from "./thumbs.ts";
import { currentProgress, currentShell, currentWorld } from "./visual.ts";

const state = (): State => currentWorld().state;

describe("with two thumbs, on a phone that is held sideways", () => {
  const size = { width: 750, height: 369 }, { pause } = touchLayout(size);
  const { frame, press, tapOn, waitFor } = createThumbs(size, 3);
  const pilot = createPilot(state, press);

  it("finds the way through the menus", () => {
    frame();
    tapOn("options");
    assert.equal(currentShell().page, "options");
    tapOn("motion");
    assert.equal(currentProgress().lessMotion, true);
    tapOn("back");
    tapOn("rooms");
    assert.equal(currentShell().page, "rooms");
    tapOn("first-vase");
    waitFor("play");
  });

  it("does not choose what the finger slides away from", () => {
    frame({ id: 1, x: pause.x, y: pause.y });
    frame();
    assert.equal(currentShell().page, "pause");
    const { items } = menuLayout("pause", 4, size), [{ x, y, w }] = items;
    for (const at of [x + w / 2, x + w / 4, x - 20]) frame({ id: 2, x: at, y: y + 10 });
    frame();
    assert.equal(currentShell().page, "pause");
    tapOn("resume");
    assert.equal(currentShell().page, "play");
  });

  it("wins the first room", () => {
    robFirstRoom(pilot);
    assert.equal(state().phase, "won");
    assert.equal(state().tries, 0);
    waitFor("won");
    tapOn("next");
    assert.equal(state().level, "shelves");
  });

  it("wins the second one, which needs jumps and a paw at the right place", () => {
    press([]); // The thumb comes down first, and then it pushes.
    robTheShelves(pilot);
    waitFor("won");
    assert.deepEqual(currentProgress().unseen, ["first-vase", "shelves"]);
  });
});

describe("with a gamepad", () => {
  let before: readonly string[] = [];
  const frame = (down: readonly string[] = [], axes: Readonly<Record<string, number>> = {}) => {
    const pressed = down.filter((button) => !before.includes(button));
    before = down;
    return playFrame({ gamepad: { count: 1, name: "Pad", down, pressed, axes } });
  };
  const hit = (button: string): void => { frame([button]); frame(); };
  const lean = (x: number, y: number, frames: number): void => { for (let i = 0; i < frames; i++) frame([], { LeftStickX: x, LeftStickY: y }); frame(); };
  const press = (keys: readonly string[]): void => {
    const { right, down } = wayOf(keys), push = keys.includes("Shift") ? GENTLY : 1;
    frame([...(keys.includes("Space") ? ["A"] : []), ...(keys.includes("e") ? ["X"] : []), ...(keys.includes("m") ? ["Y"] : [])],
      { ...(right ? { LeftStickX: right * push } : {}), ...(down ? { LeftStickY: down * push } : {}) });
  };
  const pilot = createPilot(state, press);

  it("goes on from the label, over the list of rooms, and back", () => {
    frame();
    lean(1, 0, 3); lean(1, 0, 3);
    assert.equal(currentShell().focus, 2, "one step for each push of the stick");
    hit("A");
    assert.equal(currentShell().page, "rooms");
    hit("B");
    assert.equal(currentShell().page, "won");
    assert.equal(currentShell().focus, 2, "where it came from");
    hit("A");
    const marked = (): string => itemsNow()[currentShell().focus].id;
    for (let i = 0; i < 6 && marked() !== "first-vase"; i++) hit("DPadLeft");
    assert.equal(marked(), "first-vase");
    hit("A");
    assert.equal(currentShell().page, "play");
    assert.equal(state().level, "first-vase");
  });

  it("goes on by itself while the stick is held, but slowly", () => {
    hit("Start");
    assert.equal(currentShell().page, "pause");
    const at = currentShell().focus;
    lean(0, 1, 10);
    assert.equal(currentShell().focus, at + 1);
    lean(0, 1, 26);
    assert.equal(currentShell().focus, at + 3);
    hit("Start");
    assert.equal(currentShell().page, "play");
  });

  it("walks to all eight sides, as far as the stick is pushed", () => {
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4, right = Math.cos(angle), down = Math.sin(angle);
      for (const [push, pace] of [[1, "walk"], [GENTLY, "sneak"]] as const) {
        frame([], { LeftStickX: right * push, LeftStickY: down * push });
        const { cat } = state();
        // On the screen, x of the floor leads to the lower right and y to the lower left.
        const screen = { right: (cat.dx - cat.dy) * Math.SQRT1_2, down: (cat.dx + cat.dy) * Math.SQRT1_2 };
        assert.ok(Math.hypot(screen.right - right, screen.down - down) < 0.03, `${i}: ${JSON.stringify(screen)}`);
        assert.equal(cat.pace, pace);
      }
    }
    for (const [x, focus] of [[0, 3], [0, 2]] as const) { if (focus === 3) hit("Start"); lean(x, -1, 2); assert.equal(currentShell().focus, focus, "up, and around the edge"); }
    hit("Start");
  });

  it("names its own buttons", () => {
    const shown = frame().texts.map(({ content }) => content);
    assert.ok(!shown.includes("Shift") && !shown.includes("Space"), shown.join(" "));
  });

  it("wins the first room", () => {
    hit("Start"); hit("DPadDown"); hit("A");
    assert.ok(state().clock <= 2, "from its beginning");
    robFirstRoom(pilot);
    assert.equal(state().phase, "won");
    for (let i = 0; i < 100; i++) frame();
    hit("X");
    assert.equal(state().level, "first-vase");
    assert.equal(state().phase, "playing");
  });
});
