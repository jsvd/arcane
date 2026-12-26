// The shared page with the game of `arcane new <name> --structured`, whose adapter nobody writes.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createHeadlessSession } from "./headless.mjs";
import { openProject } from "./project.mjs";
import { makeGame } from "./sandbox.mjs";
import { serveStudio } from "./serve.mjs";

async function open(options) {
  const box = makeGame(options);
  const files = openProject({ folder: box.game });
  const session = await createHeadlessSession(files);
  const use = async (name, args, who = "agent") => {
    const reply = await session.call(name, args, who);
    assert.ok(reply.ok, `${name}: ${reply.error}`);
    return reply;
  };
  const play = async (...actions) => { for (const [name, args] of actions) await use("execute_action", { name, args }); };
  return { box, files, session, use, play };
}
const without = (game) => rmSync(join(game, "src/studio.ts"));
const edited = (file, from, to) => {
  const text = readFileSync(file, "utf8");
  assert.equal(text.split(from).length, 2, `${from} is not there once`);
  writeFileSync(file, text.replace(from, () => to));
};
/** An agent that follows what read_notes says: a copy, an edit in it, and a commit. */
function changeAside({ files, box }, note, file, from, to) {
  const copy = files.copyFor(note);
  execSync(copy.make, { stdio: "ignore" });
  edited(join(copy.folder, file), from, to);
  box.git("-C", copy.folder, "commit", "-qam", "A change");
  return copy;
}

describe("a structured game without a line for the page", () => {
  let one;
  before(async () => { one = await open({ edit: without }); });
  after(() => one.box.remove());

  it("is worked out from what it gives to registerAgent", async () => {
    const { state, things } = one.session.observe();
    assert.deepEqual(things, { hero: ["HP 30 of 30"], inventory: ["inventory dagger"], weapon: ["weapon none"], enemy: ["goblin", "HP 6"], room: ["room 0"] });
    assert.equal(state, "HP 30 of 30 · Inventory dagger · Weapon none");
    // Every action that the rules allow is a button, and says what it does
    const { studio } = one.session.shown;
    assert.equal(studio.title, "Cellar");
    assert.deepEqual((await one.use("list_actions")).actions, [{ words: "Equip dagger", name: "equip", args: { item: "dagger" } }, { words: "Attack", name: "attack", args: {} }]);
    assert.equal(studio.say.about({ type: "attack" }), "Hit the enemy with the weapon in hand");
  });

  it("says in words what happened, and which rule did it", async () => {
    await one.play(["equip", { item: "dagger" }]);
    const { events } = one.session.observe();
    assert.equal(events[0], "Equipped: dagger, attack 2");
    assert.match(events[1], /^Damage: hero, amount \d$/);
    const { last } = await one.use("point", { thing: "weapon" });
    assert.deepEqual([last.tick, last.words, last.by[0].words], [1, ["weapon went from none to dagger"], "Equip dagger"]);
    assert.match(last.by[0].at, /^game\.ts:\d+$/);
  });

  it("lets a person point at any place of the picture, and the note keeps it", async () => {
    // What a tap does: nobody has said where things are, so it is a place
    const { studio, state } = one.session.shown;
    const place = studio.pick(state, { x: 400, y: 60 }, { x: 400, y: 60 });
    assert.match(place, /^place\(\d+,\d+\)$/);
    await one.use("point", { thing: place });
    await one.use("write_note", { words: "It is too dark here" });
    const [note] = one.files.notes();
    assert.deepEqual([note.about.thing, note.about.name, note.moment.tick], [place, "This place", 1]);
    assert.match(note.about.state[0], /^HP \d+ of 30 · Inventory dagger · Weapon dagger$/);
    assert.ok(note.moment.world.includes("dagger"));
  });
});

describe("a structured game with its names", () => {
  let one;
  before(async () => {
    one = await open();
    await one.play(["attack"], ["equip", { item: "dagger" }]);
    await one.use("point", { thing: "hero" });
    await one.use("write_note", { words: "It hits me while I change the weapon" }, "person");
  });
  after(() => one.box.remove());

  it("picks what it says that it draws, and nothing that is gone", () => {
    const { studio, state } = one.session.shown;
    for (const id of ["hero", "enemy"]) {
      const place = studio.placeOf(state, id);
      assert.equal(studio.pick(state, place, place), id);
    }
    assert.equal(studio.placeOf({ ...state, enemy: { ...state.enemy, hp: 0 } }, "enemy"), null);
    assert.deepEqual(one.session.observe().events.slice(0, 1), ["You hold the Dagger. Attack is now 2"]);
  });

  it("takes a change from a copy with the edits of the person, and starts a turn earlier where that matters", async () => {
    // The person has edits that are not committed, one in a file that git does not know. Neither is a part of the change
    writeFileSync(join(one.box.game, "src/mine.ts"), "export const mine = 1;\n");
    edited(join(one.box.game, "src/content.ts"), "attack: 1", "attack: 2");
    const { branch, folder, remove } = changeAside(one, 1, "src/game.ts", `        if (outcomeOf(state) !== "playing") return state;`, "        if (outcomeOf(state) !== \"playing\" || state.weapon) return state;");
    assert.ok(existsSync(join(folder, "src/mine.ts")));
    assert.ok(readFileSync(join(folder, "src/content.ts"), "utf8").includes("attack: 2"));
    assert.ok(folder.startsWith(join(one.box.game, ".arcane/")));
    await one.session.adopt(one.files.now());
    const { firstLook, files } = await one.use("offer_change", { note: 1, words: "No hit with a weapon in hand", branch });
    assert.deepEqual(files, ["src/game.ts"]);
    assert.match(firstLook, /^The last turn before the note goes another way now, so the person starts one turn earlier, at turn 1, and plays it again\. They part in turn 2\. As it is: You lose \d HP\. Changed: that does not happen$/);

    await one.use("try_change", { note: 1, version: "new" }, "person");
    const { trial, tick } = one.session.observe();
    assert.deepEqual([trial.from, trial.again, tick], [1, "Equip dagger", 1]);
    await one.play(["equip", { item: "dagger" }]);
    assert.deepEqual(one.session.observe().trial.difference.first.words.new, []);
    await one.use("try_change", { version: "new", again: true }, "person");
    assert.equal(one.session.observe().tick, 1);

    await one.use("keep_version", { version: "new" }, "person");
    const diff = one.box.git("diff");
    assert.deepEqual(diff.match(/^\+[^+].*/gm).map((line) => line.trim()).length, 2, "Both edits, and nothing twice");
    assert.ok(one.box.git("status", "--porcelain").includes("?? src/mine.ts"));
    execSync(remove, { stdio: "ignore" });
    assert.equal(one.box.git("branch", "--list", "note-*"), "");
  });

  it("cannot be tried where the state is against the new rules, and the agent hears what to do", async () => {
    const two = await open();
    try {
      await two.use("write_note", { words: "Easier" }, "person");
      const { branch } = changeAside(two, 1, "src/content.ts", "hp: 6", "hp: 5"); // The goblin of the note has 6
      const { code, error } = await two.session.call("offer_change", { note: 1, words: "A weaker goblin", branch }, "agent");
      assert.equal(code, "lost");
      assert.match(error, /"hp-in-range": hero 30, enemy 6\. So nobody can try this change from there\. /);
    } finally {
      two.box.remove();
    }
  });

  it("tells the agent why a change was dropped, and only the person can say it", async () => {
    await one.use("resume", {}, "person");
    await one.use("write_note", { words: "The goblin is dull" }, "person");
    const { branch } = changeAside(one, 2, "src/content.ts", "hp: 6", "hp: 5");
    await one.use("offer_change", { note: 2, words: "A weaker goblin", branch });
    await one.use("try_change", { note: 2, version: "new" }, "person");
    await one.use("wait_for_news", { seconds: 0 });
    await one.use("keep_version", { version: "old" }, "person");
    assert.equal(one.session.observe().asksWhy, true);
    await one.use("say_why", { words: "Not what I meant" }, "person");
    assert.equal(one.session.observe().asksWhy, false);
    const { news } = await one.use("wait_for_news", { seconds: 0 });
    assert.deepEqual(news.at(-1), { note: 2, what: "why your change was dropped", words: "Not what I meant" });
    const { dropped } = await one.use("read_notes", { note: 2 });
    assert.deepEqual(dropped, ["A weaker goblin Dropped because: Not what I meant"]);
    assert.equal((await one.session.call("say_why", { words: "x", note: 1 }, "person")).code, "not-found");
  });
});

describe("a game that the page cannot play", () => {
  const refused = (edit, pattern, clean = true) => {
    const box = makeGame({ edit });
    try {
      if (!clean) rmSync(join(box.folder, ".git"), { recursive: true });
      assert.throws(() => openProject({ folder: box.game }).now(), (error) => pattern.test(error.message) || assert.fail(error.message));
    } finally {
      box.remove();
    }
  };
  const visual = (from, to) => (game) => edited(join(game, "src/visual.ts"), from, to);

  it("hears why, and what to do", () => {
    refused(() => {}, /has no commit yet\. Make one:\n\n {2}cd ['"].*['"]\n {2}git init && git add -A && git commit/, false);
    refused((game) => edited(join(game, "src/game.ts"), "  turnBased: true,\n", ""), /src\/visual\.ts is a real-time game/);
    refused(visual("draw, saves,", "saves,"), /src\/visual\.ts gives no draw\(state\) to registerAgent\(\)/);
    refused((game) => edited(join(game, "src/studio.ts"), "export const goal", "export const gaol"), /src\/studio\.ts exports "gaol", and the page knows only things, goal, action, event/);
    refused((game) => rmSync(join(game, "src/visual.ts")), /has no src\/visual\.ts\. Start this in the folder of a game/);
  });
});

describe("a game in a folder of a larger repository", () => {
  it("is tried and changed there", async () => {
    const one = await open({ inside: "games/cellar" });
    try {
      await one.use("write_note", { words: "Easier" }, "person");
      const { branch } = changeAside(one, 1, "src/content.ts", "attack: 1", "attack: 2");
      await one.use("offer_change", { note: 1, words: "A better dagger", branch });
      await one.use("try_change", { note: 1, version: "new" }, "person");
      await one.use("keep_version", { version: "new" }, "person");
      assert.equal(one.box.git("diff", "--name-only"), "games/cellar/src/content.ts\n");
    } finally {
      one.box.remove();
    }
  });
});

describe("the server for a game", () => {
  let box;
  let server;
  before(async () => {
    box = makeGame({ edit: (game) => { for (const name of ["level.json", ".secret.json"]) writeFileSync(join(game, "src", name), "{}"); } });
    server = await serveStudio({ port: 0, project: box.game });
  });
  after(async () => { await server.close(); box.remove(); });

  it("gives the page what the game loads, and nothing else", async () => {
    const status = async (path) => (await fetch(server.url + path)).status;
    assert.equal(await status("files/level.json"), 200);
    for (const path of ["files/.secret.json", "files/game.ts", "files/..%2fHANDOFF.md", "files/..%2f.arcane%2fstudio%2fmcp.json", "files/%2e%2e/HANDOFF.md", "files/%zz"]) assert.equal(await status(path), 404, path);
  });

  it("has one command with which an agent joins, and tells it what to do", async () => {
    const { command, url } = server.join;
    assert.match(command, /^cd ['"].*['"] && claude "[^"]+" --mcp-config \.arcane\/studio\/mcp\.json$/);
    assert.deepEqual(JSON.parse(readFileSync(join(box.game, ".arcane/studio/mcp.json"), "utf8")), { mcpServers: { studio: { type: "http", url } } });
    const answer = await fetch(url, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "an agent" } } }) });
    const { instructions } = (await answer.json()).result;
    for (const word of ["read_notes", "simulate_action", "offer_change", "wait_for_news", "src/studio.ts"]) assert.ok(instructions.includes(word), word);
    assert.equal((await (await fetch(`${server.url}project`)).json()).agent.name, "an agent");
  });
});
