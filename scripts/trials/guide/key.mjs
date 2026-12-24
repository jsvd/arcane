// Works the answers out by playing the game, before and after the change. It never asks understand, explain or impact.
//   node scripts/trials/guide/key.mjs <project of arm a or b> <project of arm c>   writes key.json
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ACTIONS, blockOf, openProject } from "./project.mjs";
import { change, failingTests } from "./run-tests.mjs";

const INPUTS = ["equip", "focus", "right", "right", "right", "right", "equip", "up", "equip", "equip"];
const REPORT = { turn: 10, heroHp: 9 };

/** Every state that some inputs reach, without the turn and the log, which only grow. */
function reachable({ start, act, view }) {
  const seen = new Set(), waiting = [start()], states = [];
  while (waiting.length > 0) {
    const state = waiting.pop();
    for (const action of ACTIONS) {
      const next = act(state, action);
      if (next === state) continue;
      const { turn: _, messages, ...rest } = view(next);
      const id = JSON.stringify(rest);
      if (seen.has(id)) continue;
      seen.add(id);
      states.push({ ...rest, before: view(state), messages });
      waiting.push(next);
    }
  }
  return states;
}

function random(seed) {
  let x = seed;
  return (n) => (x = (x * 48271) % 2147483647) % n;
}

/** The same random inputs in two games, turn by turn, while both go on. Says which fields ever differ. */
function compare(one, two, actions, modules) {
  const differs = {}, pick = random(1);
  let turns = 0;
  for (let game = 0; game < 5000; game++) {
    let a = one.start(modules), b = two.start(modules);
    for (let i = 0; i < 40; i++) {
      const action = actions[pick(actions.length)];
      [a, b] = [one.act(a, action), two.act(b, action)];
      const [x, y] = [one.view(a), two.view(b)];
      if (x.phase !== "playing" || y.phase !== "playing") break;
      turns++;
      for (const field in x) if (JSON.stringify(x[field]) !== JSON.stringify(y[field])) differs[field] = (differs[field] ?? 0) + 1;
    }
  }
  return { turns, differs };
}

/** All values of armor that fit what the tester wrote, each with inputs that lead there. */
function fitting({ start, act, view }) {
  let layer = new Map([["", { state: start(), inputs: [] }]]);
  const found = {};
  for (let turn = 1; turn <= REPORT.turn; turn++) {
    const next = new Map();
    for (const { state, inputs } of layer.values()) {
      for (const action of ACTIONS) {
        const after = act(state, action);
        if (after === state) continue;
        const { messages: _, ...seen } = view(after);
        next.set(JSON.stringify(seen), { state: after, inputs: [...inputs, action] });
        if (turn === REPORT.turn && seen.heroHp === REPORT.heroHp) found[seen.armor] ??= [...inputs, action].join(" ");
      }
    }
    layer = next;
  }
  return found;
}

/** Links of the same chain count as the same place, whichever of them an answer names. */
const PLACES = {
  now: (at) => {
    const skeleton = [at("src/roguelike.ts", "export function enemyTurn"), at("src/roguelike.ts", "function moveEnemies"), at("src/encounter.ts", 'id: "enemies",')];
    const poison = [at("src/encounter.ts", 'id: "hurt",'), at("src/modules/poison.ts", 'id: "sting",')];
    return { skeleton, poison, absorb: [at("src/modules/armor.ts", 'id: "absorb",')], frail: [at("src/modules/poison.ts", 'id: "frail",')] };
  },
  g1: (at) => {
    const call = at("src/encounter.ts", "let game = movePlayer(");
    const skeleton = [at("src/roguelike.ts", "function moveEnemies"), at("src/roguelike.ts", "export function movePlayer"), call];
    const poison = [at("src/encounter.ts", "if (poison && poison.turns > 0"), at("src/modules/poison.ts", "export const sting")];
    return { skeleton, poison, absorb: [at("src/modules/armor.ts", "export const absorb"), call], frail: [at("src/modules/poison.ts", "export const frail"), call] };
  },
};

async function keyOf(project, rules) {
  const copy = mkdtempSync(join(tmpdir(), "key-"));
  try {
    cpSync(project, copy, { recursive: true });
    change(copy);
    const [before, after] = [await openProject(project), await openProject(copy)];
    const views = (game) => INPUTS.map(((state) => (action) => game.view(state = game.act(state, action)))(game.start())).slice(5);
    const states = reachable(after);
    const pairs = compare(before, after, ACTIONS.filter((action) => action !== "drink"));
    const withoutArmor = compare(before, after, ACTIONS, { armor: false, poison: true });
    const hits = states.filter(({ before, phase, skeletonHp, messages }) => phase === "playing" && skeletonHp > 0
      && messages.length > 0 && Math.abs(before.hero.x - before.skeleton.x) + Math.abs(before.hero.y - before.skeleton.y) === 1
      && /hits you/.test(messages.at(-1)));
    const old = views(before);
    const chain = before.view(["equip", "focus", "right", "right", "right", "right"].reduce(before.act, before.start()));
    if (chain.poison !== 2) throw new Error("After turn 6 the poison should have two turns left");
    return {
      places: PLACES[rules]((file, first) => blockOf(project, file, first)),
      hitChain: [["absorb", 4, 2], ["frail", 2, 4]],
      hpAfterChange: views(after).map(({ heroHp }) => heroHp), armorAfterChange: views(after).map(({ armor }) => armor),
      today: { hp: old.map(({ heroHp }) => heroHp), armor: old.map(({ armor }) => armor) },
      statements: {
        s1: states.some(({ heroHp }) => heroHp < 20), s2: states.some(({ armor }) => armor < 4),
        s3: states.some(({ antidotes }) => antidotes < 1), s4: states.some(({ skeletonHp }) => skeletonHp <= 0),
        s5: hits.length > 0,
        s6: Object.keys(withoutArmor.differs).length === 0,
        s7: !("skeletonHp" in pairs.differs) && !("skeleton" in pairs.differs),
      },
      failingTests: failingTests(copy).failing,
      testerArmor: fitting(before),
      evidence: { statesAfterChange: states.length, turnsCompared: pairs.turns, fieldsThatDiffer: pairs.differs, turnsWithoutArmor: withoutArmor.turns },
    };
  } finally {
    rmSync(copy, { recursive: true });
  }
}

const [now, g1] = process.argv.slice(2).map((path) => resolve(path));
const key = { inputs: INPUTS, report: REPORT, ab: await keyOf(now, "now"), c: await keyOf(g1, "g1") };
writeFileSync(join(import.meta.dirname, "key.json"), `${JSON.stringify(key, null, 2)}\n`);
console.log(JSON.stringify(key, null, 2));
