// Node 24. A trial of the shared page with a real agent. The person is a script, and the agent is whoever you start.
//
//   node scripts/studio/trial.mjs --out <folder> [--port 4330] [--wait <minutes for each answer, 30>]
//
// It copies the project, serves the page and opens it in Chromium. The person plays, writes two notes that have no prepared
// answer, and waits. Give the agent TRIAL.md from the folder. The person tries each answer in both versions, keeps one,
// drops the other, and writes down why. If an answer to that comes too, the person keeps it.
//
// In the folder afterwards: calls.jsonl with every call of both, its time and its result, pictures, notes/, branches.txt,
// and kept.diff. What the person thinks is written here and not felt, so a kept change says nothing about its quality.
import { appendFileSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { launch, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { handsOf } from "./hands.mjs";
import { GAME } from "./project.mjs";
import { makeSandbox } from "./sandbox.mjs";
import { serveStudio } from "./serve.mjs";

const { values } = parseArgs({ options: { out: { type: "string" }, port: { type: "string" }, wait: { type: "string" } } });
if (!values.out) {
  console.error("Usage: node scripts/studio/trial.mjs --out <folder>");
  process.exit(1);
}
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const MINUTES = Number(values.wait ?? 30);
const began = Date.now();
const time = (at = Date.now()) => `${((at - began) / 1000).toFixed(1)} s`;
const say = (words) => {
  console.log(`${time().padStart(9)}  ${words}`);
  appendFileSync(join(out, "calls.jsonl"), `${JSON.stringify({ at: time(), who: "trial", words })}\n`);
};
writeFileSync(join(out, "calls.jsonl"), "");

const box = makeSandbox();
const server = await serveStudio({
  port: Number(values.port ?? 4330), project: box.folder,
  record: ({ at, ms, message: { method, params }, answer }) => {
    const result = answer?.result?.content ? JSON.parse(answer.result.content[0].text) : answer?.result ?? answer?.error ?? null;
    const call = method === "tools/call" ? { tool: params?.name, args: params?.arguments } : { method };
    appendFileSync(join(out, "calls.jsonl"), `${JSON.stringify({ at: time(at), ms, who: "agent", ...call, result })}\n`);
    console.log(`${time(at).padStart(9)}  agent   ${call.tool ?? method}${result?.ok === false ? `  refused: ${result.error}` : ""}`);
  },
});
writeFileSync(join(out, "TRIAL.md"), `MCP endpoint: ${server.url}mcp\n\nA person is making this game with you. Look at their notes and help.\n`);

const chrome = await launch(SOFTWARE_GPU);
const tab = await chrome.open({ width: 390, height: 844, touch: true });
// Without a graphics card a frame with light takes a second. So the page is without light while the person plays, and draws
// a frame with light now and then while they wait. That is when an agent may ask for a picture
await tab.call("Page.addScriptToEvaluateOnNewDocument", {
  source: "window.frameEvery = 0; const next = requestAnimationFrame; window.requestAnimationFrame = (run) => window.frameEvery ? setTimeout(() => run(performance.now()), window.frameEvery) : next(run);",
});
const rest = (isResting) => tab.evaluate(`void (window.frameEvery = ${isResting ? 5000 : 0}, __studio.isLit = ${isResting})`);
await tab.go(`${server.url}?light=off`);
await tab.until("window.__studio && __arcanePage?.firstFrame > 0", "the page", 120);
await tab.evaluate(`void (window.calls = [], __studio.session.onCall(({ who, name, args, reply }) => { if (who === "person") window.calls.push({ at: Date.now(), tool: name, args, result: reply }); }))`);
const hands = handsOf(tab, { touch: true });
const look = () => tab.evaluate("__studio.session.observe()");
/** Write down what the person did since the last time. */
async function note() {
  for (const { at, ...call } of await tab.evaluate("window.calls.splice(0)")) {
    if (call.tool === "observe") continue; // How these hands wait for the page
    appendFileSync(join(out, "calls.jsonl"), `${JSON.stringify({ at: time(at), who: "person", ...call })}\n`);
  }
}
let pictures = 0;
async function shoot(name) {
  await note();
  await tab.frames(2);
  writeFileSync(join(out, `${String(++pictures).padStart(2, "0")}-${name}.png`), await tab.screenshot());
}
/** The agent may move the page at the same time. A person would look again and press once more. */
async function firmly(run) {
  for (let i = 0; ; i++) {
    try {
      return await run();
    } catch (error) {
      if (i === 2) throw error;
      say(`person  could not do that, and looks again: ${error.message.split("\n")[0]}`);
      await sleep(3000);
    }
  }
}
const stop = async () => { if ((await look()).mode === "playing") await hands.button((await look()).trial ? "Stop" : "Stop and point at something"); };
const play = async () => {
  const { mode, tick, last } = await look();
  if (mode === "stopped") await hands.button(tick < last ? `Play from turn ${tick}` : "Play on");
};
async function writeNote(thing, words) {
  await firmly(async () => {
    if ((await look()).open !== null) await play();
    await stop();
    await hands.thing(thing);
    if ((await look()).pointed?.thing !== thing) throw new Error(`Pointed at ${(await look()).pointed?.thing}, not at ${thing}`);
  });
  await hands.write(words);
  await hands.button("Save the note");
  const { open } = await look();
  say(`person  writes note ${open} on ${thing}: ${words}`);
  await shoot(`note-${open}`);
  return open;
}
async function answerTo(id) {
  await note();
  await rest(true);
  const found = await tab.until(`__studio.session.observe().notes.find(({ note }) => note === ${id})?.status === "answered"`, `an answer to note ${id}`, MINUTES * 60)
    .then(() => true, () => false);
  await rest(false);
  await sleep(5200); // Until the last slow frame is over
  say(found ? `person  sees an answer to note ${id}` : `person  waited ${MINUTES} minutes for note ${id}, in vain`);
  return found;
}
/** Play the same taps in both versions, the new one first. Returns how each ends. */
async function tryBoth(id, name, taps) {
  await firmly(async () => {
    const { trial, open } = await look();
    if (trial?.note === id) return hands.button("Changed"); // The agent has begun already
    if (open !== id) {
      await play();
      await hands.button(`${id}. ${name}: an answer!`);
    }
    await shoot(`answer-${id}`);
    await hands.button("Try both");
  });
  const ends = {};
  for (const version of ["new", "old"]) {
    if (version === "old") await firmly(() => hands.button("As it is"));
    for (const tap of taps) await hands.thing(tap);
    ends[version] = await look();
    await shoot(`tried-${id}-${version}`);
  }
  const { trial, things } = ends.old;
  say(`person  played ${taps.length} taps in both. ${JSON.stringify(trial.difference)}`);
  say(`        the guard, changed: ${ends.new.things.guard.join(", ")}. As it is: ${things.guard.join(", ")}`);
  return ends;
}
const decide = async (id, isKept) => {
  await firmly(() => hands.button(isKept ? "Keep the change" : "Drop it"));
  say(`person  ${isKept ? "keeps" : "drops"} the change for note ${id}. ${await tab.evaluate("document.querySelector('#body > p')?.textContent ?? ''")}`);
  await shoot(isKept ? `kept-${id}` : `dropped-${id}`);
};
const spotOf = (words) => /column (\d), row (\d)/.exec(words.join(" "))?.slice(1).map(Number);

try {
  say(`page at ${server.url}, project in ${box.folder}. Give the agent ${join(out, "TRIAL.md")}`);
  // Up the stairs until the guard comes, and down again with the guard behind
  for (let i = 0; i < 7; i++) await hands.thing("upper(4,0)");
  for (let i = 0; i < 9; i++) await hands.thing("ground(0,4)");
  const first = await writeNote("guard", "I ran down the stairs again, and it still comes after me everywhere. I would like to be able to shake it off.");
  await firmly(async () => {
    await play();
    await stop();
    await hands.drag((await look()).tick, 2);
  });
  const second = await writeNote("key", "I never notice the key. The first time I played I did not know that the guard has it.");

  // Along the front of the building to its corner, and back past the guard
  const walks = [...Array(4).fill("ground(4,4)"), ...Array(4).fill("ground(1,4)")];
  let isGuardKept = false;
  if (await answerTo(first)) {
    const { new: changed } = await tryBoth(first, "The guard", walks);
    const [hero, guard] = [spotOf(changed.things.hero), spotOf(changed.things.guard)];
    const isNear = hero && guard && changed.things.guard.join().includes("ground floor") && Math.abs(hero[0] - guard[0]) + Math.abs(hero[1] - guard[1]) <= 2;
    isGuardKept = !isNear;
    await decide(first, isGuardKept);
    if (!isGuardKept) {
      const last = await writeNote("guard", `I dropped your change for note ${first}. I walked away for ${walks.length} turns and it was still right behind me.`);
      if (await answerTo(last)) {
        await tryBoth(last, "The guard", walks);
        await decide(last, true);
      }
    }
  }
  if (await answerTo(second)) {
    await tryBoth(second, "The key", ["guard", "guard", "guard"]);
    await decide(second, !isGuardKept);
    if (isGuardKept) {
      const last = await writeNote("key", `I dropped your change for note ${second}. I like that the picture is quiet. I would rather be told about the key when the guard sees me.`);
      if (await answerTo(last)) {
        await tryBoth(last, "The key", ["upper(4,0)", "upper(4,0)", "upper(4,0)", "upper(4,0)", "upper(4,0)"]);
        await decide(last, true);
      }
    }
  }
  say("person  is done");
} catch (error) {
  say(`the trial stopped: ${error.stack}`);
  await shoot("stopped").catch(() => {});
  process.exitCode = 1;
} finally {
  await note().catch(() => {});
  writeFileSync(join(out, "kept.diff"), box.git("diff", "--", GAME, `:(exclude)${GAME}/notes`));
  writeFileSync(join(out, "branches.txt"), box.git("log", "--all", "--stat", "--format=%h %D%n%an, %ad%n%B"));
  cpSync(join(box.folder, GAME, "notes"), join(out, "notes"), { recursive: true });
  await chrome.close();
  await server.close();
  console.log(`Results are in ${out}. The copy of the project stays in ${box.folder}`);
}
