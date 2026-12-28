// The two meeting points speak in the same way: the one of this computer, and the one for Cloudflare, which runs here in a
// stand-in for its host. With MEETING_URL, the same tests run against a real one:
//
//   MEETING_URL=ws://localhost:8787 node --test scripts/meeting.test.mjs
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { meetingPoint } from "../runtime/net/channel.ts";
import worker, { Day, Room } from "../templates/meeting/worker.js";
import { meeting } from "./net/meeting.mjs";

const roomName = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (done, what) => {
  for (let i = 0; i < 200 && !done(); i++) await sleep(10);
  assert.ok(done(), what);
};

function protocol(name, open) {
  describe(name, () => {
    it("carries messages to everybody else in the room, and says the last ones to whoever comes later", async () => {
      const { url, close } = await open();
      const [heard, room] = [[[], [], []], roomName()];
      const join = (i, name = room) => meetingPoint(url)(name, (slot, text) => heard[i].push([slot, text]));
      const a = await join(0);
      a.post("host", "one");
      a.post("host", "two é");
      const b = await join(1);
      const elsewhere = await join(2, roomName());
      await until(() => heard[1].length, "the later one hears it");
      assert.deepEqual(heard[1], [["host", "two é"]]);
      b.post("guest", "x".repeat(20_000));
      await until(() => heard[0].length, "the first one hears the answer");
      assert.deepEqual([heard[0], heard[2]], [[["guest", "x".repeat(20_000)]], []]);
      for (const channel of [a, b, elsewhere]) channel.close();
      await close();
    });

    it("gives no relay to somebody who is alone", async () => {
      const { url, close } = await open();
      const alone = await meetingPoint(url)(roomName(), () => {});
      await assert.rejects(alone.ice(), /There is no relay for a room with nobody else in it/);
      alone.close();
      await close();
    });
  });
}

if (process.env.MEETING_URL) protocol(`the meeting point at ${process.env.MEETING_URL}`, async () => ({ url: process.env.MEETING_URL, close: async () => {} }));
else {
  protocol("the meeting point of this computer", async () => {
    const server = meeting().listen(0);
    await new Promise((done) => server.on("listening", done));
    return { url: `http://localhost:${server.address().port}`, close: async () => { server.closeAllConnections(); server.close(); } };
  });

  /** What Cloudflare gives a worker, as far as worker.js uses it. */
  function cloudflare(vars = {}) {
    const places = (Kind) => {
      const all = new Map();
      return {
        idFromName: (name) => name,
        get(name) {
          if (!all.has(name)) {
            const [sockets, stored] = [new Set(), new Map()];
            const state = {
              sockets, getWebSockets: () => [...sockets], acceptWebSocket: (socket) => sockets.add(socket),
              storage: { get: async (key) => stored.get(key), put: async (key, value) => { stored.set(key, value); } },
            };
            all.set(name, { state, object: new Kind(state, env) });
          }
          return all.get(name).object;
        },
        all,
      };
    };
    const env = { ...vars };
    Object.assign(env, { ROOMS: places(Room), DAYS: places(Day) });
    return env;
  }
  globalThis.WebSocketPair = class {
    constructor() {
      this[0] = { got: [] };
      this[1] = {
        send: (text) => { this[0].got.push(JSON.parse(text)); }, close: (code) => { this[0].closed = code ?? 1005; },
        serializeAttachment(value) { this.kept = structuredClone(value); }, deserializeAttachment() { return structuredClone(this.kept); },
      };
      this[0].own = this[1];
    }
  };
  // Node refuses the status 101, which only a server may use
  const { Response } = globalThis;
  globalThis.Response = class extends Response {
    constructor(body, options = {}) {
      super(body, options.status === 101 ? {} : options);
      this.webSocket = options.webSocket;
    }
  };
  const room = "0123456789abcdef".repeat(2);
  const ask = (env, { path = `/${room}`, ...headers } = {}) => worker.fetch(new Request(`https://m.example${path}`, { headers: { upgrade: "websocket", ...headers } }), env);
  const joins = async (env, headers) => {
    const { webSocket } = await ask(env, headers);
    const { object, state } = env.ROOMS.all.get(room);
    return { ...webSocket, page: webSocket, say: (value) => object.webSocketMessage(webSocket.own, typeof value === "string" && value !== "ice" ? value : JSON.stringify(value)), leave: () => state.sockets.delete(webSocket.own) };
  };

  describe("the worker for Cloudflare", () => {
    it("carries messages as the other one does", async () => {
      const env = cloudflare();
      const a = await joins(env);
      const b = await joins(env);
      await a.say(["host", "hello"]);
      assert.deepEqual([a.page.got, b.page.got], [["joined"], [["host", "hello"]]]);
    });

    it("lets in only pages of its list, a few at once, and WebSockets", async () => {
      const env = cloudflare({ PAGES: "https://a.example, https://b.example" });
      assert.equal((await ask(env)).status, 403);
      assert.equal((await ask(env, { origin: "https://c.example" })).status, 403);
      for (const origin of ["https://b.example", "https://m.example"]) assert.ok((await ask(env, { origin })).webSocket, origin);
      assert.equal((await ask(cloudflare(), { path: "/" })).status, 404);
      assert.equal((await ask(cloudflare(), { upgrade: "" })).status, 426);
      assert.equal((await ask(cloudflare({ JOINS: { limit: async ({ key }) => ({ success: key !== "192.0.2.1" }) } }), { "cf-connecting-ip": "192.0.2.1" })).status, 429);
      const full = cloudflare();
      for (let i = 0; i < 6; i++) await joins(full);
      assert.equal((await ask(full)).status, 503);
    });

    it("closes on whoever says too much or nonsense", async () => {
      const env = cloudflare();
      const [long, wrong, often] = [await joins(env), await joins(env), await joins(env)];
      await long.say(`["a", "${"x".repeat(40_000)}"]`);
      await wrong.say("{");
      for (let i = 0; i < 501; i++) await often.say(["a", "b"]);
      assert.deepEqual([long.page.closed, wrong.page.closed, often.page.closed], [1008, 1003, 1008]);
    });

    it("gives two players the relay with the key, at most three times each, and counts the day", async () => {
      const asked = [];
      const { fetch } = globalThis;
      globalThis.fetch = async (url, options) => {
        asked.push([url, options.headers.authorization, options.body]);
        return Response.json({ iceServers: [{ urls: ["turn:t.example"], username: "u", credential: "c" }] }, { status: 201 });
      };
      try {
        const none = cloudflare();
        await joins(none);
        const without = await joins(none);
        await without.say("ice");
        assert.deepEqual(without.page.got, [{ ice: [{ urls: "stun:stun.cloudflare.com:3478" }] }]);

        const env = cloudflare({ TURN_KEY_ID: "id", TURN_KEY_API_TOKEN: "token", PASSES_PER_DAY: "4" });
        const [a, b] = [await joins(env), await joins(env)];
        for (let i = 0; i < 4; i++) await a.say("ice");
        const [, ...answers] = a.page.got;
        assert.deepEqual(answers.map((answer) => Object.keys(answer)[0]), ["ice", "ice", "ice", "error"]);
        assert.deepEqual(asked[0], ["https://rtc.live.cloudflare.com/v1/turn/keys/id/credentials/generate-ice-servers", "Bearer token", "{\"ttl\":21600}"]);
        await b.say("ice");
        await b.say("ice");
        assert.deepEqual([Object.keys(b.page.got[0])[0], b.page.got[1].error, asked.length], ["ice", "Too many games today. Try again tomorrow", 4]);
      } finally {
        globalThis.fetch = fetch;
      }
    });
  });
}
