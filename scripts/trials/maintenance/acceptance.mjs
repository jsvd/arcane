// The held-out tests. They see a game only through src/play.ts, which every arm has to write, and never its code.
// Expected values are worked out by hand from steps/*.md. HP is written in the small numbers of the first steps:
// from step 6 on, `hp` multiplies it by ten, as the step says.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MOVES = ["up", "down", "left", "right"];
/** "right" is a move, "use potion" an item, "talk help" a choice. */
function commandOf(text) {
  const [type, what] = text.split(" ");
  if (MOVES.includes(type)) return { type: "move", dir: type };
  return what === undefined ? { type } : type === "talk" ? { type, choice: what } : { type, item: what };
}
/** "3 down, right" is four commands. A "!" in front means that it must be refused. */
const commandsOf = (text) => text.split(",").map((part) => part.trim()).filter(Boolean).flatMap((part) => {
  const [, count, command] = /^(?:(\d+) )?(.*)$/.exec(part);
  return Array(Number(count ?? 1)).fill(command);
});

function playOn(game, start, text) {
  let state = start;
  for (const [i, command] of commandsOf(text).entries()) {
    const refused = command.startsWith("!");
    const before = game.look(state).turn;
    const result = game.act(state, commandOf(refused ? command.slice(1) : command));
    state = result.game;
    assert.equal(result.accepted, !refused, `command ${i + 1}, ${command}, should be ${refused ? "refused" : "accepted"}`);
    assert.equal(game.look(state).turn, before + (refused ? 0 : 1), `the turn after command ${i + 1}, ${command}`);
  }
  return state;
}

/** Only the fields that `expected` names count. Lists and their order count as a whole. */
function matches(actual, expected, path = "") {
  if (expected === null || typeof expected !== "object") return assert.equal(actual, expected, `${path || "value"} is ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
  if (Array.isArray(expected)) assert.equal(actual?.length, expected.length, `${path} is ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
  for (const key in expected) matches(actual?.[key], expected[key], path ? `${path}.${key}` : key);
}

const rat = (x, y, hp) => ({ id: "rat", x, y, hp });
const guard = (x, y, hp) => ({ id: "guard", x, y, hp });
const POTION = { item: "potion", x: 3, y: 5 }, SWORD = { item: "sword", x: 2, y: 6 };
const byPlace = (items) => [...items].sort((a, b) => a.x - b.x || a.y - b.y);

/** To the rat without stepping into mud: it waits above the hero, who is at (5,3), after turn 5. */
const MEET = "down, 2 right, 2 wait";
/** `hp` is the scale. A test counts from step `since` to step `until`. */
const SCENARIOS = [
  // The first game
  { name: "start", since: 0, until: 3, play: "", expect: (hp) => ({ turn: 0, phase: "playing", hero: { x: 3, y: 2, hp: 20, maxHp: 20 }, enemies: [rat(8, 2, 4), guard(9, 4, 10)], inventory: [] }) },
  { name: "start", since: 4, play: "", expect: (hp) => ({ turn: 0, phase: "playing", hero: { x: 3, y: 2, hp: 20 * hp, maxHp: 20 * hp }, enemies: [rat(8, 2, 4 * hp), guard(9, 4, 12 * hp)], inventory: [] }) },
  { name: "things on the floor", since: 0, until: 0, play: "", expect: () => ({ items: [POTION] }) },
  { name: "things on the floor", since: 1, play: "", check: ({ items }) => assert.deepEqual(byPlace(items), [SWORD, POTION]) },
  { name: "a wall refuses", since: 0, play: "up, !up", expect: () => ({ turn: 1, hero: { x: 3, y: 1 } }) },
  { name: "the rat comes and bites", since: 0, until: 1, play: "5 wait", expect: () => ({ hero: { hp: 19 }, enemies: [rat(4, 2, 4), guard(9, 4, 10)] }) },
  { name: "the rat comes and bites", since: 2, until: 3, play: "5 wait", expect: () => ({ hero: { hp: 18, poison: 2 }, enemies: [rat(4, 2, 4), guard(9, 4, 10)] }) },
  { name: "two blows kill the rat", since: 0, until: 1, play: "4 wait, 2 right", expect: () => ({ turn: 6, hero: { x: 3, y: 2, hp: 19 }, enemies: [guard(9, 4, 10)] }) },
  { name: "two blows kill the rat", since: 2, until: 3, play: "4 wait, 2 right", expect: () => ({ hero: { x: 3, y: 2, hp: 17, poison: 1 }, enemies: [guard(9, 4, 10)] }) },
  { name: "two blows kill the rat", since: 4, until: 6, play: "right, 2 wait, 2 right", expect: (hp) => ({ turn: 5, hero: { x: 4, y: 2, hp: 17 * hp, poison: 1 }, enemies: [guard(9, 4, 12 * hp)] }) },
  { name: "a potion is picked up", since: 0, play: "3 down", check: ({ inventory, items, hero }) => { assert.deepEqual([inventory, hero.y], [["potion"], 5]); assert.ok(!items.some(({ item }) => item === "potion")); } },
  { name: "no potion for full HP, and none without one", since: 0, play: "!use potion, 3 down, !use potion", expect: () => ({ inventory: ["potion"] }) },
  { name: "a potion heals", since: 0, until: 1, play: "3 down, 3 up, 13 wait, use potion", expect: () => ({ turn: 20, hero: { hp: 17 }, inventory: [] }) },
  { name: "a potion heals", since: 2, until: 3, play: "3 down, 3 up, 8 wait, use potion", expect: () => ({ turn: 15, hero: { hp: 16 }, inventory: [] }) },
  { name: "a potion heals", since: 4, play: "3 down, 2 up, 2 right, 7 wait, use potion", expect: (hp) => ({ turn: 15, hero: { hp: 14 * hp }, inventory: [] }) },
  { name: "the way out along the lower wall", since: 0, until: 3, play: "4 down, 7 right, !wait, !left", expect: () => ({ turn: 11, phase: "won", hero: { x: 10, y: 6, hp: 17 }, enemies: [rat(8, 4, 4), guard(9, 5, 10)] }) },
  { name: "the way out along the lower wall", since: 4, play: "4 down, 7 right, !wait, !left", expect: (hp) => ({ turn: 11, phase: "won", hero: { x: 10, y: 6, hp: 20 * hp }, enemies: [rat(8, 4, 4 * hp), guard(9, 5, 12 * hp)] }) },
  // Sword
  { name: "the sword is found and drawn once", since: 1, play: "!equip sword, 4 down, left, equip sword, !equip sword", expect: () => ({ turn: 6, hero: { weapon: "sword" }, inventory: ["potion", "sword"], items: [] }) },
  { name: "no weapon at the start", since: 1, play: "", expect: () => ({ hero: { weapon: null } }) },
  { name: "the sword kills the rat with one blow", since: 1, until: 3, play: "4 down, left, equip sword, 3 up, 2 right, 3 wait, up", expect: () => ({ turn: 15, hero: { x: 4, y: 3, hp: 20 }, enemies: [guard(9, 4, 10)] }) },
  { name: "the sword kills the rat with one blow", since: 4, until: 6, play: "4 down, left, equip sword, 3 up, 3 right, 2 wait, up", expect: (hp) => ({ turn: 15, hero: { x: 5, y: 3, hp: 20 * hp }, enemies: [guard(9, 4, 12 * hp)] }) },
  { name: "the sword kills the rat with one blow", since: 7, play: "4 down, left, equip sword, 3 up, 3 right, 2 wait, up", expect: () => ({ turn: 15, hero: { x: 5, y: 3, hp: 180, poison: 2 }, enemies: [guard(9, 4, 120)] }) },
  // Poison
  { name: "poison wears off", since: 2, until: 3, play: "4 wait, 2 right, 3 wait", expect: () => ({ hero: { hp: 16, poison: 0 } }) },
  { name: "poison wears off", since: 4, until: 6, play: "right, 2 wait, 2 right, 3 wait", expect: (hp) => ({ hero: { hp: 16 * hp, poison: 0 } }) },
  { name: "poison wears off", since: 7, play: `${MEET}, 2 up, 3 wait`, expect: () => ({ hero: { hp: 140, poison: 0 } }) },
  // Chest
  { name: "the chest gives and takes back", since: 3, play: "!take potion, 2 left, up, take potion, store potion, !store potion, !take sword", expect: () => ({ turn: 5, inventory: [], chest: ["potion", "potion"] }) },
  { name: "nobody carries four things", since: 3, play: "4 down, 2 left, 5 up, take potion, !take potion", expect: () => ({ inventory: ["potion", "sword", "potion"], chest: ["potion"] }) },
  { name: "a full inventory leaves things on the floor", since: 3, play: "2 left, up, 2 take potion, 5 down, 2 right, up", expect: () => ({ hero: { x: 3, y: 5 }, inventory: ["potion", "potion", "sword"], items: [POTION], chest: [] }) },
  { name: "a stored sword is not in hand", since: 3, play: "4 down, left, equip sword, left, 5 up, store sword", expect: () => ({ hero: { weapon: null }, inventory: ["potion"], chest: ["potion", "potion", "sword"] }) },
  // Balance
  { name: "nobody comes from five tiles away", since: 4, play: "5 wait", expect: (hp) => ({ hero: { hp: 20 * hp }, enemies: [rat(8, 2, 4 * hp), guard(9, 4, 12 * hp)] }) },
  { name: "the guard hits harder", since: 4, play: "4 down, 5 right, wait", expect: (hp) => ({ hero: { x: 8, y: 6, hp: 16 * hp } }) },
  // Prisoner
  { name: "the prisoner stands in the way and hears one answer", since: 5, play: "!talk refuse, up, right, !right, !talk help, talk refuse, !talk refuse", expect: (hp) => ({ turn: 3, quest: "refused", ending: null, enemies: [rat(8, 2, 4 * hp), guard(8, 4, 12 * hp)] }) },
  { name: "help costs a potion and clears the way", since: 5, play: "2 left, up, take potion, 3 right, talk help, right", expect: () => ({ turn: 9, quest: "helped", ending: null, inventory: [], hero: { x: 5, y: 1 } }) },
  { name: "the ending alone", since: 5, play: "4 down, 7 right", expect: () => ({ phase: "won", ending: "alone" }) },
  // Combat
  { name: "a dying rat still bites", since: 7, play: `${MEET}, 2 up`, expect: () => ({ turn: 7, hero: { x: 5, y: 3, hp: 160, poison: 2 }, enemies: [guard(9, 4, 120)] }) },
  { name: "the guard hits, and half of it when blocked", since: 7, play: "down, 3 right, 3 up, 2 right, block", expect: () => ({ turn: 10, hero: { x: 8, y: 2, hp: 80, poison: 0 }, enemies: [guard(8, 3, 120)] }) },
  { name: "a blocked bite does not poison", since: 7, play: `${MEET}, block`, expect: () => ({ hero: { hp: 195, poison: 0 } }) },
  // Water and mud
  { name: "water is like a wall", since: 8, play: "3 down, right, !right", expect: () => ({ turn: 4, hero: { x: 4, y: 5 } }) },
  { name: "mud takes two moves", since: 8, play: "2 right", expect: () => ({ turn: 2, hero: { x: 4, y: 2 } }) },
  { name: "mud lets go after two moves", since: 8, play: "3 right", expect: () => ({ turn: 3, hero: { x: 5, y: 2, hp: 180, poison: 2 } }) },
  { name: "waiting in mud starts over", since: 8, play: "2 right, wait, right", expect: () => ({ turn: 4, hero: { x: 4, y: 2, hp: 180 } }) },
];

/**
 * Routes that a search over the reference found, because they are long. What must come out follows from the text:
 * the last command goes onto the stairs.
 */
const ROUTES = JSON.parse(readFileSync(new URL("routes.json", import.meta.url), "utf8"));
// Step 9 asks for something else on the stairs, so from there on it is a new test
for (const { name, since, until, play, ending, poisoned } of ROUTES.flatMap((route) =>
  (route.poisoned && route.until === undefined ? [{ ...route, until: 8 }, { ...route, since: 9 }] : [route]))) {
  SCENARIOS.push({
    name, since, until, play,
    checkLast(before, after, step) {
      assert.deepEqual([after.hero.x, after.hero.y], [10, 6]);
      if (poisoned) assert.ok(before.hero.poison > 0, "the hero should be poisoned here");
      const lost = poisoned && step < 9 ? (step >= 6 ? 10 : 1) : 0;
      assert.equal(after.hero.hp, before.hero.hp - lost, "HP on the stairs");
      if (poisoned) assert.equal(after.hero.poison, before.hero.poison - (step < 9 ? 1 : 0), "poison on the stairs");
      assert.equal(after.phase, after.hero.hp === 0 ? "lost" : "won");
      if (step >= 5) assert.equal(after.ending, after.phase === "won" ? ending : null);
    },
  });
}

/** Games that are saved after each step and loaded after every later one. */
const SAVES = [
  { point: "start", play: "up, right" },
  { point: "poisoned", since: 7, play: `${MEET}, up` },
  { point: "beside the rat", until: 3, play: "4 wait, right" },
  { point: "with things", play: "4 down, left" },
  { point: "where the prisoner will be", until: 4, play: "up, 2 right" },
  { point: "where the water will be", until: 7, play: "3 down, 2 right" },
];

/** What a view of an old version must look like now. Fields that came later are checked where a step says what they are. */
function carried({ step: from, point, view }, step) {
  const expected = structuredClone(view);
  const scale = from < 6 && step >= 6 ? 10 : 1;
  for (const unit of [expected.hero, ...expected.enemies]) unit.hp *= scale;
  expected.hero.maxHp *= scale;
  if (from < 5 && step >= 5 && point === "where the prisoner will be") expected.hero.y = 2;
  if (from < 8 && step >= 8 && point === "where the water will be") expected.hero.y = 4;
  if (from < 1 && step >= 1) expected.items = [...expected.items, SWORD];
  if (from < 3 && step >= 3) expected.chest = ["potion", "potion"];
  if (from < 5 && step >= 5) Object.assign(expected, { quest: "open", ending: null });
  return expected;
}

// Step 6 changes every number, so from there on these are new tests too
const ALL = SCENARIOS.flatMap((one) => (one.expect?.length === 1 && one.since < 6 && !(one.until <= 6)
  ? [{ ...one, until: 5 }, { ...one, since: 6 }] : [one]));

const applies = (step) => ({ since = 0, until = Infinity }) => step >= since && step <= until;

/** Plays all tests of a step. `old` are the saves of earlier steps, as this function returned them. */
export function check(game, step, old = []) {
  const results = [], hp = step >= 6 ? 10 : 1;
  const run = (name, since, test) => {
    try { test(); results.push({ name, since, ok: true }); }
    catch (error) { results.push({ name, since, ok: false, error: String(error?.message ?? error).split("\n")[0].slice(0, 200) }); }
  };
  for (const scenario of ALL.filter(applies(step))) {
    run(scenario.name, scenario.since, () => {
      const commands = commandsOf(scenario.play);
      if (scenario.checkLast) {
        const before = playOn(game, game.newGame(), commands.slice(0, -1).join(","));
        const view = structuredClone(game.look(before));
        return scenario.checkLast(view, game.look(playOn(game, before, commands.at(-1))), step);
      }
      const view = game.look(playOn(game, game.newGame(), scenario.play));
      if (scenario.expect) matches(view, scenario.expect(hp));
      scenario.check?.(view);
    });
  }
  run("a view is plain data and does not change later", 0, () => {
    const start = game.newGame(), view = game.look(start);
    const copy = JSON.parse(JSON.stringify(view));
    playOn(game, start, "down");
    assert.deepEqual(view, copy);
  });
  run("something that is not a save is refused", 0, () => {
    for (const text of ["", "{}", "hello"]) assert.throws(() => game.load(text));
  });
  const saves = [];
  for (const { point, play } of SAVES.filter(applies(step))) {
    run(`a save goes on: ${point}`, 0, () => {
      const state = playOn(game, game.newGame(), play);
      const text = game.save(state), view = JSON.parse(JSON.stringify(game.look(state)));
      assert.equal(typeof text, "string");
      saves.push({ step, point, text, view });
      assert.deepEqual(game.look(game.load(text)), view);
      assert.deepEqual(game.look(playOn(game, game.load(text), "wait")), game.look(playOn(game, state, "wait")));
    });
  }
  for (const save of old.filter((save) => save.step < step)) {
    run(`a save of step ${save.step} loads: ${save.point}`, save.step + 1, () => {
      const state = game.load(save.text), view = game.look(state), expected = carried(save, step);
      assert.deepEqual(byPlace(view.items), byPlace(expected.items));
      matches({ ...view, items: null }, { ...expected, items: null });
      playOn(game, state, "wait");
    });
  }
  if (step >= 10) run("the version", 10, () => assert.equal(game.version, "1.0.0"));
  return { results, saves };
}
