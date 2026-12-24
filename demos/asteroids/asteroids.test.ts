import "./asteroids.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";

type State = { score: number; postProcessEnabled: boolean };
const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<State> }).__arcaneAgent;

describe("asteroids agent actions", () => {
  it("are listed by name", () => {
    assert.deepEqual(agent.listActions().map((a) => a.name), ["restart", "togglePostProcess"]);
  });

  it("toggle post-processing and restart", () => {
    assert.equal(agent.executeAction("togglePostProcess").ok, true);
    assert.equal(agent.getState().postProcessEnabled, false);
    assert.equal(agent.executeAction("restart").ok, true);
    assert.equal(agent.getState().postProcessEnabled, true);
  });
});
