import "./roguelike-visual.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { isWalkable } from "./dungeon.ts";
import type { Direction, RoguelikeState } from "./roguelike.ts";

const host = globalThis as unknown as {
  __arcaneAgent: AgentProtocol<RoguelikeState>;
};

const STEPS: [Direction, number, number][] = [["up", 0, -1], ["down", 0, 1], ["left", -1, 0], ["right", 1, 0]];

/** First step of a shortest path to any living enemy. */
function towardEnemy({ player, entities, dungeon }: RoguelikeState): Direction {
  const queue: { x: number; y: number; first?: Direction }[] = [{ ...player.pos }];
  const seen = new Set([`${player.pos.x},${player.pos.y}`]);
  for (const node of queue) {
    for (const [direction, dx, dy] of STEPS) {
      const x = node.x + dx;
      const y = node.y + dy;
      const first = node.first ?? direction;
      if (entities.some((e) => e.hp > 0 && e.pos.x === x && e.pos.y === y)) return first;
      if (seen.has(`${x},${y}`) || !isWalkable(dungeon.tiles[y]?.[x])) continue;
      seen.add(`${x},${y}`);
      queue.push({ x, y, first });
    }
  }
  return "wait";
}

const drawnTexts = () => playFrame().texts.map((text) => text.content);

describe("roguelike defeat screen", () => {
  it("appears once the hero dies, and not before", () => {
    const agent = host.__arcaneAgent;
    assert.ok(!drawnTexts().some((t) => t.startsWith("DEFEATED")));

    // Walking from fight to fight is more than the starting HP can take.
    for (let i = 0; i < 500 && agent.getState().phase === "playing"; i++) {
      agent.executeAction("move", JSON.stringify({ direction: towardEnemy(agent.getState()) }));
    }

    assert.equal(agent.getState().phase, "dead");
    assert.ok(drawnTexts().some((t) => t.startsWith("DEFEATED")));
  });
});
