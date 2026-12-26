import assert from "node:assert/strict";
import { appendFileSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { routes } from "../../demos/two-storey-encounter/routes.ts";
import { preparedAnswers } from "./build.mjs";
import { studioGame } from "./gatehouse.ts";
import { createHeadlessSession, projectForNode } from "./headless.mjs";
import { createSession } from "./session.ts";
import { findMoment } from "./notes.ts";
import { GAME, openProject } from "./project.mjs";
import { makeSandbox } from "./sandbox.mjs";
import { serveStudio } from "./serve.mjs";

const RULES = `${GAME}/encounter.ts`;
const answers = Object.fromEntries(preparedAnswers().map((answer) => [answer.thing, answer]));

/** A copy of the project with a session, and the diff of an edit of its rules, which is undone again. */
async function open() {
  const box = makeSandbox();
  const files = openProject({ folder: box.folder });
  const session = await createHeadlessSession(files);
  const use = async (name, args) => {
    const reply = await session.call(name, args, "agent");
    assert.ok(reply.ok, `${name}: ${reply.error}`);
    return reply;
  };
  const play = async (...actions) => { for (const { type, ...args } of actions) await use("execute_action", { name: type, args }); };
  const edit = (from, to) => {
    const path = join(box.folder, RULES);
    const text = readFileSync(path, "utf8");
    assert.equal(text.split(from).length, 2, `${from} is not there once`);
    writeFileSync(path, text.replace(from, () => to));
  };
  const diffOf = (from, to) => {
    edit(from, to);
    const diff = box.git("diff");
    box.git("checkout", "-q", "--", GAME);
    return diff;
  };
  return { box, files, session, use, play, edit, diffOf };
}

describe("the gatehouse as the studio sees it", () => {
  it("picks each thing where it says that the thing is, in every turn of every route", () => {
    for (const actions of Object.values(routes)) {
      let world = createWorld(studioGame.game, { seed: 1 });
      for (const action of actions) {
        world = step(studioGame.game, world, [action]).world;
        for (const id of ["hero", "guard", "bat", "key"]) {
          const { state } = world;
          // Dead things are not picked, and the gate opens over a hero who leaves
          if ((id !== "key" && state[id].hp === 0) || state.phase !== "playing") continue;
          const found = studioGame.pick(state, studioGame.placeOf(state, id));
          // Someone in front may hide the middle of a thing
          assert.ok(found === id || ["hero", "guard", "bat", "key"].includes(found), `turn ${world.tick}: ${id} is picked as ${found}`);
        }
      }
    }
  });

  it("lets the key be pointed at over the head of the guard", () => {
    const { state } = createWorld(studioGame.game, { seed: 1 });
    assert.equal(studioGame.pick(state, studioGame.placeOf(state, "key")), "key");
    assert.equal(studioGame.pick(state, studioGame.placeOf(state, "guard")), "guard");
  });
});

describe("a session", () => {
  let one;
  before(async () => { one = await open(); });
  after(() => one.box.remove());

  it("says what a thing is, and which rule changed it last", async () => {
    await one.play(...routes.fight.slice(0, 9));
    const { name, state, last } = await one.use("point", { thing: "hero" });
    assert.deepEqual([name, state], ["The hero", ["4 of 6 HP", "at the head of the stairs", "sword in hand"]]);
    assert.equal(last.tick, 9);
    assert.deepEqual(last.words, ["lost 2 HP"]);
    assert.deepEqual(last.by.map(({ rule, words }) => [rule, words]), [["system:guard", 'Rule "guard"']]);
    // The first line of the rule that uses the state, in the file as it is
    const [, line] = /^encounter\.ts:(\d+)$/.exec(last.by[0].at);
    assert.match(readFileSync(join(one.box.folder, RULES), "utf8").split("\n")[line - 1], /const \{ guard, hero \} = state;/);
  });

  it("starts a new line after going back, and keeps the old one", async () => {
    await one.use("go_to", { tick: 7 });
    assert.equal((await one.session.call("execute_action", { name: "wait" })).code, "stopped");
    await one.use("resume");
    await one.play({ type: "wait" });
    const { lines, line, tick } = one.session.observe();
    assert.deepEqual(lines.map(({ line, from, to, parent }) => [line, from, to, parent]), [[1, 0, 9, null], [2, 7, 8, { line: 1, tick: 7 }]]);
    assert.deepEqual([line, tick], [2, 8]);
    // What changed before the fork is still known
    assert.equal((await one.use("point", { thing: "bat" })).last.tick, 8);
    assert.equal((await one.use("point", { thing: "hero" })).last.tick, 7);
  });

  it("refuses what the rules refuse, with their reason, and changes nothing", async () => {
    await one.use("resume");
    const seen = JSON.stringify(one.session.observe().lines);
    const reply = await one.session.call("execute_action", { name: "leave" }, "agent");
    assert.deepEqual([reply.ok, reply.code, reply.error], [false, "unavailable", "The gate is somewhere else"]);
    assert.equal((await one.session.call("execute_action", { name: "wait", tick: 3 })).code, "stale");
    assert.equal((await one.session.call("go_to", { tick: 99 })).code, "outside");
    assert.equal((await one.session.call("go_to", { turn: 1 })).error, 'go_to does not take "turn". It takes tick, line');
    assert.equal(JSON.stringify(one.session.observe().lines), seen);
  });

  it("goes on after it was saved and loaded", async () => {
    const again = await createSession(projectForNode(one.files), { saved: one.session.save() });
    assert.equal(again.save(), one.session.save());
  });
});

describe("an offered change", () => {
  let one;
  before(async () => {
    one = await open();
    await one.play(...routes.fight.slice(0, 8));
    await one.use("point", { thing: "guard" });
    await one.use("write_note", { words: "It hits too hard" });
  });
  after(() => one.box.remove());
  const offer = (change) => one.session.call("offer_change", { note: 1, words: "Try this", ...change }, "agent");
  /** The files, without the note. */
  const status = () => one.box.git("status", "--porcelain", "--", ":(exclude)demos/two-storey-encounter/notes");

  it("is refused when it cannot be tried, and says why", async () => {
    assert.match((await offer({ diff: one.diffOf("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = ;") })).error, /^The changed rules do not load\./);
    assert.match((await offer({ diff: "--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-a\n+b\n" })).error, /does not fit the code/);
    assert.equal((await offer({ branch: "nowhere" })).error, 'There is no branch "nowhere"');
    assert.equal((await offer({ branch: "--output=/tmp/x" })).error, 'There is no branch "--output=/tmp/x"');
    appendFileSync(join(one.box.folder, "runtime/index.ts"), "// More\n");
    const outside = one.box.git("diff");
    one.box.git("checkout", "-q", "--", "runtime");
    assert.match((await offer({ diff: outside })).error, /only be tried in demos\/two-storey-encounter, and this one is also in runtime\/index\.ts/);
    assert.equal(status(), "");
  });

  it("can be a branch, and is not in the files until it is kept", async () => {
    const diff = one.diffOf("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 1;");
    one.box.git("switch", "-qc", "softer");
    one.edit("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 1;");
    one.box.git("commit", "-qam", "A softer guard");
    one.box.git("switch", "-q", "main");
    assert.ok((await offer({ branch: "softer" })).ok);
    assert.equal(status(), "");

    await one.use("try_change", { note: 1, version: "new" });
    await one.play({ type: "attack", target: "guard" });
    // What one hit costs, by hand: 6 HP less 2 with the rules as they are, and less 1 with the change
    const { difference } = one.session.observe().trial;
    assert.deepEqual(difference, {
      moves: 1, first: { tick: 9, words: { old: ["The hero loses 2 HP"], new: ["The hero loses 1 HP"] } },
      end: { old: "Hero 4/6 · Guard 4/6 · Bat 1/1", new: "Hero 5/6 · Guard 4/6 · Bat 1/1" }, refused: { old: 0, new: 0 },
    });

    // Something else that the person has staged and edited stays as it is
    writeFileSync(join(one.box.folder, "mine.txt"), "staged\n");
    one.box.git("add", "mine.txt");
    const { where } = await one.use("keep_version", { version: "new" });
    assert.equal(where, `In your files, not committed: ${RULES}`);
    assert.equal(one.box.git("diff"), diff);
    assert.equal(one.box.git("diff", "--cached", "--name-only"), "mine.txt\n");
    assert.equal(one.box.git("branch", "--show-current"), "main\n");

    // Whoever goes back to before the change and plays on gets the rules of now, on a line of its own
    const { lines } = one.session.observe();
    await one.use("go_to", { line: 1, tick: 8 });
    await one.use("resume");
    assert.deepEqual((await one.use("execute_action", { name: "attack", args: { target: "guard" } })).events, ["The guard loses 2 HP", "The hero loses 1 HP"]);
    assert.equal(one.session.observe().lines.length, lines.length + 1);
  });

  it("can be tried on the side, before and after it is offered, and the page stays as it is", async () => {
    const seen = JSON.stringify(one.session.observe());
    const actions = [{ name: "attack", args: { target: "guard" } }, { name: "leave" }];
    const base = await one.use("simulate_action", { note: 1, version: "old", actions });
    // The softer guard of the test before is in the files now: 6 HP less 1, and 6 less 2
    assert.deepEqual(base.turns, [
      { tick: 9, did: "Hit the guard", events: ["The guard loses 2 HP", "The hero loses 1 HP"] }, { refused: "The gate is somewhere else" },
    ]);
    const { state, from, noPicture } = await one.use("simulate_action", { note: 1, diff: answers.bat.diff, actions, picture: true });
    assert.deepEqual([state, from, noPicture], ["Hero 5/6 · Guard 4/6 · Bat 1/1", 8, "There is no picture without a page"]);
    assert.equal(JSON.stringify(one.session.observe()), seen);
  });

  it("is compared from the moment of the note before the person sees it, and says what was tried", async () => {
    const two = await open();
    try {
      const look = async (thing, diff) => (await two.use("offer_change", { note: thing, words: "Look", diff })).firstLook;
      // The guard has followed the hero to the ground floor, and nobody has moved since
      await two.play(...routes.trick.slice(0, 16));
      await two.use("point", { thing: "guard" });
      await two.use("write_note", { words: "I cannot shake it off" });
      // A fall of the guard needs the hero upstairs, which is further than the search goes
      assert.match(await look(1, answers.crack.diff), /^WARNING: no difference was found from the moment of the note, in 400 states of up to \d+ turns\. Only these were tried\./);
      // The shield takes 1 off a hit of 2, and a hit of 1 is nothing then
      assert.match(await look(1, two.diffOf("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 1;")),
        /^Looked for other moves\. After .*: They part in turn \d+\. As it is: The hero loses 1 HP\. Changed: that does not happen$/);
      // Now with moves of the person, who stands still
      // A change of the drawing is not measured by the rules
      const drawn = (file) => { // One more line at the end of it
        appendFileSync(join(two.box.folder, GAME, file), "// More\n");
        const diff = two.box.git("diff");
        two.box.git("checkout", "-q", "--", GAME);
        return diff;
      };
      assert.equal(await look(1, drawn("art.ts")), "The rules are the same, so nothing was played. Look at the picture with simulate_action.");
      assert.equal(await look(1, drawn("encounter-visual.ts")),
        "The rules are the same, so nothing was played. Look at the picture with simulate_action. encounter-visual.ts is not used by this page, so nobody can see what changed there.");
      await two.use("resume");
      await two.play({ type: "wait" }, { type: "wait" }, { type: "wait" });
      assert.match(await look(1, two.diffOf("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 1;")),
        /^Played the 3 moves that the person made after the note in both versions\. They part in turn \d+\. As it is: The hero loses 1 HP\. Changed: that does not happen$/);
      assert.match(await look(1, answers.crack.diff), /^From the moment of the note, old and new play the same for the 3 moves that the person made after the note\. WARNING/);
    } finally {
      two.box.remove();
    }
  });

  it("is news for the agent when the person decides, and the note remembers what was dropped", async () => {
    const two = await open();
    try {
      const person = (name, args) => two.session.call(name, args, "person");
      const waiting = two.session.call("wait_for_news", {}, "agent");
      await person("write_note", { words: "Too hard" });
      assert.deepEqual((await waiting).news, [{ note: 1, what: "a new note on this moment", words: "Too hard" }]);
      await two.use("offer_change", { note: 1, words: "Aim first", diff: answers.guard.diff });
      await person("try_change", { version: "new" });
      const again = await two.session.call("offer_change", { note: 1, words: "Or this", diff: answers.bat.diff }, "agent");
      assert.deepEqual([again.code, two.session.observe().trial.note], ["busy", 1], "The person goes on trying");
      await person("keep_version", { version: "old" });
      assert.deepEqual((await two.use("wait_for_news")).news, [{ note: 1, what: "your change was dropped. The person is asked why, and wait_for_news tells you if they say it", words: "Aim first" }]);
      assert.deepEqual((await two.use("wait_for_news", { seconds: 0 })).news, []);
      await person("write_note", { words: "And this" });
      await person("write_note", { words: "And that" });
      await two.use("read_notes", { note: 2 });
      assert.deepEqual((await two.use("wait_for_news", { seconds: 0 })).news.map(({ note }) => note), [3], "What was read is no news");
      const [{ status: dropped }] = (await two.use("read_notes")).notes;
      assert.equal(dropped, "dropped");
      await two.use("offer_change", { note: 1, words: "Softer", diff: answers.bat.diff });
      const [{ status: anew, dropped: earlier, answer }] = (await two.use("read_notes")).notes;
      assert.deepEqual([anew, earlier, answer], ["answered", ["Aim first"], { words: "Softer", files: [RULES] }]);
      assert.equal((await two.use("read_notes", { note: 1 })).diff, two.files.notes()[0].answer.diff);
    } finally {
      two.box.remove();
    }
  });

  it("is made again on top of what was kept since", async () => {
    await one.use("write_note", { words: "And the bat?" });
    await one.use("offer_change", { note: 2, words: "The bat", diff: answers.bat.diff });
    await one.use("write_note", { words: "And the fall?" });
    await one.use("offer_change", { note: 3, words: "The fall", diff: answers.crack.diff });
    for (const note of [2, 3]) {
      await one.use("try_change", { note, version: "new" });
      const { where } = await one.use("keep_version", { version: "new" });
      assert.equal(where, `In your files, not committed: ${RULES}`, "The files are what was tried");
    }
    const text = readFileSync(join(one.box.folder, RULES), "utf8");
    for (const line of ["const GUARD_DAMAGE = 1;", "const BAT_NOTICES = 3;", "const FALL_DAMAGE = 3;"]) assert.ok(text.includes(line), line);
  });

  it("hides which version is which when that is wanted, also from the other tools", async () => {
    const two = await open();
    try {
      await two.play(...routes.fight.slice(0, 8));
      await two.use("write_note", { words: "Too hard" });
      await two.use("offer_change", { note: 1, words: "Aim first", diff: answers.guard.diff });
      await two.use("try_change", { note: 1, version: "A", blind: true });
      await two.play({ type: "attack", target: "guard" }, { type: "attack", target: "guard" });
      const { trial, lines } = two.session.observe();
      assert.deepEqual(Object.keys(trial.difference.end), ["A", "B"]);
      assert.deepEqual(lines.filter(({ name }) => name).map(({ name, rules }) => [name, rules]).sort(), [["A", "hidden"], ["B", "hidden"]]);
      const { did, kept } = await two.use("keep_version", { version: "A" });
      assert.equal(did, kept === "new" ? "Take version A. It was the change" : "Take version A. It was the game as it is");
      assert.equal(two.session.note(1).answer.decided.blind, true);
    } finally {
      two.box.remove();
    }
  });
});

describe("the page of a person", () => {
  it("is not moved by an agent, which can only ask, and not decided by it", async () => {
    const box = makeSandbox();
    try {
      const session = await createSession(projectForNode(openProject({ folder: box.folder })), { hasPerson: true });
      const agent = (name, args) => session.call(name, args, "agent");
      await session.call("execute_action", { name: "wait" });
      await session.call("write_note", { words: "Hm" });
      await agent("offer_change", { note: 1, words: "Aim first", diff: answers.guard.diff });
      const seen = () => { const { log, asked, ...rest } = session.observe(); return JSON.stringify(rest); };
      const before = seen();
      for (const [name, args, words] of [
        ["pause", {}, "something, with the game stopped"], ["resume", {}, "how the game goes on"], ["go_to", { tick: 0 }, "turn 0"], ["point", { thing: "bat" }, "the bat"],
        ["open_note", { note: 1 }, "note 1"], ["execute_action", { name: "equip", args: { item: "shield" } }, "a move: take the shield"], ["try_change", { note: 1 }, "its change for note 1"],
      ]) {
        assert.equal((await agent(name, args)).asked, true, name);
        assert.equal(session.observe().asked, words);
        assert.equal(seen(), before, name);
      }
      // A question that cannot be answered is refused at once
      assert.equal((await agent("go_to", { tick: 9 })).code, "outside");
      assert.equal((await agent("point", { thing: "dragon" })).code, "not-found");
      assert.equal((await agent("answer_agent", { look: true })).code, "not-yours");

      assert.ok((await session.call("answer_agent", { look: true })).ok);
      assert.deepEqual([session.observe().trial.note, session.observe().asked], [1, null]);
      assert.equal((await agent("keep_version", { version: "new" })).code, "not-yours");
      assert.deepEqual(session.observe().log.slice(-2).map(({ who, words }) => [who, words]), [["person", "Look at its change for note 1"], ["agent", "Try the changed version from turn 1"]]);
      assert.equal(box.git("diff"), "");
    } finally {
      box.remove();
    }
  });
});

describe("a version", () => {
  it("has every edit, also one that git takes for no edit", () => {
    const box = makeSandbox();
    try {
      const files = openProject({ folder: box.folder });
      const path = join(box.folder, RULES);
      const { atime, mtime } = statSync(path);
      const before = files.now();
      writeFileSync(path, readFileSync(path, "utf8").replace("const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 3;"));
      utimesSync(path, atime, mtime); // The same size and time, as after two edits within a second
      const after = files.now();
      assert.notEqual(after.id, before.id);
      assert.ok(readFileSync(join(files.versions, after.id, RULES), "utf8").includes("const GUARD_DAMAGE = 3;"));
    } finally {
      box.remove();
    }
  });
});

describe("the anchor of a note", () => {
  let one;
  let note;
  /** Find the moment again with changed rules. */
  const found = async (...edits) => {
    for (const [from, to] of edits) one.edit(from, to);
    const { id } = one.files.now();
    one.box.git("checkout", "-q", "--", GAME);
    const { studioGame: changed } = await import(pathToFileURL(one.files.adapterOf(id)).href);
    return findMoment(note, changed);
  };
  before(async () => {
    one = await open();
    await one.play(...routes.fight.slice(0, 10));
    await one.use("point", { thing: "guard" });
    await one.use("write_note", { words: "Here" });
    [note] = one.files.notes();
  });
  after(() => one.box.remove());

  it("is data in a file of the project", () => {
    const { words, about, moment, picture } = note;
    assert.deepEqual([words, about.thing, about.state[0], moment.tick, moment.revision, picture], ["Here", "guard", "2 of 6 HP", 10, 4, null]);
    assert.equal(JSON.parse(moment.recording).format, "arcane.snapshot");
  });

  it("holds while the same moves lead there, also with another revision and other lines", async () => {
    const { kind, recorder } = await found(["  revision: 4,", "\n\n  revision: 5,"], ["const DAZED = 8;", "const DAZED = 9;"]);
    assert.equal(kind, "played");
    assert.equal(recorder.world.tick, 10);
    assert.equal(recorder.world.state.guard.hp, 2);
  });

  it("says since which turn the rules go another way, and keeps the moment", async () => {
    const { kind, words, recorder } = await found(["const GUARD_DAMAGE = 2;", "const GUARD_DAMAGE = 1;"]);
    assert.equal(kind, "kept");
    // The guard hits for the first time in turn 9
    assert.equal(words, "The rules have changed, and turn 9 goes another way now. The moment itself was kept");
    assert.equal(recorder.world.state.hero.hp, 2);
  });

  it("does not pretend when the rules cannot use the moment", async () => {
    const { kind, words } = await found(["export const HERO_HP = 6;", "export const HERO_HP = 1;"]);
    assert.equal(kind, "lost");
    assert.match(words, /^The moment of this note does not fit the rules of now\. .*Hero 2, guard 2, bat 1/);
  });
});

describe("the local server", () => {
  let box;
  let server;
  let port;
  before(async () => {
    box = makeSandbox();
    server = await serveStudio({ port: 0, project: box.folder });
    port = Number(new URL(server.url).port);
  });
  after(async () => { await server.close(); box.remove(); });
  /** fetch() does not let anyone choose Host, so this is a plain request. */
  const send = (method, path, headers = {}, body = "") => new Promise((done, failed) => {
    request({ host: "127.0.0.1", port, method, path, headers }, (response) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; }).on("end", () => done({ status: response.statusCode, text }));
    }).on("error", failed).end(body);
  });
  const ping = '{"jsonrpc":"2.0","id":1,"method":"ping"}';

  it("answers this machine only", async () => {
    assert.match(server.url, /^http:\/\/127\.0\.0\.1:/);
    const local = `127.0.0.1:${port}`;
    for (const [headers, status] of [
      [{}, 200], [{ host: `localhost:${port}` }, 200], [{ host: `[::1]:${port}` }, 200], [{ origin: `http://${local}` }, 200],
      [{ host: "evil.example" }, 403], [{ host: `127.0.0.1.evil.example:${port}` }, 403], [{ host: `10.0.0.5:${port}` }, 403],
      [{ origin: "https://evil.example" }, 403], [{ origin: "null" }, 403],
      // Another program of this machine that serves a page
      [{ origin: "http://127.0.0.1:1" }, 403], [{ origin: `http://localhost:${port}` }, 403],
      [{ "sec-fetch-site": "cross-site" }, 403], [{ "sec-fetch-site": "same-site" }, 403],
    ]) {
      assert.equal((await send("POST", "/mcp", headers, ping)).status, status, JSON.stringify(headers));
    }
    for (const path of ["/", "/project", "/events", "/code/studio/page.js"]) {
      assert.equal((await send("GET", path, { host: "evil.example" })).status, 403, path);
    }
  });

  it("gives no files but modules of the project", async () => {
    assert.equal((await send("GET", "/code/studio/page.js")).status, 200);
    for (const path of ["/code/engine/../../etc/passwd", "/code/engine/..%2f..%2fetc%2fpasswd", "/code/studio/page.css", "/code/studio/serve.js", "/notes/../note-1.json", "/.git/config"]) {
      assert.equal((await send("GET", path)).status, 404, path);
    }
  });

  it("speaks MCP, and says when no page is open", async () => {
    const rpc = async (message) => JSON.parse((await send("POST", "/mcp", {}, JSON.stringify({ jsonrpc: "2.0", id: 7, ...message }))).text);
    assert.ok((await rpc({ method: "initialize", params: {} })).result.instructions.includes(box.folder));
    const { result: { content, isError } } = await rpc({ method: "tools/call", params: { name: "observe" } });
    assert.deepEqual([isError, JSON.parse(content[0].text).code], [true, "no-page"]);
    assert.equal((await rpc({ method: "nothing" })).error.code, -32601);
    assert.equal(JSON.parse((await send("POST", "/mcp", {}, "{")).text).error.code, -32700);
    assert.equal((await send("GET", "/mcp")).status, 405);
  });
});
