// Node 24. Play one whole session twice: once with fingers or a mouse on the page in Chromium, and once with the tools
// of the MCP server and no page. After every step both have to show the same.
//
//   node scripts/studio/check.mjs [--pictures <folder>] [--only own|twice|shared|static]
//
// Then an agent and a person share one page. The agent is a script here, not a model. Both work on copies of the project.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { buildStudio, preparedAnswers } from "./build.mjs";
import { handsOf } from "./hands.mjs";
import { GAME } from "./project.mjs";
import { makeGame, makeSandbox } from "./sandbox.mjs";
import { serveStudio } from "./serve.mjs";
import { MCP_TOOLS } from "./tools.ts";

const { values: { pictures, only } } = parseArgs({ options: { pictures: { type: "string" }, only: { type: "string" } } });
if (!findChrome()) {
  console.error("There is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}
if (pictures) mkdirSync(pictures, { recursive: true });
const answers = Object.fromEntries(preparedAnswers().map((answer) => [answer.thing, answer]));

/** An agent: a program that speaks MCP over HTTP and knows nothing of the page. */
function agentOf(url) {
  let id = 0;
  const send = async (method, params) => {
    const response = await fetch(`${url}mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
    const { result, error } = await response.json();
    if (error) throw new Error(error.message);
    return result;
  };
  return {
    send,
    async use(name, args) {
      const { content, isError } = await send("tools/call", { name, arguments: args });
      const reply = JSON.parse(content[0].text);
      assert.equal(isError, !reply.ok);
      return content[1] ? { ...reply, picture: content[1].data } : reply;
    },
  };
}

const walk = (surface, gx, gy) => ({ name: "walk", args: { surface, gx, gy } });
const hit = ["execute_action", { name: "attack", args: { target: "guard" } }];
const wait = ["execute_action", { name: "wait", args: {} }];
/** Each step: the tool with its arguments, and what a person does instead. */
const SESSION = [
  ...[["ground", 0, 3], ["ground", 0, 2], ["ground", 0, 1], ["ground", 0, 0], ["stairs.1", 1, 0], ["stairs.2", 2, 0], ["stairs.3", 3, 0], ["upper", 4, 0]]
    .map((place) => [["execute_action", walk(...place)], (hands) => hands.thing("upper(4,0)")]),
  [hit, (hands) => hands.button("Hit the guard"), "fight"],
  [hit, (hands) => hands.thing("guard")],
  [["pause", {}], (hands) => hands.button("Stop and point at something"), "stopped"],
  [["go_to", { tick: 8 }], (hands) => hands.drag(10, 8), "dragged"],
  [["point", { thing: "guard" }], (hands) => hands.thing("guard"), "pointed"],
  [["write_note", { words: "It hits me before I can do anything" }], async (hands) => { await hands.write("It hits me before I can do anything"); await hands.button("Save the note"); }, "saved"],
  [["offer_change", { note: 1, words: answers.guard.words, diff: answers.guard.diff }], null, "answered"],
  [["try_change", { note: 1, version: "new", blind: false }], (hands) => hands.button("Try both"), "trying"],
  [hit, (hands) => hands.button("Hit the guard")],
  [hit, (hands) => hands.button("Hit the guard"), "tried-new"],
  [["try_change", { version: "old" }], (hands) => hands.button("As it is")],
  [hit, (hands) => hands.button("Hit the guard"), "tried-old"],
  [["pause", {}], (hands) => hands.button("Stop")],
  [["go_to", { tick: 8 }], (hands) => hands.button("One turn back")],
  [["resume", {}], (hands) => hands.button("Play from turn 8")],
  [wait, (hands) => hands.button("Wait"), "another-line"],
  [["try_change", { version: "old", again: true }], (hands) => hands.button("Again from turn 8")],
  [["keep_version", { version: "new" }], (hands) => hands.button("Keep the change"), "kept"],
  [["resume", {}], (hands) => hands.button("Play from turn 8")],
  [wait, (hands) => hands.button("Wait")],
  [["pause", {}], (hands) => hands.button("Stop and point at something")],
  [["point", { thing: "bat" }], (hands) => hands.thing("bat"), "pointed-bat"],
  [["write_note", { words: "It comes out of nowhere" }], async (hands) => { await hands.write("It comes out of nowhere"); await hands.button("Save the note"); }],
  [["offer_change", { note: 2, words: answers.bat.words, diff: answers.bat.diff }], null],
  [["try_change", { note: 2, version: "A", blind: true }], (hands) => hands.button("Try both blind"), "blind"],
  [wait, (hands) => hands.button("Wait")],
  [["try_change", { version: "B" }], (hands) => hands.button("Version B")],
  [wait, (hands) => hands.button("Wait"), "blind-tried"],
  [["keep_version", { version: "A" }], (hands) => hands.button("Take A"), "blind-kept"],
  [["open_note", { note: 1 }], async (hands) => { await hands.button("Play on"); await hands.button("1. The guard: kept"); }, "opened", ["resume", {}]],
];

/** What both have to agree on. Who did it is the one thing that differs. */
const plain = ({ log, ...rest }) => JSON.parse(JSON.stringify({ ...rest, log: log.map(({ tool, words }) => ({ tool, words })) }));
/** The files that a session leaves behind. */
function filesOf({ folder, git }) {
  const notes = [1, 2].map((id) => JSON.parse(readFileSync(join(folder, GAME, `notes/note-${id}.json`), "utf8")))
    .map(({ by, picture, answer, ...note }) => ({ ...note, answer: { ...answer, decided: { ...answer.decided, by: null } } }));
  return { notes, diff: git("diff"), staged: git("diff", "--cached") };
}

const chrome = await launch(SOFTWARE_GPU);
const openPage = async (url, screen) => {
  const tab = await chrome.open(screen);
  await tab.go(url);
  await tab.until("window.__studio && __arcanePage?.firstFrame > 0", "the page", 60);
  return { tab, hands: handsOf(tab, screen) };
};
/** Whatever reacts to a click is a tool, or part of one. Only how an agent joins is a matter of the page, with "data-page". */
const notTools = (tab) => tab.evaluate(`[...document.querySelectorAll("button, summary, textarea, input, select, a, canvas, [tabindex], [role=slider]")]
  .filter(({ dataset }) => !dataset.page).filter(({ dataset }) => !dataset.tool || dataset.tool.split(" ").some((name) => !${JSON.stringify(MCP_TOOLS.map(({ name }) => name))}.includes(name)))
  .map(({ outerHTML }) => outerHTML.slice(0, 80))`);
const quiet = async (tab) => {
  assert.deepEqual(await tab.evaluate("__arcanePage.problems"), []);
  assert.deepEqual(tab.log.filter((line) => /^(error|exception)/.test(line)), []);
};

async function playTwice(name, screen) {
  const [mine, theirs] = [makeSandbox(), makeSandbox()];
  const [server, alone] = [await serveStudio({ port: 0, project: mine.folder }), await serveStudio({ port: 0, project: theirs.folder, page: false })];
  try {
    const agent = agentOf(alone.url);
    const beside = agentOf(server.url);
    const { tab, hands } = await openPage(`${server.url}?pace=0&light=off`, screen);
    const small = await tab.evaluate(`[...document.querySelectorAll("button")].map((one) => one.getBoundingClientRect()).filter(({ width, height }) => width && (width < 44 || height < 44)).length`);
    assert.equal(small, 0, "A button is smaller than a finger");
    for (const [i, [[tool, args], byHand, picture, before]] of SESSION.entries()) {
      if (before) assert.ok((await agent.use(...before)).ok);
      const reply = await agent.use(tool, args);
      assert.ok(reply.ok, `${tool}: ${reply.error}`);
      if (byHand) await byHand(hands);
      else assert.ok((await beside.use(tool, args)).ok); // An answer always comes from an agent
      const where = `${name}, step ${i + 1}: ${tool} ${JSON.stringify(args).slice(0, 80)}`;
      const { ok, ...seen } = await agent.use("observe", {});
      assert.deepEqual(plain(await tab.evaluate("__studio.session.observe()")), plain(seen), where);
      assert.deepEqual(await notTools(tab), [], where);
      if (pictures && picture) {
        await tab.frames(3);
        writeFileSync(join(pictures, `${name}-${picture}.png`), await tab.screenshot());
      }
    }
    assert.ok(await tab.evaluate("__studio.session.save()") === alone.session.save(), "The recordings of all lines differ");
    const [left, right] = [filesOf(mine), filesOf(theirs)];
    assert.deepEqual(left, right);
    assert.equal(left.staged, "");
    assert.ok(left.diff.includes("+          // It hits where it saw the hero a turn ago"));
    const { lines } = JSON.parse(alone.session.save());
    // A reload of the page goes on where it was
    const before = await tab.evaluate("JSON.stringify(__studio.session.observe().lines)");
    await tab.go(`${server.url}?pace=0&light=off&reload`);
    await tab.until("window.__studio", "the page again", 60);
    assert.equal(await tab.evaluate("JSON.stringify(__studio.session.observe().lines)"), before);
    await quiet(tab);
    console.log(`ok    ${name}: ${SESSION.length} steps by hand and by tools show the same after each one. ${lines.length} lines, 2 notes and the diff are equal`);
  } finally {
    await server.close();
    await alone.close();
    mine.remove();
    theirs.remove();
  }
}

/** One page, a person and an agent. */
async function share(name, screen) {
  const box = makeSandbox();
  const server = await serveStudio({ port: 0, project: box.folder });
  try {
    const agent = agentOf(server.url);
    const early = await agent.use("observe", {});
    assert.deepEqual([early.ok, early.code], [false, "no-page"]);
    const { tab, hands } = await openPage(`${server.url}?light=off`, screen);
    const shoot = async (picture) => { if (pictures) writeFileSync(join(pictures, `${name}-${picture}.png`), await tab.screenshot()); };
    await tab.until("document.querySelector('#agent').textContent === 'An agent has joined'");
    const { serverInfo } = await agent.send("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "check.mjs", version: "1" }, capabilities: {} });
    assert.equal(serverInfo.name, "arcane-studio");
    assert.deepEqual((await agent.send("tools/list", {})).tools.map(({ name }) => name), MCP_TOOLS.map(({ name }) => name));
    await tab.until("document.querySelector('#agent').textContent === 'check.mjs has joined'");
    for (let i = 0; i < 2; i++) await hands.thing("upper(4,0)");
    // The page belongs to the person: an agent asks, and nothing moves
    const place = () => tab.evaluate("(({ mode, tick, line, pointed, open }) => JSON.stringify([mode, tick, line, pointed, open]))(__studio.session.observe())");
    const mine = await place();
    assert.equal((await agent.use("go_to", { tick: 0 })).asked, true);
    assert.equal((await agent.use("point", { thing: "guard" })).asked, true);
    assert.equal((await agent.use("keep_version", { version: "new" })).code, "not-yours");
    assert.equal(await place(), mine);
    assert.equal(await tab.evaluate("document.querySelector('#ask span').textContent"), "The agent would like to show you the guard");
    await shoot("agent-asks");
    assert.deepEqual(await notTools(tab), []);
    // The person looks, and sees the cursor of the agent go there
    const looking = hands.button("Look");
    await tab.until("document.querySelector('#cursor.press')", "the cursor of the agent");
    await looking;
    await tab.until(`(() => { const { left, top } = document.querySelector("#cursor").getBoundingClientRect(); const { x, y } = __studio.at("guard"); return Math.hypot(left - x, top - y) < 3; })()`, "the cursor at the guard");
    assert.equal(await tab.evaluate("document.querySelector('#agent').textContent"), "Agent: point at the guard");
    assert.equal(await tab.evaluate("document.querySelector('#panel h2').textContent"), "The guard");
    assert.deepEqual((await agent.use("wait_for_news", {})).news, [{ note: null, what: "the person looks at what you wanted to show", words: "the guard" }]);
    await shoot("agent-points");
    const { picture } = await agent.use("capture_frame", {});
    assert.ok(Buffer.from(picture, "base64").subarray(1, 4).toString() === "PNG");
    if (pictures) writeFileSync(join(pictures, `${name}-what-the-agent-sees.png`), Buffer.from(picture, "base64"));
    // The agent looks at a change that nobody has seen, and the page of the person does not even blink
    const { file } = await agent.use("write_note", { words: "It stands there all day" });
    assert.equal(file, `${GAME}/notes/note-1.json`);
    const before = await tab.evaluate("JSON.stringify(__studio.session.observe())");
    await tab.evaluate(`void (window.shown = new Set(), window.stopLooking = false, (function look() {
      const copy = new OffscreenCanvas(39, 39);
      copy.getContext("2d").drawImage(document.querySelector("canvas"), 0, 0, 39, 39);
      shown.add([...copy.getContext("2d").getImageData(0, 0, 39, 39).data].join());
      if (!stopLooking) requestAnimationFrame(look); })())`);
    const actions = [["ground", 0, 1], ["ground", 0, 0], ["stairs.1", 1, 0], ["stairs.2", 2, 0], ["stairs.3", 3, 0], ["upper", 4, 0]].map((place) => walk(...place));
    const aside = await agent.use("simulate_action", { note: 1, diff: answers.guard.diff, actions, picture: true });
    await tab.frames(5);
    await tab.evaluate("void (stopLooking = true)");
    assert.equal(aside.things.guard[1], "on the upper floor, column 5, row 2");
    assert.equal(await tab.evaluate("JSON.stringify(__studio.session.observe())"), before);
    if (pictures) writeFileSync(join(pictures, `${name}-on-the-side.png`), Buffer.from(aside.picture, "base64"));
    const here = await agent.use("capture_frame", {});
    assert.notEqual(aside.picture, here.picture);
    // A page in the background gets no frames, and an agent still gets its picture
    await tab.evaluate("void (window.next = requestAnimationFrame, window.held = [], window.requestAnimationFrame = (run) => held.push(run))");
    await tab.until("held.length > 0", "the loop of the game to stand still");
    const hidden = await agent.use("simulate_action", { note: 1, diff: answers.guard.diff, actions, picture: true });
    assert.equal(hidden.picture, aside.picture);
    await tab.evaluate("void (window.requestAnimationFrame = next, held.forEach((run) => next(run)))");
    // Empty copies are frames that were not drawn yet
    const seen = await tab.evaluate("[...shown].filter((data) => /[1-9]/.test(data)).length");
    assert.equal(seen, 1, "The person saw another picture");
    // The agent sees what the person does
    await hands.button("Play on");
    await hands.button("Take the shield");
    assert.deepEqual((await agent.use("observe", {})).log.at(-1), { who: "person", tool: "execute_action", words: "Take the shield" });
    // What an agent asks for does not disturb a sentence, and "Not now" is an answer
    await hands.button("Stop and point at something");
    await hands.write("Half a sen");
    const waiting = agent.use("wait_for_news", {});
    await tab.evaluate("void (window.paper = document.querySelector('textarea'))");
    await agent.use("go_to", { tick: 1 });
    assert.ok(await tab.evaluate("document.activeElement === paper"), "The person can go on writing");
    await hands.write("tence");
    await hands.button("Save the note");
    assert.deepEqual((await waiting).news, [{ note: 2, what: "a new note on this moment", words: "Half a sentence" }]);
    await hands.button("Not now");
    assert.deepEqual((await agent.use("wait_for_news", {})).news, [{ note: null, what: "the person does not want to look now", words: "turn 1" }]);
    assert.equal(await tab.evaluate("document.querySelector('#ask').textContent"), "");
    const { notes } = await agent.use("read_notes", {});
    assert.deepEqual([notes[1].words, notes[1].about.name], ["Half a sentence", "This moment"]);
    assert.deepEqual(await notTools(tab), []);
    await quiet(tab);
    console.log(`ok    ${name}: an agent works in the page of a person, asks before it moves anything, and sees its own change on the side`);
  } finally {
    await server.close();
    box.remove();
  }
}

/** Nothing that a person has to press is hidden or squeezed by something else. */
const covered = (tab) => tab.evaluate(`[...document.querySelectorAll("#panel button, #panel textarea, #panel input, #panel pre")].filter((one) => one.checkVisibility({ contentVisibilityAuto: true })).flatMap((one) => {
  one.scrollIntoView({ block: "center" });
  const { left, top, width, height } = one.getBoundingClientRect();
  const isThere = [.3, .7].every((at) => { const found = document.elementFromPoint(left + width / 2, top + height * at); return one.contains(found); });
  return isThere && height >= 44 ? [] : [(one.textContent || one.placeholder).slice(0, 40) + " " + Math.round(height)];
})`);

/** The game of a new structured project, from the first key to a kept change and a dropped one. */
async function own(name, screen) {
  const box = makeGame();
  const server = await serveStudio({ port: 0, project: box.game });
  try {
    const { tab, hands } = await openPage(server.url, screen);
    let count = 0;
    const look = async (picture) => {
      assert.deepEqual(await covered(tab), [], picture);
      assert.deepEqual(await notTools(tab), [], picture);
      if (!pictures) return;
      await tab.evaluate("void (document.querySelector('#panel').scrollTop = 0)");
      await tab.frames(3);
      writeFileSync(join(pictures, `${name}-${++count}-${picture}.png`), await tab.screenshot());
    };
    const seen = () => tab.evaluate("__studio.session.observe()");
    const world = () => tab.evaluate("JSON.stringify(__studio.session.shown.world.state)");
    // The keys of the game and the buttons of the page are the same moves
    await tab.key(" ", { code: "Space", frames: 2 });
    await tab.until("__studio.session.observe().tick === 1", "the key of the game");
    await hands.button("Equip dagger");
    assert.deepEqual((await seen()).log.map(({ who, words }) => [who, words]), [["person", "Attack"], ["person", "Equip dagger"]]);
    await look("play");
    // Its restart is a turn of the page, and loading a save is not
    const second = await world();
    await tab.key("r", { code: "KeyR", frames: 2 });
    await tab.until("__studio.session.observe().tick === 0", "the restart of the game");
    await hands.button("Stop and point at something");
    await hands.drag(0, 2);
    assert.equal(await world(), second);
    await look("stop");
    await hands.thing("enemy");
    assert.equal((await seen()).pointed.name, "The enemy");
    await hands.thing("hero");
    await hands.write("It hits me while I change the weapon"); // 1 and Space are keys of the game
    await look("write");
    assert.equal(await world(), second);
    await hands.button("Save the note");
    assert.ok((await tab.evaluate("document.querySelector('pre.command').textContent")).includes("--mcp-config .arcane/studio/mcp.json"));
    await look("saved");

    const agent = agentOf(server.url);
    await agent.send("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "check.mjs", version: "1" }, capabilities: {} });
    const { notes: [note], copy } = await agent.use("read_notes", {});
    assert.deepEqual([note.about.name, note.words], ["The hero", "It hits me while I change the weapon"]);
    execSync(copy.make, { stdio: "ignore" });
    const edit = async ({ folder, branch }, file, from, to) => {
      const path = join(folder, file);
      const text = readFileSync(path, "utf8");
      assert.equal(text.split(from).length, 2);
      writeFileSync(path, text.replace(from, () => to));
      box.git("-C", folder, "commit", "-qam", "A change");
      return branch;
    };
    const branch = await edit(copy, "src/game.ts", `"playing") return state;`, `"playing" || state.weapon) return state;`);
    const aside = await agent.use("simulate_action", { note: 1, branch, earlier: true, actions: [{ name: "equip", args: { item: "dagger" } }], picture: true });
    assert.deepEqual([aside.from, aside.turns[0].events], [1, ["You hold the Dagger. Attack is now 2"]]);
    assert.ok(aside.picture);
    assert.ok((await agent.use("offer_change", { note: 1, words: "With a weapon in hand, nobody hits you.", branch })).ok);
    await look("answer");
    await hands.button("Try both");
    await look("try");
    await hands.button("Equip dagger");
    await hands.button("As it is");
    await tab.key("1", { code: "Digit1", frames: 2 });
    await tab.until("__studio.session.observe().tick === 2", "the key of the game in a trial");
    await look("both");
    await hands.button("Keep the change");
    await look("kept");
    assert.ok(box.git("diff").includes(`+        if (outcomeOf(state) !== "playing" || state.weapon) return state;`));
    assert.equal(box.git("diff", "--cached"), "");

    // At a place that nobody has a name for
    await hands.button("Play on");
    await hands.button("Stop and point at something");
    await tab.until("document.body.classList.contains('stopped')");
    const { x, y } = await tab.evaluate("(({ left, top, width, height }) => ({ x: left + width * .15, y: top + height * .09 }))(document.querySelector('canvas').getBoundingClientRect())");
    if (screen.touch) await tab.tap(x, y);
    else for (const type of ["mousePressed", "mouseReleased"]) await tab.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await hands.settled();
    assert.equal((await seen()).pointed.thing, "place(15,9)");
    await look("place");
    await hands.write("Hard to see");
    await hands.button("Save the note");
    const { copy: next, picture } = await agent.use("read_notes", { note: 2 });
    assert.ok(picture, "An agent sees where the person pointed");
    execSync(next.make, { stdio: "ignore" });
    await agent.use("offer_change", { note: 2, words: "The bar is twice as wide.", branch: await edit(next, "src/render.ts", "{ width: 200 }", "{ width: 400 }") });
    await hands.button("Try both");
    await hands.button("Drop it");
    await look("why");
    await agent.use("wait_for_news", {});
    await hands.button("Not what I meant");
    assert.deepEqual((await agent.use("wait_for_news", {})).news, [{ note: 2, what: "why your change was dropped", words: "Not what I meant" }]);
    await look("dropped");
    await hands.button("Play on");
    await quiet(tab);
    console.log(`ok    ${name}: a new structured game with its keys, a kept change of a rule and a dropped one with a reason`);
  } finally {
    await server.close();
    box.remove();
  }
}

/** The page without a server: from the first tap to a kept change, for each prepared answer. */
async function prepared(name, screen) {
  const server = await serve({ "/some/path/": buildStudio() });
  try {
    const { tab, hands } = await openPage(`${server.url}/some/path/?light=off`, screen);
    // From downstairs the upper floor is cut open, and the cracked tile is not in the picture
    for (let i = 0; i < 8; i++) await hands.thing("upper(4,0)");
    for (const [i, thing] of ["crack", "bat", "guard"].entries()) {
      await hands.button("Stop and point at something");
      await hands.thing(thing);
      await hands.write("Something about it");
      await hands.button("Save the note");
      await tab.until(`__studio.session.observe().notes[${i}]?.status === "answered"`, "the prepared answer");
      await tab.frames(3);
      assert.ok((await tab.evaluate("document.querySelector('.paper.agent small').textContent")).startsWith("Prepared answer"));
      if (pictures && i === 0) writeFileSync(join(pictures, `${name}-prepared.png`), await tab.screenshot());
      await hands.button("Try both");
      await hands.button("Wait");
      await hands.button("Keep the change");
      await hands.button("Play on");
    }
    assert.deepEqual((await tab.evaluate("__studio.session.observe()")).notes.map(({ status }) => status), ["kept", "kept", "kept"]);
    assert.deepEqual(server.missing, []);
    await quiet(tab);
    console.log(`ok    ${name}: the static page answers three notes, one on top of the other`);
  } finally {
    await server.close();
  }
}

try {
  const phone = { width: 390, height: 844, touch: true };
  const desk = { width: 1280, height: 800, touch: false };
  const parts = {
    own: async () => { await own("own-phone", phone); await own("own-desk", desk); },
    twice: async () => { await playTwice("phone", phone); await playTwice("desk", desk); },
    shared: async () => { await share("shared-phone", phone); await share("shared-desk", desk); },
    static: () => prepared("static-phone", phone),
  };
  for (const [part, run] of Object.entries(parts)) if (!only || only === part) await run();
  console.log(`      ${chrome.version}, software rendering`);
} finally {
  await chrome.close();
}
