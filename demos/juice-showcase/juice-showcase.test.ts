// Loading the demo registers its agent, which rejects state that cannot be copied.
import "./juice-showcase.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";

type State = { juiceEnabled: boolean };
const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<State> }).__arcaneAgent;

describe("juice showcase state", () => {
  it("can be changed by an agent action", () => {
    const result = agent.executeAction("toggleJuice");
    assert.equal(result.ok, true);
    assert.equal(agent.getState().juiceEnabled, false);
  });
});
