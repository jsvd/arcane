/**
 * Saves of a small game, carried through two content and rule changes.
 *
 * v1  The equipped weapon's attack is added to hero.attack.
 * v2  The item "rusty_sword" is renamed "iron_sword".
 * v3  hero.equipped becomes hero.equipment, and attack bonuses are looked up when needed. The sword now gives +4.
 *
 * V1 and V2 are the exact text that the store wrote with the rules of the time. Never regenerate them:
 * they stand for files on players' disks. Add a new text when the save version changes.
 * docs/save-migrations.md explains the steps.
 */
import { describe, it, assert } from "../testing/harness.ts";
import { createRecording, emptyFrame, replay } from "../testing/replay.ts";
import { createRng } from "../state/index.ts";
import type { Rng } from "../state/index.ts";
import { createSaveStore } from "./save.ts";
import { createMemoryStorage } from "./storage.ts";
import type { LoadFailure, Migration, SaveStoreConfig } from "./types.ts";

// Turn 2 of a hunt. One of two wolves is dead, and the sword that is equipped is the second item.
const V1 =
  '{"format":"arcane.save","metadata":{"slot":"slot1","timestamp":1735000000000,"version":1,"label":"Wolf hunt"},' +
  '"state":{"format":"arcane.snapshot","version":1,"data":["record",[["rng",["rng",["record",[["__brand","PRNGState"],["seed",7],["s0",-651099305],["s1",-77419235],["s2",-999490182],["s3",-857288036]]]]],' +
  '["turn",2],["hero",["record",[["hp",17],["attack",5],["equipped","item_2"]]]],' +
  '["items",["array",[["record",[["id","item_1"],["kind","wooden_club"]]],["record",[["id","item_2"],["kind","rusty_sword"]]]]]],' +
  '["wolves",["array",[["record",[["id","wolf_3"],["hp",9]]],["record",[["id","wolf_2"],["hp",16]]]]]],' +
  '["quest",["record",[["id","wolf_hunt"],["target","wolf_2"],["slain",1]]]]]]}}';

const V2 =
  '{"format":"arcane.save","metadata":{"slot":"slot1","timestamp":1735000000000,"version":2,"label":"Wolf hunt"},' +
  '"state":{"format":"arcane.snapshot","version":1,"data":["record",[["rng",["rng",["record",[["__brand","PRNGState"],["seed",7],["s0",-651099305],["s1",-77419235],["s2",-999490182],["s3",-857288036]]]]],' +
  '["turn",2],["hero",["record",[["hp",17],["attack",5],["equipped","item_2"]]]],' +
  '["items",["array",[["record",[["id","item_1"],["kind","wooden_club"]]],["record",[["id","item_2"],["kind","iron_sword"]]]]]],' +
  '["wolves",["array",[["record",[["id","wolf_3"],["hp",9]]],["record",[["id","wolf_2"],["hp",16]]]]]],' +
  '["quest",["record",[["id","wolf_hunt"],["target","wolf_2"],["slain",1]]]]]]}}';

// --- The game at version 3 ---

const ITEMS: Record<string, { attack: number }> = { wooden_club: { attack: 1 }, iron_sword: { attack: 4 } };
const QUESTS: Record<string, { goal: number }> = { wolf_hunt: { goal: 2 } };

type Game = {
  rng: Rng;
  turn: number;
  hero: { hp: number; attack: number; equipment: { weapon: string | null; armor: string | null } };
  items: { id: string; kind: string }[];
  wolves: { id: string; hp: number }[];
  quest: { id: string; target: string | null; slain: number };
};

/** The hero strikes the wolf that the quest names. It bites back if it lives. Both roll 1d6. */
function strike(s: Game): Game {
  const wolf = s.wolves.find(({ id }) => id === s.quest.target);
  if (!wolf) return s;
  const weapon = s.items.find(({ id }) => id === s.hero.equipment.weapon);
  const hp = wolf.hp - s.hero.attack - (weapon ? ITEMS[weapon.kind].attack : 0) - s.rng.int(1, 6);
  if (hp > 0) {
    const wolves = s.wolves.map((w) => w === wolf ? { ...w, hp } : w);
    return { ...s, turn: s.turn + 1, wolves, hero: { ...s.hero, hp: s.hero.hp - s.rng.int(1, 6) } };
  }
  const wolves = s.wolves.filter((w) => w !== wolf);
  const slain = s.quest.slain + 1;
  const target = slain < QUESTS[s.quest.id].goal ? wolves[wolves.length - 1].id : null;
  return { ...s, turn: s.turn + 1, wolves, quest: { ...s.quest, slain, target } };
}

/** The state a new version 3 game would have at the point of the saves: seed 7 with three dice used. */
function fresh(): Game {
  const rng = createRng(7);
  for (let i = 0; i < 3; i++) rng.int(1, 6);
  return {
    rng, turn: 2,
    hero: { hp: 17, attack: 2, equipment: { weapon: "item_2", armor: null } },
    items: [{ id: "item_1", kind: "wooden_club" }, { id: "item_2", kind: "iron_sword" }],
    wolves: [{ id: "wolf_3", hp: 9 }, { id: "wolf_2", hp: 16 }],
    quest: { id: "wolf_hunt", target: "wolf_2", slain: 1 },
  };
}

type Item = { id: string; kind: string };
type V1Game = { items: Item[] };
type V2Game = { hero: { hp: number; attack: number; equipped: string | null }; items: Item[] };

const migrations: Migration[] = [
  {
    version: 2, description: "rename rusty_sword to iron_sword",
    up(data) {
      const s = data as V1Game;
      return { ...s, items: s.items.map((i) => i.kind === "rusty_sword" ? { ...i, kind: "iron_sword" } : i) };
    },
  },
  {
    version: 3, description: "add equipment slots and take the weapon bonus out of attack",
    up(data) {
      const s = data as V2Game;
      const { equipped, hp, attack } = s.hero;
      // The bonuses of version 2, not ITEMS. The sword has changed since, and may change again.
      const bonuses: Record<string, number> = { wooden_club: 1, iron_sword: 3 };
      let bonus = 0;
      if (equipped !== null) {
        const item = s.items.find(({ id }) => id === equipped);
        if (!item) throw new Error(`equipped item ${equipped} does not exist`);
        bonus = bonuses[item.kind];
        if (bonus === undefined) throw new Error(`equipped item ${item.kind} has no known bonus`);
      }
      return { ...s, hero: { hp, attack: attack - bonus, equipment: { weapon: equipped, armor: null } } };
    },
  },
];

const config: SaveStoreConfig<Game> = {
  version: 3,
  migrations,
  validate({ hero, items, wolves, quest }) {
    const { weapon } = hero.equipment;
    if (weapon !== null && !items.some(({ id }) => id === weapon)) throw new Error(`equipped item ${weapon} does not exist`);
    if (quest.target !== null && !wolves.some(({ id }) => id === quest.target)) {
      throw new Error(`quest target ${quest.target} does not exist`);
    }
  },
  missingContent: ({ items, quest }) => [
    ...items.map(({ kind }) => kind).filter((kind) => !Object.hasOwn(ITEMS, kind)),
    ...[quest.id].filter((id) => !Object.hasOwn(QUESTS, id)),
  ],
};

/** A version 3 store whose slot "slot1" holds the given text. */
function storeWith(text: string) {
  const storage = createMemoryStorage();
  storage.write("arcane_save_slot1", text);
  return createSaveStore({ ...config, storage });
}

function load(saves: ReturnType<typeof storeWith>): Game {
  const result = saves.load("slot1");
  if (!result.ok) throw new Error(`load failed: ${result.reason}: ${result.message}`);
  return result.state;
}

const update = (s: Game) => strike(s);
const turns = (count: number) => createRecording<Game>(Array.from({ length: count }, () => emptyFrame()));
/** Paths where two states differ, RNG cursors included. */
const difference = (a: Game, b: Game) => replay(turns(0), update, a, { expectedFinalState: b }).error;

/**
 * The next two turns, worked out by hand. The hero hits for 2 + 4 + 1d6. The dice after the first three are
 * 2, 4, 3, 4: see DICE in contracts.test.ts, computed outside the engine.
 */
function assertNextTurns(start: Game, label: string): void {
  const wolf = (s: Game) => s.wolves.find(({ id }) => id === "wolf_2")?.hp ?? null;
  const row = (s: Game) => [s.turn, s.hero.hp, wolf(s), s.quest.slain, s.quest.target];
  const third = strike(start); // Hits for 8 and is bitten for 4.
  assert.deepEqual(row(third), [3, 13, 8, 1, "wolf_2"], `${label}: turn 3`);
  const fourth = strike(third); // Hits for 9 and kills.
  assert.deepEqual(row(fourth), [4, 13, null, 2, null], `${label}: turn 4`);
  assert.deepEqual(fourth.wolves, [{ id: "wolf_3", hp: 9 }], `${label}: the other wolf`);
  assert.equal(fourth.rng.int(1, 6), 4, `${label}: next die`);
}

describe("saves from versions 1 and 2", () => {
  for (const [name, text] of [["v1", V1], ["v2", V2]]) {
    it(`loads ${name} as the equivalent version 3 state and plays the same turns`, () => {
      const saves = storeWith(text);
      assert.equal(difference(load(saves), fresh()), undefined);
      const final = replay(turns(2), update, fresh()).finalState;
      assert.equal(replay(turns(2), update, load(saves), { expectedFinalState: final }).error, undefined);
      assertNextTurns(load(saves), name);
      assertNextTurns(fresh(), "fresh");
      assert.equal(saves.readRaw("slot1"), text, "loading changed the file");
    });
  }

  it("finds the weapon and the quest target by ID after their lists change order", () => {
    const state = load(storeWith(V1));
    assertNextTurns({ ...state, items: [...state.items].reverse(), wolves: [...state.wolves].reverse() }, "reversed");
  });

  it("removes the old weapon bonus once, however often the save is loaded and written back", () => {
    const saves = storeWith(V1);
    assert.equal(load(saves).hero.attack, 2);
    for (let i = 1; i <= 3; i++) {
      const state = load(saves);
      assert.equal(state.hero.attack, 2, `load ${i}: the bonus was removed again`);
      assert.deepEqual(saves.save(state, { slot: "slot1" }), { ok: true });
    }
    assert.equal(difference(load(saves), fresh()), undefined);
  });
});

describe("a save that cannot be loaded", () => {
  const edit = (from: string, to: string) => {
    assert.equal(V1.split(from).length, 2, `${from} must occur once`);
    return V1.replace(from, to);
  };
  const cases: [string, string, LoadFailure, RegExp][] = [
    ["an equipped item of an unknown kind", edit("rusty_sword", "moon_blade"), "migration-failed", /version 3 .*moon_blade has no known bonus/],
    ["an item that the game dropped", edit("wooden_club", "moon_blade"), "missing-content", /content: moon_blade$/],
    ["a quest that the game dropped", edit("wolf_hunt", "bear_hunt"), "missing-content", /content: bear_hunt$/],
    ["a reference to an item that does not exist", edit('["equipped","item_2"]', '["equipped","item_9"]'), "migration-failed", /version 3 .*item_9 does not exist/],
    ["a reference to a wolf that does not exist", edit('["target","wolf_2"]', '["target","wolf_9"]'), "invalid-state", /quest target wolf_9 does not exist/],
    ["a newer version of the game", edit('"version":1,"label"', '"version":4,"label"'), "future-version", /version 4.*up to version 3/],
    ["damaged state data", edit('["turn",2]', '["turn",["lost"]]'), "corrupt", /\$\.turn: unknown snapshot node tag/],
    ["damaged metadata", edit('"timestamp":1735000000000', '"timestamp":null'), "corrupt", /metadata/],
    ["the format before 0.27", '{"__arcane":"save","__version":1,"metadata":{"slot":"slot1","timestamp":1,"version":1},"state":{"hp":1}}', "unknown-format", /Arcane 0\.26/],
    ["another program", '{"name":"notes"}', "unknown-format", /not an Arcane save/],
    ["an empty file", "", "corrupt", /Not valid JSON/],
  ];

  for (const [name, text, reason, message] of cases) {
    it(`diagnoses ${name} and keeps the original`, () => {
      const saves = storeWith(text);
      const result = saves.load("slot1");
      if (result.ok) throw new Error("the save was accepted");
      assert.equal(result.reason, reason, result.message);
      assert.match(result.message, message);

      const refused = saves.save(fresh(), { slot: "slot1" });
      assert.equal(!refused.ok && refused.reason, "slot-unreadable");
      assert.ok(!refused.ok && refused.message.includes(result.message), "the refusal does not say why");
      assert.equal(saves.readRaw("slot1"), text, "the original was lost");

      // Play goes on in another slot, or in this one after an explicit removal.
      assert.equal(saves.save(fresh(), { slot: "slot2" }).ok, true);
      saves.remove("slot1");
      assert.equal(saves.save(fresh(), { slot: "slot1" }).ok, true);
    });
  }

  it("reports a file cut short at any point as corrupt", () => {
    for (let length = 0; length < V1.length; length++) {
      const result = storeWith(V1.slice(0, length)).load("slot1");
      assert.equal(!result.ok && result.reason, "corrupt", `cut at ${length}`);
    }
  });

  it("shows the label and version of a save from a newer game", () => {
    const [{ result }] = storeWith(edit('"version":1,"label"', '"version":4,"label"')).list();
    assert.deepEqual(result.metadata, { slot: "slot1", timestamp: 1735000000000, version: 4, label: "Wolf hunt" });
  });
});

describe("recordings and save versions", () => {
  it("does not carry a recording over a rule change, even from a migrated save", () => {
    // Under the version 1 rules this turn hits for 5 + 2 and leaves the wolf at 9. The sword has since gained 1.
    const result = replay(turns(1), update, load(storeWith(V1)), {
      assertFrame: { frame: 0, check: (s) => { assert.equal(s.wolves[1].hp, 9); } },
    });
    assert.equal(result.failedFrame, 0);
    assert.equal(result.finalState.wolves[1].hp, 8);
  });
});
