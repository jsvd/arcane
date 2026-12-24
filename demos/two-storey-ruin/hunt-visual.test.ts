import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { assertTextDrawn, playFrame } from "../../runtime/testing/index.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import type { Hunt } from "./hunt.ts";

await import("./hunt-visual.ts");
const { __arcaneAgent: agent } = globalThis as unknown as { __arcaneAgent: AgentProtocol<Hunt> };

describe("the hunt in a window", () => {
  it("walks with the arrow keys, and changes the foliage without touching the hunt", () => {
    playFrame({ keysPressed: ["ArrowUp"] });
    assert.deepEqual(agent.inspect("hero"), { surface: "ground", gx: 0, gy: 3 });

    const before = agent.getState();
    const some = playFrame({});
    const more = playFrame({ keysPressed: ["f"] });
    assertTextDrawn(more, "Arrows Walk   Space Wait   F Foliage 1   R Restart", { screenSpace: true });
    assert.ok(more.shapes.length > some.shapes.length);
    assert.equal(agent.getState(), before);

    playFrame({ keysPressed: ["r"] });
    assert.deepEqual(agent.inspect("hero"), { surface: "ground", gx: 0, gy: 4 });
  });
});
