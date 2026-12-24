import "./menu-flow.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { targets } from "./targets.ts";
import type { Target, TargetsState } from "./targets.ts";

const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<TargetsState> }).__arcaneAgent;
const texts = () => playFrame().texts.map(({ content }) => content);

/** Press a key and wait for the fade. */
function press(key: string): string[] {
  playFrame({ keysPressed: [key], keysDown: [key] });
  for (let i = 0; i < 40; i++) playFrame();
  return texts();
}

describe("menu flow", () => {
  it("goes from the title through a whole game to its end and back into a new one", () => {
    assert.ok(texts().includes("ARCANE"));
    assert.ok(press("Space").includes("MAIN MENU"));
    assert.ok(press("Enter").some((text) => text.startsWith("Time: 30s")));
    while (agent.getState().targets.length === 0) playFrame();
    const [{ x, y }] = agent.getState().targets;
    assert.equal(agent.executeAction("click", JSON.stringify({ x, y })).ok, true);
    const { score } = agent.getState();
    assert.ok(score > 0);

    const { timeLeft } = agent.getState();
    assert.ok(press("Escape").includes("PAUSED"));
    assert.equal(agent.getState().timeLeft, timeLeft, "time passed during the pause");
    press("Enter");

    for (let i = 0; i < 1900; i++) playFrame();
    assert.deepEqual(texts().slice(0, 3), ["GAME OVER", `Score: ${score}`, `Best: ${score}`]);
    press("Enter");
    assert.equal(agent.getState().score, 0);
    for (let i = 0; i < 1900; i++) playFrame();
    assert.deepEqual(texts().slice(0, 3), ["GAME OVER", "Score: 0", `Best: ${score}`]);
  });

  it("gives more points for small targets and fast clicks, to the one on top", () => {
    const start = createWorld(targets, { seed: 1, options: { width: 800, height: 600 } });
    const click = (...list: Target[]) => step(targets, { ...start, state: { ...start.state, targets: list } }, [{ type: "click", x: 100, y: 100 }]);
    const slow: Target = { x: 100, y: 100, size: 58, timer: 1.9, maxTimer: 2 };
    const fast: Target = { x: 105, y: 100, size: 30, timer: 0, maxTimer: 3 };
    assert.equal(click(slow).world.state.score, 2);
    // 3 for a size of 30 and 9 for 3 seconds left
    assert.equal(click(fast).world.state.score, 12);
    assert.equal(click(slow, fast).world.state.score, 12);
    assert.equal(click({ ...slow, x: 130 }).rejected[0].reason, "There is no target");
  });
});
