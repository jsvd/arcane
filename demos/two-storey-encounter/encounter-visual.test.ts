import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { assertTextDrawn, playFrame } from "../../runtime/testing/index.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { createWorld } from "../../runtime/sim/index.ts";
import { spaceToPixels } from "../../runtime/spatial/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { VIEW } from "./encounter-view.ts";
import { traceLine, traceOf } from "./evidence.ts";
import { keyFor, routes } from "./routes.ts";
import type { Action, Route } from "./routes.ts";

await import("./encounter-visual.ts");
const { __arcaneAgent: agent } = globalThis as unknown as { __arcaneAgent: AgentProtocol<Encounter> };

const HEIGHTS: Record<string, number> = { ground: 0, "stairs.1": 48, "stairs.2": 96, "stairs.3": 144, upper: 192 };
const key = (name: string) => playFrame({ keysPressed: [name] });
/** Click a tile near its far corner, where a step in front does not hide it, or `up` units above its middle. */
function click({ surface, gx, gy }: Spot, up = 0) {
  const inside = up ? 32 : 10;
  const { x, y } = spaceToPixels(gx * 64 + inside, gy * 64 + inside, HEIGHTS[surface] + up, VIEW);
  const { camera } = playFrame({});
  return playFrame({ mouse: { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom, down: [], pressed: [0] } });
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
const byAgent = ({ type, ...args }: Action) => assert.equal(agent.executeAction(type, JSON.stringify(args)).status, "committed");
/** Tab, until the view shows a floor. */
const look = (floor: "auto" | "ground") => {
  for (let i = 0; i < 3 && !playFrame({}).texts.some(({ content }) => content.includes(`Floor: ${floor}`)); i++) key("Tab");
};
/** Only the mouse, as far as it goes. A player who wants to see the ground under the upper floor looks at that floor. */
const byMouse = (action: Action) => {
  const { hero, guard } = agent.captureSnapshot().state;
  look(hero.at.surface === "ground" ? "ground" : "auto");
  if (action.type === "walk") return click(action);
  if (action.type === "attack" || action.type === "steal") return click(guard.at, guard.dazed ? 16 : 56);
  return action.type === "leave" ? click(hero.at, 48) : byKey(action);
};

describe("the gatehouse in a window", () => {
  for (const name of Object.keys(routes) as Route[]) {
    it(`gives the same "${name}" with the keys, the mouse, an agent and step() alone`, () => {
      const expected = traceOf(routes[name]);
      assert.deepEqual(lines(routes[name], byKey), expected);
      assert.deepEqual(lines(routes[name], byAgent), expected);
      assert.deepEqual(lines(routes[name], byMouse), expected);
    });
  }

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
