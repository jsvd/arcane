// Node 24. Two real Chromium pages play one game with each other: from the link to the end of the lobby, as tabs and over a
// connection that the meeting point helps to find.
//
//   node scripts/check-online.mjs [--pictures <folder>] [--meeting <url>]
//
// With --meeting, two more play over that meeting point and its relay, such as one that "npx wrangler dev" runs.
// Everything stays on this computer, so it says nothing about two networks, phones or Safari.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBrowser } from "../runtime/browser/build.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../runtime/browser/chrome.mjs";
import { meeting } from "./net/meeting.mjs";

if (!findChrome()) {
  console.error("There is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}
const at = process.argv.indexOf("--pictures");
const pictures = at > 0 ? process.argv[at + 1] : null;
const online = process.argv.indexOf("--meeting");
const { files } = buildBrowser({ entry: fileURLToPath(new URL("../demos/together/together-visual.ts", import.meta.url)), debug: true });
const server = await serve({ "/": files });
const point = meeting().listen(0);
await new Promise((done) => point.on("listening", done));
const meet = (url, relay) => `?meet=${encodeURIComponent(url)}&relay=${relay}&code=1`;
// Chromium hides the address of a computer from others behind a name that only works in a real network
const browser = await launch([...SOFTWARE_GPU, "--disable-features=WebRtcHideLocalIpsWithMdns", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"]);

const TEXT = "document.querySelector('.arcane-lobby')?.hidden === false ? document.querySelector('.arcane-lobby').textContent : ''";
const press = (page, text) => page.evaluate(`[...document.querySelectorAll('.arcane-lobby button')].find((one) => one.textContent === ${JSON.stringify(text)}).click()`);
/** What a page on claude.ai has, as far as claudeRoom uses it: everybody hears all slots of everybody, 30 times a second. */
const ROOM = `if (location.search.includes("room")) globalThis.claude = { async use() { return { async join(name) {
  if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) throw new Error("invalid_argument");
  const channel = new BroadcastChannel("room " + name), peer = Math.random().toString(36), own = {}, all = new Map(), handlers = new Set();
  let waits = false;
  const tell = (type, one) => { for (const handler of handlers) handler({ joined: [], updated: [], left: [], [type]: [one] }); };
  const send = () => { waits = false; channel.postMessage([peer, own]); };
  channel.onmessage = ({ data: [from, presence] }) => {
    const isNew = !all.has(from);
    all.set(from, presence);
    tell(isNew ? "joined" : "updated", { peer: from, sameTab: false, presence });
    if (isNew) send();
  };
  send();
  return {
    async presence(patch) {
      const next = Object.assign({}, own, patch);
      if (JSON.stringify(next).length > 4096) throw new Error("invalid_argument");
      Object.assign(own, patch);
      tell("updated", { peer, sameTab: true, presence: own });
      if (!waits) waits = !!setTimeout(send, 33);
    },
    onPeers(handler) { handlers.add(handler); return () => handlers.delete(handler); },
    async leave() { channel.close(); },
  };
} }; } }`;
/** Keeps the connections of a page, to see which way they go. */
const PEERS = `globalThis.__peers = []; globalThis.RTCPeerConnection = class extends RTCPeerConnection { constructor(...all) { super(...all); __peers.push(this); } };`;
/** A browser that can share, on a phone or with a mouse. */
const SHARE = (phone) => `globalThis.__shared = []; navigator.canShare = () => true; navigator.share = async ({ url }) => {
  __shared.push(url);
}; globalThis.matchMedia = () => ({ matches: ${phone} });`;
/** The kinds of the two ends that a connection goes over, and the addresses that the other player was told. */
const WAY = `(async () => {
  const [peer] = __peers, stats = [...(await peer.getStats()).values()];
  const pair = stats.find(({ type, nominated, state }) => type === "candidate-pair" && nominated && state === "succeeded");
  const kind = (id) => stats.find((one) => one.id === id)?.candidateType;
  const { bytesSent, packetsSent } = pair;
  return { size: Math.round(bytesSent / packetsSent), ends: [kind(pair.localCandidateId), kind(pair.remoteCandidateId)], told: [...peer.remoteDescription.sdp.matchAll(/ typ (\\w+)(?: raddr (\\S+))?/g)].map(([, type, from]) => [type, from ?? ""].join(" ")) };
})()`;
const open = async (address, phone = false) => {
  const page = await browser.open({ width: 640, height: 360, newWindow: true });
  await page.call("Page.addScriptToEvaluateOnNewDocument", { source: `${ROOM};\n${PEERS}\n${SHARE(phone)}` });
  await page.go(address);
  await page.until("window.__arcanePage?.firstFrame > 0", `the first frame of ${address}`);
  const key = (type) => (key) => page.call("Input.dispatchKeyEvent", { type, key, code: key });
  return Object.assign(page, { keyDown: key("rawKeyDown"), keyUp: key("keyUp") });
};

/** @returns what went on between the host and the guest. */
async function play(query, code, relay, phone) {
  const host = await open(`${server.url}/${query}`, phone);
  await press(host, "Play with a friend");
  await host.until("document.querySelector('.arcane-lobby input[readonly]')", "the link");
  const link = await host.evaluate("document.querySelector('.arcane-lobby input').value");
  assert.deepEqual(await host.evaluate("__shared"), phone ? [link] : [], "only a phone asks at once where to send the link");
  const picture = async (page, name) => { if (pictures) writeFileSync(join(pictures, name), await page.screenshot()); };
  await picture(host, `lobby${code ? "-code" : ""}.png`);
  const before = Date.now();
  const guest = await open(link);
  if (code) {
    await guest.until(`(${TEXT}).includes("has a code for you")`, "the question for the code");
    const told = await host.evaluate("document.querySelector('.arcane-lobby b').textContent");
    const tell = async (text) => {
      await guest.evaluate(`document.querySelector('.arcane-lobby form input').value = ${JSON.stringify(text)}`);
      await press(guest, "Join");
    };
    await tell(told === "0000" ? "1111" : "0000");
    await guest.until(`(${TEXT}).includes("4 left")`, "the answer to a wrong code");
    await picture(guest, "wrong-code.png");
    await tell(told);
  }
  const playing = "document.querySelector('.arcane-lobby').hidden";
  await host.until(playing, "the game of the host");
  await guest.until(playing, "the game of the guest");
  const state = (page) => page.evaluate("(({ session, me, phase }) => ({ me, phase, tick: session.tick, settled: session.settled, stats: session.stats, state: session.state }))(__together)");
  await host.until("__together.session.settled > 100", "a hundred ticks that both know");
  const took = Date.now() - before;
  // Each moves on its own page, and both see it
  await host.keyDown("ArrowRight");
  await guest.keyDown("ArrowLeft");
  await host.until("__together.session.state.players[0].x > 300 && __together.session.state.players[1].x < 660", "both players on the page of the host");
  await guest.until("__together.session.state.players[0].x > 300 && __together.session.state.players[1].x < 660", "both players on the page of the guest");
  let way = "";
  if (query.includes("meet=")) {
    const { ends, told, size } = await host.evaluate(WAY);
    assert.ok(told.length, "the host was told where the guest is");
    if (relay) assert.deepEqual([ends, told.filter((one) => one !== "relay 0.0.0.0")], [["relay", "relay"], []]);
    else assert.ok(!ends.includes("relay"));
    way = `, over ${ends.join(" and ")} with ${size} bytes in a packet`;
  }
  await picture(host, "host.png");
  await picture(guest, "guest.png");
  await host.keyUp("ArrowRight");
  await guest.keyUp("ArrowLeft");
  await host.until(`__together.session.settled > ${(await state(host)).tick + 200}`, "some more play");
  const [a, b] = [await state(host), await state(guest)];
  assert.deepEqual([a.me, b.me, a.stats.corrected, b.stats.corrected], [0, 1, 0, 0]);
  for (const page of [host, guest]) assert.deepEqual(page.log.filter((line) => /^(error|exception)/.test(line)), []);
  await guest.close();
  await host.until(`(${TEXT}).includes("has left")`, "the end", 40_000);
  await host.close();
  return { took, a, b, way };
}

/** Chromium sometimes does not answer. Then this says so, and does not wait for good. */
const inTime = (work) => Promise.race([work, new Promise((_, failed) => setTimeout(() => failed(new Error("Nothing came of it in 150 s")), 150_000).unref())]);
let failed = 0;
for (const [name, query, code] of [
  ["two windows with the link alone", "", false], ["a room as on claude.ai, with a code", "?room=1&code=1", true],
  ["a direct connection, with a code", meet(`http://localhost:${point.address().port}`, 0), true],
  ...(online > 0 ? [["the relay of a meeting point", meet(process.argv[online + 1], 1), true]] : []),
]) {
  try {
    const { took, a, b, way } = await inTime(play(query, code, query.includes("relay=1"), !code));
    console.log(`passed  ${name}: 100 ticks after ${(took / 1000).toFixed(1)} s${way}, host ${JSON.stringify(a.stats)}, guest ${JSON.stringify(b.stats)}`);
  } catch (error) {
    failed++;
    console.log(`failed  ${name}: ${error.stack}`);
  }
}
await browser.close();
server.close();
point.closeAllConnections();
point.close();
process.exitCode = failed ? 1 : 0;
