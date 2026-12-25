import { describe, it, assert } from "../testing/harness.ts";
import { createRecorder, createWorld, defineGame, describeGame, step } from "../sim/index.ts";
import type { ActionOf, ManifestOptions, Recording, World, StateOf } from "../sim/index.ts";
import { onFrame } from "../rendering/loop.ts";
import { drawSprite } from "../rendering/sprites.ts";
import { isKeyPressed } from "../rendering/input.ts";
import { playFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { registerAgent } from "./protocol.ts";
import type { AgentProtocol, SimAgentConfig } from "./types.ts";

type State = {
  hero: { hp: number; armor: number };
  foes: { id: string; hp: number }[];
  score: number;
};
const events = { hit: { amount: "int" }, hurt: { lost: "int" }, slain: { foe: "string" } } as const;

/** The line of the caller. */
const line = (): number => Number(/:(\d+):\d+\)?$/.exec(new Error().stack!.split("\n")[2])![1]);

const afterArmor = (s: State, amount: number): number => Math.max(0, amount - s.hero.armor); const armorLine = line();

/**
 * Armor makes hits smaller. Hurt heroes heal, and the score follows their HP. `rage` answers a wound with
 * another hit, but only at 2 HP or less, which no run reaches. `rest` is in no run.
 */
const pit = defineGame({
  id: "pit",
  revision: 4,
  events,
  setup: (): State => ({ hero: { hp: 10, armor: 2 }, foes: [{ id: "rat", hp: 3 }, { id: "orc", hp: 9 }], score: 10 }),
  actions: {
    strike: {
      description: "A foe hits the hero", args: { amount: "int" },
      run: (s, { amount }, ctx): State => (ctx.emit("hit", { amount }), s),
    },
    wear: {
      description: "Put on armor", args: { armor: "int" },
      available: (s) => s.hero.hp > 0 || "The hero is dead",
      run: (s, { armor }): State => ({ ...s, hero: { ...s.hero, armor } }),
    },
    stab: {
      description: "Hit a foe for 3", args: { foe: "string" },
      run: (s, { foe }): State => ({ ...s, foes: s.foes.map((f) => f.id === foe ? { ...f, hp: f.hp - 3 } : f).filter(({ hp }) => hp > 0) }),
    },
    rest: { description: "Sleep", run: (s): State => ({ ...s, hero: { ...s.hero, hp: 10 } }) },
  },
  reactions: [
    {
      id: "wound", on: "hit",
      run(s, { amount }, ctx): State {
        const lost = afterArmor(s, amount);
        ctx.emit("hurt", { lost });
        return { ...s, hero: { ...s.hero, hp: s.hero.hp - lost } };
      },
    },
    { id: "rage", on: "hurt", run: (s, _event, ctx): State => (s.hero.hp <= 2 && ctx.emit("hit", { amount: 1 }), s) },
  ],
  systems: [
    { id: "heal", run: (s): State => (s.hero.hp < 10 ? { ...s, hero: { ...s.hero, hp: s.hero.hp + 1 } } : s) },
    { id: "score", after: ["heal"], run: (s): State => (s.score === s.hero.hp ? s : { ...s, score: s.hero.hp }) },
  ],
  invariants: [
    { id: "armor-is-positive", revision: 1, description: "Armor is never negative", state: (s) => s.hero.armor >= 0 || "negative" },
    { id: "hp-in-range", revision: 1, description: "HP stays from 0 to 10", state: (s) => (s.hero.hp >= 0 && s.hero.hp <= 10) || "out of range" },
  ],
});
type Pit = typeof pit;
type Action = ActionOf<Pit>;

const strike = (amount: number): Action => ({ type: "strike", amount });

function record(ticks: readonly Action[]): Recording<Pit> {
  const recorder = createRecorder(pit, { seed: 1 });
  for (const action of ticks) recorder.record(step(pit, recorder.world, [action]));
  return recorder.recording();
}

const evidence = (): ManifestOptions<Pit> => ({
  runs: {
    fight: { recording: record([strike(7), strike(1)]), test: "fight.test.ts" },
    dress: { recording: record([{ type: "wear", armor: 3 }]), test: "dress.test.ts" },
    hunt: { recording: record([{ type: "stab", foe: "rat" }]) },
  },
  views: { bar: (s) => `HP ${s.hero.hp}`, panel: ["state.hero.armor"] },
});

const sender = (agent: AgentProtocol<any>) => (method: string, params: unknown = {}) => {
  const text = agent.request(method, JSON.stringify(params));
  return { status: Number(text.slice(0, 3)), body: JSON.parse(text.slice(3)) };
};

/** A live game with everything registered. */
function session(options: Partial<Pick<SimAgentConfig<Pit>, "evidence" | "recording" | "draw">> = { evidence }) {
  const recorder = createRecorder(pit, { seed: 1 });
  let commits = 0;
  const agent = registerAgent({
    game: pit, world: () => recorder.world, recording: () => recorder.recording(),
    commit: (result) => {
      recorder.record(result);
      commits++;
    },
    ...options,
  });
  const act = (...actions: Action[]) => recorder.record(step(pit, recorder.world, actions));
  return { agent, recorder, act, commits: () => commits, send: sender(agent) };
}

const HP = "state.hero.hp";
const near = (entries: any[]) => entries.map(({ by, distance, via }) => `${distance} ${by} via ${via}`);
const reasons = (body: any): string => body.unknown.map((entry: any) => entry.reason ?? entry).join("\n");

describe("understand", () => {
  it("lists what the game consists of, with lines and with who uses each field", () => {
    const { body, status } = session().send("understand");
    assert.equal(status, 200);
    assert.deepEqual([body.format, body.version, body.game, body.revision, body.turnBased], ["arcane.overview", 1, "pit", 4, false]);
    assert.deepEqual(body.actions.map(({ id }: any) => id), ["rest", "stab", "strike", "wear"]);
    assert.deepEqual(body.systems.map(({ id }: any) => id), ["heal", "score"]);
    const hit = body.events.find(({ id }: any) => id === "hit");
    assert.deepEqual([hit.emitters, hit.reactions.map(({ id }: any) => id)], [["action:strike", "reaction:rage"], ["wound"]]);
    assert.match(body.source, /^runtime\/agent\/ask\.test\.ts:\d+$/);
    assert.match(body.systems[0].source, /^runtime\/agent\/ask\.test\.ts:\d+$/);
    assert.deepEqual(body.fields.find(({ path }: any) => path === HP), {
      path: HP,
      writers: ["reaction:wound", "system:heal"],
      readers: ["guard:wear", "invariant:hp-in-range", "reaction:rage", "reaction:wound", "system:heal", "system:score", "view:bar"],
    });
    assert.deepEqual(body.runs.map(({ id, test }: any) => [id, test]), [["dress", "dress.test.ts"], ["fight", "fight.test.ts"], ["hunt", null]]);
    assert.ok(body.unknown.some(({ about }: any) => about === "action:rest"));
    assert.equal(body.more, undefined);
  });

  it("narrows to some fields and says that it did", () => {
    const { body } = session().send("understand", { paths: ["hero.armor"] });
    assert.deepEqual(body.fields.map(({ path }: any) => path), ["state.hero.armor"]);
    assert.deepEqual([body.actions, body.systems].map((list) => list.map(({ id }: any) => id)), [["wear"], []]);
    assert.deepEqual(body.events.map(({ id, reactions }: any) => [id, reactions.length]), [["hit", 1], ["hurt", 0]]);
    assert.match(reasons(body), /Only what was seen to use the chosen fields is listed/);
  });

  it("says how much a limit cut, and keeps what is unknown about the whole game", () => {
    const { body } = session().send("understand", { limit: 1 });
    assert.deepEqual([body.actions.length, body.more.actions, body.more.invariants, body.more.runs], [1, 3, 1, 2]);
    assert.deepEqual(body.unknown.map(({ about }: any) => about), ["game:pit"]);
    assert.ok(body.more.unknown > 0);
  });
});

describe("the writers of a field", () => {
  it("come with their lines, tests and what they looked at", () => {
    const { body } = session().send("explain", { field: "hero.hp", writers: true });
    assert.deepEqual([body.format, body.version, body.field], ["arcane.writers", 1, HP]);
    const [wound, heal] = body.writers;
    assert.deepEqual([wound.by, wound.runs, wound.tests, heal.by], ["reaction:wound", ["fight"], ["fight.test.ts"], "system:heal"]);
    // The reads name the helper that subtracts the armor.
    assert.deepEqual(wound.reads.find(({ path }: any) => path === "state.hero.armor"), { path: "state.hero.armor", at: `runtime/agent/ask.test.ts:${armorLine}` });
    assert.ok(wound.reads.some(({ path, whole }: any) => path === "state" && whole));
    // `rest` can heal too, but no run shows it.
    assert.match(body.unknown.map(({ about, reason }: any) => `${about} ${reason}`).join("\n"), /action:rest It did not run in any of the runs/);
  });

  it("are unknown, not absent, without a run", () => {
    const { body, status } = session({}).send("explain", { field: "hero.hp", writers: true });
    assert.deepEqual([status, body.writers], [200, []]);
    assert.match(reasons(body), /steps of random games.*unknown, and not unused/);
    assert.match(reasons(body), /strike was not played: declare `choices` for amount/);
    assert.match(reasons(body), /That does not mean that none can/);
  });
});

describe("a game with modifiers", () => {
  const cave = defineGame({
    id: "cave", revision: 1,
    modifiable: { damage: { value: "int", about: { hard: "boolean" } } },
    setup: () => ({ hp: 9, shield: 2, helmet: 1 }),
    actions: {
      fall: { description: "Fall down", run: (s, _args, ctx) => ({ ...s, hp: s.hp - ctx.modify("damage", 5, { hard: true }) }) },
    },
    modifiers: [
      { id: "shield", of: "damage", run: ({ shield }, amount) => amount - shield },
      { id: "helmet", of: "damage", after: ["shield"], run: ({ helmet }, amount, { hard }) => hard ? amount - helmet : amount },
    ],
  });
  function send(method: string, params: unknown) {
    const recorder = createRecorder(cave, { seed: 1 });
    const agent = registerAgent({
      game: cave, world: () => recorder.world, recording: () => recorder.recording(), commit: (result) => recorder.record(result),
      evidence: () => ({ runs: { fall: { recording: recorder.recording(), test: "cave.test.ts" } } }),
    });
    recorder.record(step(cave, recorder.world, [{ type: "fall" }]));
    return sender(agent)(method, params).body;
  }

  it("lists the value with who asks and who changes it, in order", () => {
    const [damage] = send("understand", {}).modifiable;
    assert.deepEqual([damage.id, damage.askers, damage.modifiers.map(({ id }: any) => id)], ["damage", ["action:fall"], ["shield", "helmet"]]);
    assert.match(send("understand", { text: true }).text, /damage: asked by action:fall, changed by shield {2}runtime\/agent\/ask\.test\.ts:\d+, then helmet {2}runtime\/agent\/ask\.test\.ts:\d+/);
  });

  it("explains a change with each modifier", () => {
    const { text } = send("explain", { field: "hp", text: true });
    assert.match(text, /9 -> 7/);
    assert.match(text, /modifier:shield made damage \{"hard":true\} 5 -> 3 {2}runtime\/agent\/ask\.test\.ts:\d+\n +modifier:helmet made damage \{"hard":true\} 3 -> 2 /);
  });

  it("follows a change from what a modifier reads to the rule that asked", () => {
    assert.deepEqual(near(send("impact", { target: "state.shield" }).consumers).slice(0, 2), [
      "1 modifier:shield via state.shield", "2 action:fall via modifiable:damage",
    ]);
    const { fields, producers, consumers } = send("impact", { target: "modifiable:damage" });
    assert.deepEqual(producers.map(({ by, basis }: any) => [by, basis]), [["modifier:helmet", "registered"], ["modifier:shield", "registered"]]);
    assert.deepEqual(consumers.map(({ by, basis }: any) => [by, basis]), [["action:fall", "observed"]]);
    assert.deepEqual(fields.map(({ path }: any) => path), ["state.hp"]);
  });
});

describe("impact", () => {
  it("follows armor over the hit to HP and everything behind it, nearest first", () => {
    const { body, status } = session().send("impact", { target: "hero.armor" });
    assert.equal(status, 200);
    assert.deepEqual([body.format, body.version, body.target], ["arcane.impact", 1, "state.hero.armor"]);
    assert.deepEqual(body.producers.map(({ by }: any) => by), ["action:wear"]);
    // Armor is read by wound, which writes HP. All others read HP, or react to what wound emits.
    assert.deepEqual(near(body.consumers), [
      "1 reaction:wound via state.hero.armor", "1 view:panel via state.hero.armor",
      `2 guard:wear via ${HP}`, `2 reaction:rage via ${HP}`, `2 system:heal via ${HP}`, `2 system:score via ${HP}`, `2 view:bar via ${HP}`,
      "3 action:wear via guard:wear",
    ]);
    assert.deepEqual(body.consumers.map(({ basis }: any) => basis),
      ["observed", "declared", "observed", "observed", "observed", "observed", "observed", "registered"]);
    assert.deepEqual(near(body.invariants), ["1 invariant:armor-is-positive via state.hero.armor", `2 invariant:hp-in-range via ${HP}`]);
    assert.deepEqual(body.events.map(({ id, distance, by, basis }: any) => [id, distance, by, basis]),
      [["hurt", 1, "reaction:wound", "observed"], ["hit", 2, "reaction:rage", "inferred"]]);
    assert.deepEqual(body.fields.map(({ path, distance, by }: any) => [path, distance, by]),
      [[HP, 1, "reaction:wound"], ["state.score", 2, "system:score"]]);
    // Copying `{ ...s }` may use the armor or not.
    assert.deepEqual(body.possible.map(({ by }: any) => by), ["action:stab"]);
    assert.deepEqual([body.cycles.length, /hit/.test(body.cycles[0]), /hurt/.test(body.cycles[0])], [1, true, true]);
    assert.match(body.consumers[0].source, /^runtime\/agent\/ask\.test\.ts:\d+$/);
  });

  it("offers tests as an approximate choice, with the reason, and never as enough", () => {
    const { body } = session().send("impact", { target: "event:hit" });
    assert.equal(body.tests.selection, "approximate");
    assert.match(body.tests.note, /not listed can fail too, so run all of them/);
    // Only `fight` has a hit. The others ran systems that a hit reaches, one rule further on.
    assert.deepEqual(body.tests.candidates.map(({ test, runs, distance, because }: any) => [test, runs, distance, because]),
      [["fight.test.ts", ["fight"], 0, "action:strike"], ["dress.test.ts", ["dress"], 2, "guard:wear"]]);
    assert.match(body.unknown.map(({ about, reason }: any) => `${about} ${reason}`).join("\n"), /run:hunt It names no test/);
    assert.match(reasons(body), /Code outside the rules may use it too/);
  });

  it("still warns about tests when it knows none", () => {
    const { body } = session({}).send("impact", { target: "hurt" });
    assert.deepEqual([body.target, body.tests.selection, body.tests.candidates], ["event:hurt", "approximate", []]);
    assert.match(body.tests.note, /run all of them/);
    // Registration and the text of the rules are enough for these two.
    assert.deepEqual([body.producers, body.consumers].map((list) => list.map(({ by, basis }: any) => [by, basis])),
      [[["reaction:wound", "inferred"]], [["reaction:rage", "registered"], ["reaction:wound", "registered"]]]);
    assert.match(reasons(body), /steps of random games/);
  });

  it("starts from what a rule writes and emits", () => {
    const { body } = session().send("impact", { target: "system:heal" });
    assert.match(body.source, /^runtime\/agent\/ask\.test\.ts:/);
    assert.deepEqual(body.fields[0], { path: HP, distance: 0, by: "system:heal" });
    assert.deepEqual(near(body.consumers)[0], `1 guard:wear via ${HP}`);
    assert.ok(!body.consumers.some(({ by }: any) => by === "system:heal"));
  });

  it("follows only the chosen fields, and says so", () => {
    const { body } = session().send("impact", { target: "hero.armor", paths: ["score"] });
    assert.deepEqual(body.fields, []);
    // HP is not followed, but the event that wound emits is.
    assert.deepEqual(near(body.consumers).slice(2), ["2 reaction:rage via event:hurt"]);
    assert.match(reasons(body), /outside state\.score were not followed/);
  });

  it("does not take a field without readers for unused", () => {
    const { body } = session().send("impact", { target: "foes.orc.hp", limit: 5 });
    assert.equal(body.target, "state.foes[1].hp");
    assert.deepEqual(body.consumers.map(({ by }: any) => by), ["action:stab"]);
    const { body: score } = session().send("impact", { target: "score" });
    // `score` is a field and a system
    assert.equal(score.code, "ambiguous");
    // Nobody can say which foe to stab, so random games never do
    const { body: only } = session({}).send("impact", { target: "state.foes[*].hp" });
    assert.deepEqual(only.consumers, []);
    assert.match(reasons(only), /was seen to read it on its own. That does not mean that none does/);
  });

  it("gives the same text for the same rules in another order", () => {
    const { systems = [], reactions = [], invariants = [], actions, ...rest } = pit;
    const turned = defineGame({
      ...rest, systems: [...systems].reverse(), reactions: [...reactions].reverse(), invariants: [...invariants].reverse(),
      actions: Object.fromEntries(Object.entries(actions).reverse()) as typeof actions,
    } as Pit);
    const answer = (game: Pit) => {
      const world = createWorld(game, { seed: 1 });
      const send = sender(registerAgent({ game, world: () => world, commit: () => {}, evidence }));
      return ["hero.armor", "event:hit", "system:heal"].map((target) => send("impact", { target }).body);
    };
    // The lines of `systems` and so on stay, because the rules are the same functions.
    assert.deepEqual(answer(turned), answer(pit));
  });
});

describe("explain", () => {
  it("names every write of a tick with its causes and reads, as the live game played it", () => {
    const { act, send } = session();
    act({ type: "wear", armor: 3 });
    act(strike(7));
    const { body, status } = send("explain", { field: "hero.hp", tick: 2 });
    assert.equal(status, 200);
    assert.deepEqual([body.format, body.version, body.run, body.field, body.tick], ["arcane.explanation", 1, null, HP, 2]);
    // 7 less 3 armor takes 10 to 6, and healing adds 1.
    assert.deepEqual([body.attribution, body.from, body.to], ["complete", 10, 7]);
    assert.deepEqual(body.writes.map(({ by, before, after }: any) => [by, before, after]), [["reaction:wound", 10, 6], ["system:heal", 6, 7]]);
    assert.deepEqual(body.writes[0].causes[0].action, strike(7));
    assert.deepEqual(body.writes[0].reads.find(({ path }: any) => path === "state.hero.armor"),
      { path: "state.hero.armor", value: 3, at: `runtime/agent/ask.test.ts:${armorLine}` });
  });

  it("finds the latest change without a tick, and refuses to invent one", () => {
    const { act, send } = session();
    assert.deepEqual([send("explain", { field: "score" }).body.attribution, send("explain", { field: "score" }).body.tick], ["unknown", null]);
    assert.match(reasons(send("explain", { field: "score" }).body), /not been played yet\. Recorded runs: fight, dress, hunt/);
    act(strike(7));
    act({ type: "wear", armor: 3 });
    act({ type: "stab", foe: "rat" });
    // Tick 1: 10 - 5 + 1. Tick 2 and 3 heal 1 each.
    assert.deepEqual([send("explain", { field: "hero.hp" }).body.tick, send("explain", { field: "hero.hp" }).body.to], [3, 8]);
    assert.equal(send("explain", { field: "hero.armor" }).body.tick, 2);
    const { body } = send("explain", { field: "hero.hp", tick: 9 });
    assert.deepEqual([body.attribution, body.writes, body.frames], ["unknown", [], null]);
    assert.match(reasons(body), /This recording covers ticks 0 to 3/);
  });

  it("answers from a named run without a live game", () => {
    const { body } = session().send("explain", { field: "hero.hp", run: "fight" });
    assert.deepEqual([body.run, body.tick, body.from, body.to, body.frames], ["fight", 2, 6, 7, null]);
    assert.match(reasons(body), /frames are only known for the live game/);
  });

  it("follows an ID to its place in that tick, and says when the place moved", () => {
    const { act, send } = session();
    act({ type: "stab", foe: "orc" });
    act({ type: "stab", foe: "rat" });
    const { body } = send("explain", { field: "foes.orc.hp", tick: 1 });
    assert.deepEqual([body.field, body.from, body.to, body.attribution], ["state.foes[1].hp", 9, 6, "complete"]);
    assert.ok(!/same place/.test(reasons(body)));
    // The rat is gone after tick 2, and the orc has its place.
    const { body: rat } = send("explain", { field: "foes.rat.hp", tick: 2 });
    assert.deepEqual([rat.field, rat.from, rat.to], ["state.foes[0].hp", 3, 6]);
    assert.match(reasons(rat), /did not have the same place/);
  });

  it("limits and filters the reads, and counts what it left out", () => {
    const { act, send } = session();
    act(strike(7));
    const all = send("explain", { field: "hero.hp" }).body.writes[0].reads.length;
    const { body } = send("explain", { field: "hero.hp", limit: 1 });
    assert.deepEqual([body.writes.length, body.more.writes, body.writes[0].reads.length, body.writes[0].more.reads], [1, 1, 1, all - 1]);
    const { body: some } = send("explain", { field: "hero.hp", paths: ["hero.armor"] });
    assert.deepEqual(some.writes[0].reads.map(({ path }: any) => path), ["state.hero.armor"]);
  });

  it("notices that the live world is not the recorded one", () => {
    const recorder = createRecorder(pit, { seed: 1 });
    recorder.record(step(pit, recorder.world, [strike(7)]));
    const world: World<StateOf<Pit>> = { ...recorder.world, state: { ...recorder.world.state, score: 99 } };
    const send = sender(registerAgent({ game: pit, world: () => world, commit: () => {}, recording: () => recorder.recording() }));
    assert.match(reasons(send("explain", { field: "hero.hp" }).body), /something changed it that was not recorded/);
  });
});

describe("the frames of a tick", () => {
  /** A strike per S and three per T, each healed at once. A frame without a key shows the same world again. */
  function framed() {
    const live = session();
    onFrame(() => {
      if (isKeyPressed("s")) live.act(strike(3));
      if (isKeyPressed("t")) for (let i = 0; i < 3; i++) live.act(strike(3));
    });
    const now = () => live.agent.observe().frame;
    return { ...live, start: now(), frames: (tick: number) => live.send("explain", { field: "hero.hp", tick }).body };
  }

  it("are those that ended with its world, as an observation counts them", () => {
    const { start, frames, act } = framed();
    playFrame({});
    playFrame({ keysPressed: ["s"] });
    playFrame({});
    playFrame({});
    playFrame({ keysPressed: ["s"] });
    assert.deepEqual([frames(1).frames, frames(2).frames], [{ first: start + 2, last: start + 4 }, { first: start + 5, last: start + 5 }]);
    act(strike(3));
    assert.equal(frames(3).frames, null);
    assert.match(reasons(frames(3)), /No frame has ended with tick 3 yet/);
  });

  it("are missing for a tick that passed inside a frame", () => {
    const { start, frames } = framed();
    playFrame({});
    playFrame({ keysPressed: ["t"] });
    assert.deepEqual([frames(2).frames, frames(3).frames], [null, { first: start + 2, last: start + 2 }]);
    assert.match(reasons(frames(2)), /One frame can take several ticks/);
  });

  it("are not those of the same tick before a rewind", () => {
    const { start, frames, recorder, act } = framed();
    const { world } = recorder;
    playFrame({ keysPressed: ["s"] });
    recorder.record({ world, events: [], applied: [], rejected: [] });
    act(strike(5));
    assert.equal(frames(1).frames, null);
    playFrame({});
    assert.deepEqual([frames(1).to, frames(1).frames], [8, { first: start + 2, last: start + 2 }]);
  });

  it("say when an agent played them hidden", () => {
    const { agent, start, frames } = framed();
    agent.play([{ frames: 1, keys: ["s"] }, { frames: 1 }, { frames: 1, keys: ["s"] }]);
    assert.deepEqual([frames(1).frames, frames(2).frames], [{ first: start + 1, last: start + 2, hidden: true }, { first: start + 3, last: start + 3 }]);
  });

  it("are kept for the last 600 worlds only", () => {
    const { frames } = framed();
    for (let i = 0; i < 601; i++) playFrame({ keysPressed: ["s"] });
    assert.equal(frames(1).frames, null);
    assert.match(reasons(frames(1)), /last 600 worlds/);
    assert.ok(frames(2).frames !== null);
  });
});

describe("a question", () => {
  const questions: [string, object][] = [
    ["understand", {}], ["explain", { field: "hero.hp" }], ["explain", { field: "hero.hp", writers: true }],
    ["explain", { field: "hero.hp", run: "fight" }], ["impact", { target: "hero.armor" }],
  ];

  it("changes nothing in the game, its recording, its frames or its next step", () => {
    const { act, send, recorder, commits, agent } = session();
    act(strike(7));
    const [world, frame, recording] = [recorder.world, agent.observe().frame, JSON.stringify(recorder.recording())];
    const picture = headless!.lastFrame;
    const next = step(pit, world, [strike(3)]);
    for (const [method, params] of questions) {
      for (const text of [true, false]) assert.equal(send(method, { ...params, text }).status, 200);
    }
    assert.equal(recorder.world, world);
    assert.deepEqual([commits(), agent.observe().frame, JSON.stringify(recorder.recording())], [0, frame, recording]);
    assert.equal(headless!.lastFrame, picture);
    assert.deepEqual(step(pit, world, [strike(3)]), next);
  });

  it("refuses evidence that would touch the screen or the clock", () => {
    const { send } = session({ evidence: () => ({ ...evidence(), views: { clock: () => isKeyPressed("s") } }) });
    const { body } = send("understand");
    assert.match(reasons(body), /isKeyPressed\(\) cannot be used in a rule/);
  });

  it("sees what is drawn, and throws the drawing away", () => {
    let drawn = 0;
    const draw = ({ hero }: { hero: { hp: number } }) => {
      drawn++;
      drawSprite({ color: { r: 1, g: 0, b: 0, a: 1 }, x: 0, y: 0, w: hero.hp, h: 8 });
    };
    const { send } = session({ evidence, draw });
    const { body } = send("impact", { target: "hero.hp" });
    assert.ok(body.consumers.some(({ by }: any) => by === "view:screen"));
    assert.ok(!send("impact", { target: "hero.armor" }).body.consumers.some(({ by, distance }: any) => by === "view:screen" && distance === 1));
    assert.ok(drawn > 0);
    onFrame(() => {});
    assert.deepEqual(playFrame().sprites, []);
    assert.match(reasons(session({}).send("understand").body), /What the screen shows is unknown/);
  });

  it("answers in short text that keeps every warning", () => {
    const { act, send } = session();
    act(strike(7));
    const text = (method: string, params: object) => send(method, { ...params, text: true }).body.text as string;
    assert.match(text("understand", {}), /^pit, revision 4, no fixed ticks {2}runtime\/agent\/ask\.test\.ts:\d+\nActions:/);
    const why = text("explain", { field: "hero.hp" });
    assert.match(why, /^state\.hero\.hp at tick 1: 10 -> 6, attribution complete\n {2}10 -> 5 {2}reaction:wound {2}runtime\/agent\/ask\.test\.ts:\d+\n/);
    assert.match(why, /because action:strike \{"amount":7\} > hit \{"amount":7\} > reaction:wound/);
    assert.match(why, /read state\.hero\.armor = 2/);
    assert.match(why, /took whole, so it may use anything in: state, state\.hero\n/);
    assert.match(why, /Frames: unknown/);
    const impact = text("impact", { target: "hero.armor", limit: 2 });
    assert.match(impact, /an approximate choice/);
    assert.match(impact, /A test that is not listed can fail too/);
    assert.match(impact, /\.\.\. 6 more/);
    assert.match(impact, /Unknown:/);
    for (const [method, params] of questions) {
      assert.ok(text(method, params).length < JSON.stringify(send(method, params).body).length, method);
    }
  });

  it("with a mistake is refused, with what is wrong", () => {
    const { send } = session();
    const cases: [string, unknown, number, RegExp][] = [
      ["explain", {}, 400, /"field" must be a path/],
      ["impact", { target: 3 }, 400, /"target" must be/],
      ["impact", { target: "hero.hp", depth: 2 }, 400, /Unknown field "depth"\. Expected target, paths, limit, text/],
      ["understand", { limit: 0 }, 400, /"limit" must be a whole number from 1/],
      ["understand", { paths: "hero" }, 400, /"paths" must be a list/],
      ["understand", { text: "yes" }, 400, /"text" must be true or false/],
      ["explain", { field: "hero..hp" }, 400, /has an empty part/],
      ["explain", { field: "state.hero[hp]" }, 400, /cannot be read from "\[hp\]"/],
      ["explain", { field: "foes.*.hp" }, 400, /is many fields/],
      ["explain", { field: "hero.hp", run: "flight" }, 400, /Unknown run "flight"\. Name one of its runs with "run": fight, dress, hunt/],
      ["explain", { field: "hero.hp", writers: true, tick: 1 }, 400, /takes no "tick" or "run"/],
      ["explain", { field: "heroe.hp", writers: true }, 422, /has no field "state\.heroe\.hp", now or in its runs/],
      ["explain", { field: "foes.hp", writers: true }, 422, /has no field "state\.foes\.hp".* Did you mean "state\.foes\[\*\]\.hp"\?/],
      ["explain", { field: "foes.hp", run: "hunt" }, 422, /has no field "state\.foes\.hp".* Did you mean "state\.foes\[\*\]\.hp"\?/],
      ["impact", { target: "foes.hp" }, 422, /no field, rule or event "foes\.hp".* Did you mean "state\.foes\[\*\]\.hp"\?/],
      ["impact", { target: "combat.damage" }, 422, /no field, rule or event "combat\.damage"/],
      ["impact", { target: "event:armor" }, 422, /no field, rule or event/],
      ["impact", { target: "score" }, 422, /can be system:score or state\.score/],
    ];
    for (const [method, params, status, message] of cases) {
      const answer = send(method, params);
      assert.equal(answer.status, status, JSON.stringify(params));
      assert.match(answer.body.error, message);
    }
  });

  it("that this game cannot answer says what is missing", () => {
    const { send } = session({ recording: undefined, evidence });
    const { status, body } = send("explain", { field: "hero.hp" });
    assert.deepEqual([status, body.code], [501, "unsupported"]);
    assert.match(body.error, /Give registerAgent a "recording"\. Name one of its runs with "run": fight, dress, hunt/);

    const plain = sender(registerAgent({ name: "plain", probes: {} }));
    for (const [method, params] of questions) {
      const answer = plain(method, params);
      assert.deepEqual([answer.status, answer.body.code], [501, "unsupported"]);
    }
  });

  it("about a run that the rules play differently now is an error, not a guess", () => {
    const { send } = session({ evidence: () => {
      const { hashes, ...recording } = record([strike(7)]);
      return { runs: { old: { recording: { ...recording, hashes: hashes!.map(() => "0") } } } };
    } });
    for (const [method, params] of [["impact", { target: "hero.hp" }], ["explain", { field: "hero.hp", run: "old" }]] as const) {
      const { status, body } = send(method, params);
      assert.deepEqual([status, body.code], [500, "error"]);
      assert.match(body.error, /does not play the same/);
    }
  });

  it("gets the entries of the manifest, not other ones", () => {
    const { body } = session().send("understand", { limit: 1000 });
    const manifest = describeGame(pit, evidence());
    assert.deepEqual(body.problems, manifest.problems.map(({ message }) => message));
    assert.deepEqual(body.systems, manifest.systems.map(({ id, source }) => ({ id, source })));
  });
});
