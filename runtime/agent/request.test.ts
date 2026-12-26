import { describe, it, assert } from "../testing/harness.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { createTicker, createWorld, defineGame, step } from "../sim/index.ts";
import type { ActionOf, StepResult } from "../sim/index.ts";
import { headless } from "../host/index.ts";
import { isKeyDown, isKeyPressed, isMouseButtonPressed, getMousePosition } from "../rendering/input.ts";
import { getDeltaTime, onFrame } from "../rendering/loop.ts";
import { drawSprite } from "../rendering/sprites.ts";
import { registerAgent } from "./protocol.ts";
import type { AgentProtocol } from "./types.ts";

/** Units on a line. The hero walks and hits, and each step draws a random number, used or not. */
const field = defineGame({
  id: "field",
  revision: 1,
  events: { hurt: { target: "string", amount: "int" } },
  setup: () => ({
    hero: { x: 0, hp: 5 },
    enemies: [{ id: "rat", x: 2, hp: 1 }, { id: "orc", x: 9, hp: 7 }] as readonly { id: string; x: number; hp: number }[],
    luck: 0,
  }),
  actions: {
    walk: {
      description: "Walk one tile",
      args: { direction: ["left", "right"] },
      available: (s, { direction }) => direction === "right" || s.hero.x > 0 || "There is a wall",
      run: (s, { direction }) => ({ ...s, hero: { ...s.hero, x: s.hero.x + (direction === "right" ? 1 : -1) } }),
    },
    hit: {
      description: "Hit an enemy next to the hero",
      args: { target: "string" },
      choices: (s) => s.enemies.map(({ id }) => ({ target: id })),
      available(s, { target }) {
        const enemy = s.enemies.find(({ id }) => id === target);
        return enemy === undefined ? `No enemy ${target}` : Math.abs(enemy.x - s.hero.x) <= 1 || `${target} is too far away`;
      },
      run(s, { target }, ctx) {
        ctx.emit("hurt", { target, amount: 1 });
        return { ...s, enemies: s.enemies.map((e) => e.id === target ? { ...e, hp: e.hp - 1 } : e).filter(({ hp }) => hp > 0) };
      },
    },
    teleport: { description: "Go anywhere", args: { x: "int" }, run: (s, { x }) => ({ ...s, hero: { ...s.hero, x } }) },
    rest: { description: "Sleep", available: (s) => s.enemies.length === 0 || "Enemies are near", run: (s) => s },
  },
  systems: [{ id: "luck", run: (s, ctx) => ({ ...s, luck: ctx.rng.int(1, 1_000_000) }) }],
});
type Action = ActionOf<typeof field>;

/** The live side of a game, and the requests a tool would send to it. */
function session() {
  let world = createWorld(field, { seed: 3 });
  let commits = 0;
  const commit = (result: StepResult<typeof field>) => {
    world = result.world;
    commits++;
  };
  const agent = registerAgent({ game: field, world: () => world, commit, probes: { distance: () => 9 - world.state.hero.x } });
  return {
    agent, commit, world: () => world, commits: () => commits, send: sender(agent),
    set: (to: typeof world) => { world = to; },
  };
}

const sender = (agent: AgentProtocol<any>) => (method: string, params: unknown = {}) => {
  const text = agent.request(method, typeof params === "string" ? params : JSON.stringify(params));
  return { status: Number(text.slice(0, 3)), body: JSON.parse(text.slice(3)) };
};

describe("legal actions", () => {
  it("come with arguments and the reason of each refusal", () => {
    const { send } = session();
    const { status, body } = send("list_actions");
    assert.equal(status, 200);
    assert.equal(body.tick, 0);
    const [walk, hit, teleport, rest] = body.actions;
    assert.deepEqual([walk.args, walk.availability, walk.choices], [
      [{ name: "direction", type: '"left" | "right"' }], "available",
      [{ args: { direction: "right" }, available: true },
        { args: { direction: "left" }, available: false, reason: "There is a wall" }],
    ]);
    // Both listed enemies are too far away, but the list is only a suggestion
    assert.deepEqual([hit.availability, hit.choices.map((c: any) => c.reason)], ["unknown", ["rat is too far away", "orc is too far away"]]);
    assert.deepEqual([teleport.availability, teleport.choices], ["unknown", []]);
    assert.match(teleport.reason, /no values to try for x/);
    assert.deepEqual([rest.availability, rest.reason], ["unavailable", "Enemies are near"]);
  });

  it("are exactly those that a player's step accepts, with the same reasons, in every state of a walk", () => {
    const live = session();
    let asked = 0;
    for (const action of ["right", "hit", "right", "left", "left"]) {
      const before = live.world();
      for (const { name, choices = [{ args: {} }], ...info } of live.agent.listActions()) {
        for (const { args, ...listed } of choices as { args: object; available?: boolean; reason?: string }[]) {
          const [refusal] = step(field, before, [{ type: name, ...args } as Action]).rejected;
          const { available = info.availability === "available", reason = info.reason } = listed;
          assert.deepEqual([available, available ? undefined : reason], [refusal === undefined, refusal?.reason], `${name} ${JSON.stringify(args)}`);
          asked++;
        }
      }
      assert.equal(live.world(), before);
      const next: Action = action === "hit" ? { type: "hit", target: "rat" } : { type: "walk", direction: action as "left" };
      live.commit(step(field, before, [next]));
    }
    assert.ok(asked >= 20);
  });

  it("stay listed when a guard throws, and cut long lists", () => {
    const odd = defineGame({
      id: "odd", revision: 1, setup: () => ({ n: 0 }),
      actions: {
        broken: { description: "", available: () => { throw new Error("no map"); }, run: (s) => s },
        many: { description: "", args: { n: "int" }, choices: () => Array.from({ length: 80 }, (_, n) => ({ n })), run: (s) => s },
        wrong: { description: "", args: { n: "int" }, choices: () => [{ n: 0.5 }], run: (s) => s },
      },
    });
    const world = createWorld(odd, { seed: 1 });
    const [broken, many, wrong] = registerAgent({ game: odd, world: () => world, commit: () => {} }).listActions();
    assert.deepEqual([broken.availability, broken.reason], ["unavailable", 'Action "broken" failed: no map']);
    assert.deepEqual([many.choices!.length, many.moreChoices], [50, 30]);
    assert.deepEqual(wrong.availability, "unknown");
    assert.match(wrong.reason!, /choices of action "wrong" are wrong/);
  });
});

describe("an action request", () => {
  it("says whether it was simulated, committed or rejected, at which tick, and what changed", () => {
    const live = session();
    const start = live.world();
    const walk = { name: "walk", args: { direction: "right" } };

    const preview = live.send("simulate_action", { ...walk, paths: ["hero"] });
    assert.equal(preview.status, 200);
    assert.deepEqual([preview.body.status, preview.body.tick], ["simulated", 0]);
    assert.deepEqual(preview.body.changes, [{ path: "hero.x", before: 0, after: 1 }]);
    assert.deepEqual(preview.body.view, { hero: { x: 1, hp: 5 } });
    assert.equal(live.world(), start, "a preview replaced the world");
    assert.equal(live.commits(), 0);

    const done = live.send("execute_action", { ...walk, paths: ["hero"] });
    assert.deepEqual([done.body.status, done.body.tick, live.world().tick, live.commits()], ["committed", 1, 1, 1]);
    assert.deepEqual([done.body.changes, done.body.view], [preview.body.changes, preview.body.view]);

    const refused = live.send("execute_action", { name: "rest" });
    assert.equal(refused.status, 422);
    assert.deepEqual(
      [refused.body.status, refused.body.code, refused.body.error, refused.body.tick, refused.body.changes],
      ["rejected", "unavailable", "Enemies are near", 1, undefined]);
    assert.equal(live.commits(), 1);
  });

  it("sends changes and events, never the whole state", () => {
    const live = session();
    live.send("execute_action", { name: "walk", args: { direction: "right" } });
    const { body } = live.send("execute_action", { name: "hit", args: { target: "rat" } });
    assert.equal(body.state, undefined);
    assert.deepEqual(body.events, [{ type: "hurt", target: "rat", amount: 1, cause: { action: "hit", index: 0 } }]);
    // The rat was the first of two. The orc behind it did not change.
    const [rat, luck, ...others] = body.changes;
    assert.deepEqual(rat, { path: "enemies.rat", before: { id: "rat", x: 2, hp: 1 } });
    assert.equal(luck.path, "luck");
    assert.deepEqual(others, []);
  });

  it("is refused when the game moved on, and tells the current tick", () => {
    const live = session();
    const seen = live.send("observe").body;
    live.commit(step(field, live.world(), [{ type: "walk", direction: "right" }])); // The player was faster
    const moved = live.world();
    for (const method of ["execute_action", "simulate_action"]) {
      // It would be legal now, which is why the tick has to stop it
      const { status, body } = live.send(method, { name: "hit", args: { target: "rat" }, tick: seen.tick });
      assert.equal(status, 409);
      assert.deepEqual([body.status, body.code, body.tick], ["rejected", "stale", 1]);
      assert.match(body.error, /meant for tick 0, but the game is at tick 1/);
    }
    assert.equal(live.world(), moved);
    assert.equal(live.send("execute_action", { name: "hit", args: { target: "rat" }, tick: 1 }).status, 200);
  });

  it("is refused when the game came back to the same tick another way", () => {
    const live = session();
    const start = live.world();
    live.commit(step(field, start, [{ type: "walk", direction: "right" }]));
    const seen = live.send("observe").body;
    live.set(step(field, start, [{ type: "teleport", x: 5 }]).world); // Undo, then something else
    assert.equal(live.world().tick, seen.tick);
    const walk = { name: "walk", args: { direction: "left" }, tick: seen.tick };
    assert.equal(live.send("execute_action", { ...walk, world: seen.world }).body.code, "stale");
    assert.equal(live.world().state.hero.x, 5);
    assert.equal(live.send("simulate_action", walk).status, 200); // The number alone cannot tell
  });

  it("with malformed parameters changes nothing", () => {
    const live = session();
    const start = encodeSnapshot(live.world());
    const walk = { name: "walk", args: { direction: "right" } };
    const bad: [string, unknown, RegExp][] = [
      ["execute_action", "{", /^Invalid JSON/],
      ["execute_action", [], /Expected an object/],
      ["execute_action", {}, /"name" must be/],
      ["execute_action", { name: "" }, /"name" must be/],
      ["execute_action", { ...walk, args: "right" }, /"args" must be an object/],
      ["execute_action", { ...walk, args: ["right"] }, /"args" must be an object/],
      ["execute_action", { ...walk, tick: "0" }, /"tick" must be a whole number/],
      ["execute_action", { ...walk, tick: -1 }, /"tick" must be a whole number/],
      ["execute_action", { ...walk, world: 7 }, /"world" must be/],
      ["execute_action", { ...walk, tik: 0 }, /Unknown field "tik". Expected name, args, tick, world, paths/],
      ["simulate_action", { ...walk, paths: "hero" }, /"paths" must be a list/],
      ["observe", { probes: ["speed"] }, /Unknown probe "speed". Use distance/],
      ["observe", { probes: "distance" }, /"probes" must be a list/],
      ["play_frames", {}, /"steps" must be a list/],
      ["play_frames", { steps: [] }, /"steps" must be a list/],
      ["play_frames", { steps: [{ keys: ["d"] }] }, /steps\[0\]\.frames must be a whole number from 1/],
      ["play_frames", { steps: [{ frames: 0 }] }, /steps\[0\]\.frames/],
      ["play_frames", { steps: [{ frames: 1 }, { frames: 1, keys: "d" }] }, /steps\[1\]\.keys/],
      ["play_frames", { steps: [{ frames: 1, key: "d" }] }, /unknown field "key"/],
      ["play_frames", { steps: [{ frames: 1, mouse: { x: 0, y: 0, down: true } }] }, /mouse has an unknown field "down"\. Expected x, y, buttons/],
      ["play_frames", { steps: [{ frames: 1, mouse: { x: 1 } }] }, /steps\[0\]\.mouse/],
      ["play_frames", { steps: [{ frames: 3000 }, { frames: 601 }] }, /3601 frames are too many. Play at most 3600 at once, and the rest in the next request/],
      ["list_actions", { all: true }, /Unknown field "all". There are none/],
      ["fly", {}, /Unknown method "fly"/],
    ];
    for (const [method, params, message] of bad) {
      const { status, body } = live.send(method, params);
      assert.deepEqual([status, body.code], [400, "bad-request"], `${method} ${JSON.stringify(params)}`);
      assert.match(body.error, message);
    }
    // Well formed, but wrong for this game
    const wrong = live.send("execute_action", { name: "walk", args: { direction: "up" } });
    assert.deepEqual([wrong.status, wrong.body.code], [422, "invalid-arguments"]);
    assert.deepEqual(live.send("execute_action", { name: "fly" }).body.code, "unknown-action");
    assert.equal(encodeSnapshot(live.world()), start);
    assert.equal(live.commits(), 0);
  });
});

describe("a focused view", () => {
  it("has only the entities and fields that were asked for", () => {
    const { send } = session();
    const { body } = send("observe", { paths: ["enemies.orc", "hero.hp", "enemies.0.id", "enemies.*.x", "enemies.dragon"] });
    assert.deepEqual(body.view, {
      "enemies.orc": { id: "orc", x: 9, hp: 7 }, "hero.hp": 5, "enemies.0.id": "rat", "enemies.*.x": [2, 9],
    });
    assert.deepEqual(body.missing, ["enemies.dragon"]);
    const bare = send("observe").body;
    assert.deepEqual([bare.view, bare.state], [undefined, undefined]);
  });

  it("also limits the listed changes", () => {
    const changes = (paths: string[]) =>
      session().send("simulate_action", { name: "teleport", args: { x: 3 }, paths }).body.changes;
    const moved = { path: "hero.x", before: 0, after: 3 };
    assert.deepEqual(changes(["hero"]), [moved]);
    assert.deepEqual(changes(["hero", "hero.x", "hero"]), [moved]);
    assert.deepEqual(changes(["enemies.*.hp"]), []);
  });

  it("counts the cells of a list, so that tiles in sight do not hide what else changed", () => {
    const cave = defineGame({
      id: "cave", revision: 1,
      setup: () => ({ seen: Array.from({ length: 12 }, () => Array(10).fill(false) as boolean[]), dice: [1, 1, 1, 1], hero: { hp: 5 } }),
      actions: { lamp: { description: "", run: (s) => ({ seen: s.seen.map((row) => row.map(() => true)), dice: [2, 2, 2, 1], hero: { hp: 4 } }) } },
    });
    const world = createWorld(cave, { seed: 1 });
    const send = sender(registerAgent({ game: cave, world: () => world, commit() {} }));
    const lit = (paths?: string[]) => send("simulate_action", { name: "lamp", paths }).body;
    const dice = [0, 1, 2].map((i) => ({ path: `dice.${i}`, before: 1, after: 2 }));
    const hurt = { path: "hero.hp", before: 5, after: 4 };
    assert.deepEqual(lit().changes, [{ path: "seen", count: 120 }, ...dice, hurt]);
    assert.equal(lit().moreChanges, undefined);
    // Who names the list or a part of it gets the cells
    assert.deepEqual(lit(["seen.0.3", "hero"]).changes, [{ path: "seen.0.3", before: false, after: true }, hurt]);
    const all = lit(["seen"]);
    assert.deepEqual([all.changes.length, all.changes[0], all.moreChanges], [100, { path: "seen.0.0", before: false, after: true }, 20]);
  });

  it("names a list entry by index when IDs could be mistaken for one", () => {
    const numbers = defineGame({
      id: "numbers", revision: 1, setup: () => ({ units: [{ id: 1, hp: 3 }, { id: 0, hp: 5 }] }),
      actions: { hurt: { description: "", run: (s) => ({ units: [s.units[0], { id: 0, hp: 4 }] }) } },
    });
    let world = createWorld(numbers, { seed: 1 });
    const agent = registerAgent({ game: numbers, world: () => world, commit: (r) => { world = r.world; } });
    assert.equal(agent.inspect("units.0.hp"), 3);
    assert.deepEqual(sender(agent)("execute_action", { name: "hurt" }).body.changes, [{ path: "units.1.hp", before: 5, after: 4 }]);
  });
});

describe("a game without step", () => {
  /** Edits its object in place, as a small game may. */
  function start() {
    const ball = { x: 0, trail: [] as { x: number }[] };
    onFrame(() => {
      if (isKeyDown("d")) ball.x++;
      for (const dot of ball.trail) dot.x += 10;
      ball.trail.push({ x: ball.x });
    });
    const agent = registerAgent({ name: "ball", probes: { ball: () => ball, broken: () => { throw new Error("no sensor"); } } });
    return { agent, send: sender(agent) };
  }

  it("shows what its probes measure, as its state too", () => {
    const { agent, send } = start();
    const { body } = send("observe", { paths: ["ball.x", "score"] });
    assert.deepEqual([body.probes, body.view, body.missing], [{ ball: { x: 0, trail: [] }, broken: { error: "no sensor" } }, { "ball.x": 0 }, ["score"]]);
    assert.deepEqual([agent.name, agent.inspect("ball.x"), agent.getState().ball], ["ball", 0, { x: 0, trail: [] }]);
    assert.match(agent.describe(), /ball: \{2 keys\}/);
  });

  it("keeps what was measured in each played frame, and lists no changes twice", () => {
    const { ok, frames } = start().agent.play([{ keys: ["d"], frames: 2 }], { probes: ["ball"] });
    assert.ok(ok);
    assert.deepEqual(frames.map(({ probes, changes }) => [probes.ball, changes]),
      [[{ x: 1, trail: [{ x: 1 }] }, []], [{ x: 2, trail: [{ x: 11 }, { x: 2 }] }, []]]);
  });

  it("refuses frames that were meant for an earlier one, because each may have changed it", () => {
    const { send } = start();
    const { tick } = send("observe").body;
    assert.equal(send("play_frames", { steps: [{ frames: 1 }], tick }).status, 200);
    assert.equal(send("play_frames", { steps: [{ frames: 1 }], tick }).status, 409);
  });

  it("has no actions, no way back and no world, and says so", () => {
    const { agent, send } = start();
    assert.deepEqual(send("list_actions").body.actions, []);
    const { status, body } = send("execute_action", { name: "jump" });
    assert.deepEqual([status, body.code, body.error],
      [422, "unknown-action", "This game does not run on step, so it has no actions. Play its keys with play_frames"]);
    assert.throws(() => agent.rewind(), /does not run on step, so it cannot go back/);
    const other = send("execute_action", { name: "jump", world: "00" });
    assert.equal(other.status, 400);
    assert.match(other.body.error, /no world to compare/);
  });
});

describe("played frames", () => {
  const runner = defineGame({
    id: "runner", revision: 1, tickRate: 60,
    setup: () => ({ x: 0, jumps: 0 }),
    actions: {
      run: { description: "", run: (s) => ({ ...s, x: s.x + 2 }) },
      jump: { description: "", run: (s) => ({ ...s, jumps: s.jumps + 1 }) },
    },
  });

  function start() {
    let world = createWorld(runner, { seed: 1 });
    const seen: unknown[] = [];
    const ticker = createTicker(runner);
    onFrame(() => {
      const { x, y } = getMousePosition();
      seen.push([getDeltaTime(), x, y, isMouseButtonPressed(0)]);
      if (isKeyPressed("Space")) ticker.queue({ type: "jump" });
      ticker.advance(getDeltaTime(), (once) => {
        world = step(runner, world, [...(isKeyDown("d") ? [{ type: "run" } as const] : []), ...once]).world;
      });
      if (world.state.x >= 10) throw new Error("fell off");
      drawSprite({ textureId: 1, x: world.state.x, y: 0, w: 1, h: 1 });
    });
    const agent = registerAgent({
      game: runner, world: () => world, commit: (r) => { world = r.world; },
      probes: { x: () => world.state.x, broken: () => { throw new Error("no sensor"); } },
    });
    return { agent, send: sender(agent), seen, world: () => world };
  }

  it("have a tick, the keys, the changes and the probes of the same moment", () => {
    const { send } = start();
    const { status, body } = send("play_frames", {
      steps: [{ keys: ["d", "Space"], frames: 2 }, { keys: ["d"], frames: 1 }, { frames: 2 }],
      probes: ["x"], paths: ["x"], tick: 0,
    });
    assert.equal(status, 200);
    assert.deepEqual(body.frames.map((f: any) => [f.tick, f.input.keysDown, f.input.keysPressed, f.probes.x, f.changes]), [
      [1, ["d", "Space"], ["d", "Space"], 2, [{ path: "x", before: 0, after: 2 }]],
      [2, ["d", "Space"], [], 4, [{ path: "x", before: 2, after: 4 }]],
      [3, ["d"], [], 6, [{ path: "x", before: 4, after: 6 }]],
      [4, [], [], 6, []],
      [5, [], [], 6, []],
    ]);
    const last = body.frames[4];
    assert.deepEqual(last.lastHeld, { frame: body.frames[2].frame, keys: ["d"] });
    assert.deepEqual([body.tick, body.frame, body.view], [5, last.frame, { x: 6 }]);
  });

  it("can be a minute of the game", () => {
    const { send, world } = start();
    assert.equal(send("play_frames", { steps: [{ frames: 3000 }, { frames: 600 }] }).status, 200);
    assert.equal(world().tick, 3600);
  });

  it("show only the last one, and read nothing real", () => {
    const { send, seen } = start();
    const real = headless!.input;
    headless!.input = { ...real, dt: 9, mouse: { x: 7, y: 7, down: [0], pressed: [0] } };
    try {
      send("play_frames", { steps: [{ keys: ["d"], frames: 2 }, { frames: 1, mouse: { x: 30, y: 40, buttons: [0] } }, { frames: 1 }] });
    } finally {
      headless!.input = real;
    }
    assert.deepEqual(seen, [[1 / 60, 0, 0, false], [1 / 60, 0, 0, false], [1 / 60, 30, 40, true], [1 / 60, 30, 40, false]]);
    const { passes } = headless!.lastFrame!;
    assert.deepEqual([passes.length, passes[0].sprites.length, passes[0].sprites[1]], [1, 21, 4]);
  });

  it("report a probe that fails without losing the others", () => {
    assert.deepEqual(start().send("observe").body.probes, { x: 0, broken: { error: "no sensor" } });
  });

  it("stop where the game throws, and say which frames ran", () => {
    const { send, world } = start();
    const { status, body } = send("play_frames", { steps: [{ keys: ["d"], frames: 10 }], probes: ["x"] });
    assert.deepEqual([status, body.ok, body.code, body.frames.length], [500, false, "error", 4]);
    assert.match(body.error, /^Frame \d+ failed: fell off$/);
    assert.equal(body.tick, world().tick);
  });

  it("do not run for another tick, or in a game without frames", () => {
    const { send, seen } = start();
    assert.equal(send("play_frames", { steps: [{ frames: 1 }], tick: 4 }).status, 409);
    assert.deepEqual(seen, []);
    delete (globalThis as any).__frameCallback;
    const { status, body } = send("play_frames", { steps: [{ frames: 1 }] });
    assert.deepEqual([status, body.code, body.frames], [501, "unsupported", []]);
  });
});
