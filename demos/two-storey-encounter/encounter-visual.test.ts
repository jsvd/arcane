import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { headless } from "../../runtime/host/index.ts";
import { assertTextDrawn, playFrame } from "../../runtime/testing/index.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { createWorld, seek } from "../../runtime/sim/index.ts";
import { spaceToPixels } from "../../runtime/spatial/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { encounter } from "./encounter.ts";
import type { Actor, Encounter } from "./encounter.ts";
import { openView, VIEW } from "./encounter-view.ts";
import { record, traceLine, traceOf } from "./evidence.ts";
import { keyFor, routes } from "./routes.ts";
import type { Action, Route } from "./routes.ts";

await import("./encounter-visual.ts");
const { __arcaneAgent: agent } = globalThis as unknown as { __arcaneAgent: AgentProtocol<Encounter> };

const HEIGHTS: Record<string, number> = { ground: 0, "stairs.1": 48, "stairs.2": 96, "stairs.3": 144, upper: 192 };
const key = (name: string) => playFrame({ keysPressed: [name] });
/** The mouse `up` units above a point of a tile. */
function mouseAt({ surface, gx, gy }: Spot, [x0, y0]: readonly number[], up: number, pressed: number[]) {
  const { x, y } = spaceToPixels(gx * 64 + x0, gy * 64 + y0, HEIGHTS[surface] + up, VIEW);
  const { camera } = playFrame({});
  return playFrame({ mouse: { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom, down: [], pressed } });
}
/** Look for a part of something that can be seen, with Tab for the other views, and click it. */
function click(target: Spot | Actor, spot: Spot, up = 0) {
  for (let tabs = 0; tabs < 3; tabs++) {
    for (const point of up ? [[32, 32]] : [[10, 10], [10, 54], [54, 10], [54, 54]]) {
      mouseAt(spot, point, up, []);
      if (JSON.stringify(agent.observe({ probes: ["pointed"] }).probes.pointed) === JSON.stringify(target)) return mouseAt(spot, point, up, [0]);
    }
    key("Tab");
  }
  throw new Error(`No view shows ${JSON.stringify(target)} at ${JSON.stringify(spot)} in turn ${now()}`);
}
const { rng } = createWorld(encounter, { seed: 1 });
const now = () => {
  const { state, tick } = agent.captureSnapshot();
  return traceLine({ tick, state, rng });
};

/** Play a route in one way, and return the line of each turn. */
const lines = (actions: readonly Action[], act: (action: Action) => unknown): string[] => {
  key("r");
  return [now(), ...actions.map((action) => { act(action); return now(); })];
};
const byKey = (action: Action) => key(keyFor(action, agent.captureSnapshot().state.hero.at));
/** The button of a gamepad for each key. */
const PAD: Record<string, string> = {
  ArrowRight: "DPadRight", ArrowDown: "DPadDown", ArrowLeft: "DPadLeft", ArrowUp: "DPadUp", a: "X", b: "Y", e: "A", g: "B",
  "1": "LeftBumper", "2": "RightBumper", x: "RightTrigger", Space: "LeftTrigger",
};
const byPad = (action: Action) => {
  const pressed = [PAD[keyFor(action, agent.captureSnapshot().state.hero.at)]];
  playFrame({ gamepad: { count: 1, name: "test", down: pressed, pressed, axes: {} } });
};
const byAgent = ({ type, ...args }: Action) => assert.equal(agent.executeAction(type, JSON.stringify(args)).status, "committed");
/** Only the mouse, as far as it goes. */
const byMouse = (action: Action) => {
  const { hero, guard } = agent.captureSnapshot().state;
  if (action.type === "walk") return click({ surface: action.surface, gx: action.gx, gy: action.gy }, action);
  if (action.type === "attack" && action.target === "bat") return click("bat", agent.captureSnapshot().state.bat.at, 16);
  if (action.type === "attack" || action.type === "steal") return click("guard", guard.at, guard.dazed ? 16 : 56);
  return action.type === "leave" ? click("hero", hero.at, 48) : byKey(action);
};

describe("the gatehouse in a window", () => {
  for (const name of Object.keys(routes) as Route[]) {
    it(`gives the same "${name}" with the keys, a gamepad, the mouse, an agent and step() alone`, () => {
      const expected = traceOf(routes[name]);
      assert.deepEqual(lines(routes[name], byKey), expected);
      assert.deepEqual(lines(routes[name], byPad), expected);
      assert.deepEqual(lines(routes[name], byAgent), expected);
      assert.deepEqual(lines(routes[name], byMouse), expected);
    });
  }

  it("has a button on a phone for every key", () => {
    playFrame({});
    const { buttons, directions } = headless!.lastFrame!.touchControls;
    const keys = [...buttons.map((button) => button.key), ...Object.values(directions)];
    const needed = Object.values(routes).flat().filter(({ type }) => type !== "walk").map((action) => keyFor(action, { gx: 0, gy: 0 }));
    for (const key of [...needed, "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Tab", "s", "l", "r", "t", "m"]) assert.ok(keys.includes(key), key);
  });

  it("opens the floor before the guard and the bat, but not under the hero", () => {
    // Turn 22 of the trick. The guard is on the last step, at (3, 0), and the bat right under the floor, at (4, 2).
    // The guard is also behind (4, 0), the head of the stairs, where the hero stands.
    const { state } = seek(encounter, record(routes.trick), 22);
    assert.deepEqual(state.hero.at, { surface: "upper", gx: 4, gy: 0 });
    const open = openView(state, "auto").cut.filter(({ id }) => id === "upper").map(({ area }) => [area.x0 / 64, area.y0 / 64]);
    assert.deepEqual(open, [[3, 1], [4, 1], [4, 2]]);
  });

  it("plays the same with any light, which says what it is and changes only itself", () => {
    key("r");
    // The upper floor is 5 boxes around its holes. Then the ground, 3 steps, 2 walls and 3 bodies. Only the first step is flat
    const frames = [["off", undefined], ["rays", 14], ["floors", 7]].map(([light, boxes]) => {
      assert.deepEqual(lines(routes.trick, byKey), traceOf(routes.trick));
      const frame = key("r");
      assert.ok(frame.texts.some(({ content }) => content.includes(`T Light: ${light}`)), `the HUD does not say ${light}`);
      assert.deepEqual([frame.lighting.space?.shadows ?? "off", frame.lighting.space && frame.lighting.space.boxes.length / 6], [light, boxes]);
      key("t");
      return frame;
    });
    for (const { sprites } of frames) {
      // The HUD has another word and so other glyphs
      const building = (all: typeof sprites) => all.filter(({ screenSpace }) => !screenSpace);
      assert.deepEqual(building(sprites), building(frames[0].sprites));
      assert.ok(building(sprites).every(({ inSpace }) => inSpace), "a sprite would stay bright in the dark");
    }
  });

  it("plays the same in mist, which follows whoever is on the ground from tile to tile", () => {
    key("r");
    assert.equal(playFrame({}).mist, undefined);
    key("m");
    assert.deepEqual(lines(routes.trick, byKey), traceOf(routes.trick));
    const start = key("r").mist!;
    /** Position and speed of the first mover, which is the hero. */
    const hero = () => [...playFrame({}).mist!.steps[0].subarray(12, 16)].map(Math.round);
    assert.ok(start.steps.length === 1 && start.walls.includes(255));
    for (let i = 0; i < 20; i++) playFrame({});
    assert.deepEqual(hero(), [32, 288, 0, 0]);
    key("ArrowRight");
    const [x, , speed] = hero();
    assert.ok(x > 32 && x < 96 && speed === 420, `${x} at ${speed}`);
    for (let i = 0; i < 20; i++) playFrame({});
    assert.deepEqual(hero(), [96, 288, 0, 0]);
    assertTextDrawn(playFrame({}), "T Light: off   M Mist: on", { screenSpace: true });
    key("m");
  });

  it("says how it ended", () => {
    lines(routes.fight, byKey);
    const won = playFrame({});
    for (const text of ["You are out", "Hero 2/6  sword", "Guard 0/6", "The gate opens"]) assertTextDrawn(won, text, { screenSpace: true });
    lines(routes.defeat, byKey);
    assertTextDrawn(playFrame({}), "The hero is dead", { screenSpace: true });
    assertTextDrawn(key("r"), "Hero 6/6  sword", { screenSpace: true });
  });

  it("goes on from a save in the middle of the fight, to the same end", () => {
    lines(routes.fight.slice(0, 11), byKey);
    assertTextDrawn(key("s"), "Saved", { screenSpace: true });
    const saved = agent.getState();
    // Play on badly and start over. The save does not care
    key("Space");
    key("r");
    assert.equal(now(), traceOf([])[0]);
    assertTextDrawn(key("l"), "Loaded", { screenSpace: true });
    assert.deepEqual(agent.getState(), saved);
    routes.fight.slice(11).forEach(byKey);
    assert.equal(now(), traceOf(routes.fight).at(-1));
    key("r");
  });

  it("tells the player and the agent why something does not work", () => {
    key("r");
    assertTextDrawn(key("g"), "The gate is somewhere else", { screenSpace: true });
    assert.equal(agent.executeAction("leave").error, "The gate is somewhere else");
    const leave = agent.listActions().find(({ name }) => name === "leave")!;
    assert.deepEqual([leave.availability, leave.reason], ["unavailable", "The gate is somewhere else"]);
    assert.equal(now(), traceOf([])[0]);
  });
});
