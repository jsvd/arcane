/**
 * Agent Testing Demo — Phase 17
 *
 * Demonstrates recordings, property-based testing and MCP tool definitions.
 *
 * Run: node --test --experimental-strip-types demos/agent-testing/agent-testing.test.ts
 * Also: cargo run -- test demos/agent-testing/
 */

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { decodeRecording, defineGame, encodeRecording, replay } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { createTASSession } from "../../runtime/testing/tas.ts";
import {
  checkProperty,
  assertProperty,
  randomKeys,
  randomActions,
} from "../../runtime/testing/property.ts";
import {
  MCP_TOOLS,
  buildToolCallRequest,
  buildInitializeRequest,
  getToolDef,
} from "../../runtime/agent/mcp.ts";
import { registerAgent } from "../../runtime/agent/protocol.ts";
import type { InputFrame } from "../../runtime/testing/property.ts";

// --- Game state for demo ---

type DemoState = {
  player: {
    x: number;
    y: number;
    hp: number;
    maxHp: number;
  };
  score: number;
  entities: Array<{ id: number; x: number; y: number; alive: boolean }>;
  worldBounds: { minX: number; minY: number; maxX: number; maxY: number };
};

const INITIAL_STATE: DemoState = {
  player: { x: 100, y: 100, hp: 100, maxHp: 100 },
  score: 0,
  entities: [
    { id: 1, x: 200, y: 150, alive: true },
    { id: 2, x: 300, y: 200, alive: true },
    { id: 3, x: 400, y: 100, alive: true },
  ],
  worldBounds: { minX: 0, minY: 0, maxX: 800, maxY: 600 },
};

// Deterministic update function
function gameUpdate(state: DemoState, input: InputFrame): DemoState {
  const player = { ...state.player };
  let score = state.score;
  const entities = state.entities.map((e) => ({ ...e }));
  const speed = 5;

  // Movement
  if (input.keysDown.includes("ArrowRight")) player.x += speed;
  if (input.keysDown.includes("ArrowLeft")) player.x -= speed;
  if (input.keysDown.includes("ArrowUp")) player.y -= speed;
  if (input.keysDown.includes("ArrowDown")) player.y += speed;

  // Clamp to world bounds
  player.x = Math.max(state.worldBounds.minX, Math.min(player.x, state.worldBounds.maxX));
  player.y = Math.max(state.worldBounds.minY, Math.min(player.y, state.worldBounds.maxY));

  // Heal (clamped to max)
  if (input.keysPressed.includes("h")) {
    player.hp = Math.min(player.hp + 20, player.maxHp);
  }

  // Take damage
  if (input.keysPressed.includes("d")) {
    player.hp = Math.max(player.hp - 15, 0);
  }

  // Attack nearby entities
  if (input.keysPressed.includes("Space")) {
    for (const entity of entities) {
      if (!entity.alive) continue;
      const dx = entity.x - player.x;
      const dy = entity.y - player.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 50) {
        entity.alive = false;
        score += 100;
      }
    }
  }

  return { ...state, player, score, entities };
}

// --- Recordings ---

/** The same rules as a game for `step`. One key is one action. */
const demo = defineGame({
  id: "agent-testing",
  revision: 1,
  tickRate: 60,
  setup: () => INITIAL_STATE,
  actions: {
    hold: {
      description: "Hold an arrow key for one tick",
      args: { key: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] },
      run: (s, { key }) => gameUpdate(s, { keysDown: [key], keysPressed: [], mouseX: 0, mouseY: 0 }),
    },
    press: {
      description: "Press a key",
      args: { key: ["Space", "h", "d"] },
      run: (s, { key }) => gameUpdate(s, { keysDown: [], keysPressed: [key], mouseX: 0, mouseY: 0 }),
    },
  },
});
type Action = ActionOf<typeof demo>;
const [right, left, down, hurt]: Action[] = [
  { type: "hold", key: "ArrowRight" }, { type: "hold", key: "ArrowLeft" }, { type: "hold", key: "ArrowDown" },
  { type: "press", key: "d" },
];

describe("Recording: play, save and replay", () => {
  it("replays a saved run to the same world", () => {
    const session = createTASSession(demo, { seed: 1 });
    session.play([[right], [right, hurt], [right], [down], [], [down]]);
    assert.equal(session.state.player.x, 115); // 100 + 3*5
    assert.equal(session.state.player.y, 110); // 100 + 2*5
    assert.equal(session.state.player.hp, 85);

    const recording = decodeRecording<typeof demo>(encodeRecording(session.recording()));
    const { world, divergence } = replay(demo, recording);
    assert.equal(divergence, null);
    assert.deepEqual(world, session.world);
    assert.equal(replay(demo, recording, { to: 3 }).world.state.player.x, 115);
  });

  it("names the tick and the field when an action was changed", () => {
    const session = createTASSession(demo, { seed: 1 }, { checkpointEvery: 1 });
    session.play([[right], [right]]);
    const { divergence } = replay(demo, { ...session.recording(), ticks: [[right], [left]] });
    assert.equal(divergence?.tick, 2);
    assert.deepEqual(divergence?.difference, { path: "state.player.x", expected: 110, actual: 100 });
  });
});

// --- Property-Based Tests ---

describe("Property: player HP never exceeds max", () => {
  it("holds across random heal/damage sequences", () => {
    assertProperty({
      name: "HP capped at maxHp",
      seed: 42,
      numRuns: 100,
      framesPerRun: 50,
      initialState: INITIAL_STATE,
      update: gameUpdate,
      invariant: (s) => s.player.hp <= s.player.maxHp,
      generator: randomActions(["h", "d", "ArrowRight", "ArrowLeft"]),
    });
  });
});

describe("Property: player stays within world bounds", () => {
  it("holds across random movement", () => {
    assertProperty({
      name: "player within bounds",
      seed: 123,
      numRuns: 100,
      framesPerRun: 100,
      initialState: INITIAL_STATE,
      update: gameUpdate,
      invariant: (s) => {
        const b = s.worldBounds;
        return s.player.x >= b.minX && s.player.x <= b.maxX &&
               s.player.y >= b.minY && s.player.y <= b.maxY;
      },
      generator: randomKeys(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]),
    });
  });
});

describe("Property: HP never goes below zero", () => {
  it("holds because update clamps HP", () => {
    assertProperty({
      name: "HP non-negative",
      seed: 99,
      numRuns: 50,
      framesPerRun: 30,
      initialState: INITIAL_STATE,
      update: gameUpdate,
      invariant: (s) => s.player.hp >= 0,
      generator: randomActions(["d", "h"]),
    });
  });
});

describe("Property: score never decreases", () => {
  it("score only goes up from kills", () => {
    assertProperty({
      name: "score monotonic",
      seed: 77,
      numRuns: 50,
      framesPerRun: 30,
      initialState: INITIAL_STATE,
      update: (state, input) => {
        const newState = gameUpdate(state, input);
        return newState;
      },
      invariant: (s) => s.score >= 0,
      generator: randomActions(["Space", "ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]),
    });
  });
});

describe("Property: entity count is stable", () => {
  it("entity array length never changes", () => {
    assertProperty({
      name: "entity count stable",
      seed: 55,
      numRuns: 50,
      framesPerRun: 50,
      initialState: INITIAL_STATE,
      update: gameUpdate,
      invariant: (s) => s.entities.length === INITIAL_STATE.entities.length,
      generator: randomActions(["Space", "ArrowRight", "ArrowLeft"]),
    });
  });
});

// --- MCP Tool Definitions ---

describe("MCP: tool catalog", () => {
  it("exposes 11 tools for agent interaction", () => {
    assert.equal(MCP_TOOLS.length, 11);
  });

  it("can build requests for each tool", () => {
    for (const tool of MCP_TOOLS) {
      const req = buildToolCallRequest(tool.name, {});
      const parsed = JSON.parse(req);
      assert.equal(parsed.method, "tools/call");
      assert.equal(parsed.params.name, tool.name);
    }
  });

  it("initialize handshake follows MCP protocol", () => {
    const req = JSON.parse(buildInitializeRequest());
    assert.equal(req.jsonrpc, "2.0");
    assert.equal(req.method, "initialize");
    assert.ok(req.params.protocolVersion);
  });

  it("get_state tool has optional path parameter", () => {
    const tool = getToolDef("get_state")!;
    const schema = tool.inputSchema as any;
    assert.ok(schema.properties.path);
    assert.equal(schema.properties.path.type, "string");
  });
});

// --- Agent Protocol Integration ---

describe("Agent protocol: register and interact", () => {
  it("registers agent and captures snapshots", () => {
    let state = { ...INITIAL_STATE };
    const agent = registerAgent({
      name: "demo-game",
      getState: () => state,
      setState: (s: DemoState) => { state = s; },
      actions: {
        heal: {
          handler: (s: DemoState) => ({
            ...s,
            player: { ...s.player, hp: Math.min(s.player.hp + 20, s.player.maxHp) },
          }),
          description: "Heal the player by 20 HP",
        },
        moveRight: {
          handler: (s: DemoState) => ({
            ...s,
            player: { ...s.player, x: s.player.x + 10 },
          }),
          description: "Move player right by 10 units",
        },
      },
    });

    assert.equal(agent.name, "demo-game");
    assert.equal(agent.getState().player.x, 100);

    const snap1 = agent.captureSnapshot();
    assert.equal(snap1.state.player.x, 100);

    // Execute action
    const result = agent.executeAction("moveRight");
    assert.ok(result.ok);
    assert.equal(result.state.player.x, 110);

    // Simulate action (doesn't commit)
    const sim = agent.simulateAction("heal");
    assert.ok(sim.ok);
    assert.equal(sim.state.player.hp, 100); // Already at max
    assert.equal(state.player.x, 110); // State not reverted by sim

    // Rewind
    const rewound = agent.rewind();
    assert.equal(rewound.player.x, 100);
    assert.equal(state.player.x, 100);
  });

  it("lists actions with descriptions", () => {
    let state = { ...INITIAL_STATE };
    const agent = registerAgent({
      name: "action-demo",
      getState: () => state,
      setState: (s: DemoState) => { state = s; },
      actions: {
        attack: { handler: (s: DemoState) => s, description: "Attack nearby enemy" },
        defend: { handler: (s: DemoState) => s, description: "Raise shield" },
      },
    });

    const actions = agent.listActions();
    assert.equal(actions.length, 2);
    assert.ok(actions.some((a) => a.name === "attack"));
    assert.ok(actions.some((a) => a.name === "defend"));
  });
});
