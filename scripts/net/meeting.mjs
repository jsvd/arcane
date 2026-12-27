// Node 24. A meeting point: pages that know the name of a room leave messages there for each other. For finding each other
// before a direct connection. It cannot read the messages, because runtime/net/key.ts closes them.
//
//   node scripts/net/meeting.mjs [port]
//
//   POST /<room>             the body is a message
//   GET  /<room>?after=<n>   { next, messages }: those after number n. Waits up to 25 seconds for one. after=now: only `next`
//
// Everything is in memory. A room is gone ten minutes after its last message.
import { createServer } from "node:http";

const LARGEST = 64 * 1024, MOST = 200, ROOMS = 10_000, KEEP = 10 * 60_000, WAIT = 25_000;

export function meeting({ wait = WAIT } = {}) {
  const rooms = new Map();
  const open = (name) => {
    let room = rooms.get(name);
    if (!room && rooms.size < ROOMS) rooms.set(name, room = { first: 0, messages: [], waiting: new Set(), used: Date.now() });
    return room;
  };
  const clean = setInterval(() => {
    for (const [name, { used, waiting }] of rooms) if (!waiting.size && Date.now() - used > KEEP) rooms.delete(name);
  }, 60_000);
  clean.unref();

  const server = createServer(async (request, response) => {
    const answer = (status, value) => {
      response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    const { pathname, searchParams } = new URL(request.url, "http://meeting");
    const name = /^\/([0-9a-f]{32})$/.exec(pathname)?.[1];
    if (!name || !["GET", "POST"].includes(request.method)) return answer(404);
    const room = open(name);
    if (!room) return answer(503);

    if (request.method === "POST") {
      let body = "";
      for await (const part of request) {
        body += part;
        if (body.length > LARGEST) return answer(413);
      }
      let message;
      try {
        message = JSON.parse(body);
      } catch {
        return answer(400);
      }
      if (!Array.isArray(message) || message.length !== 3 || !message.every((part) => typeof part === "string")) return answer(400);
      room.used = Date.now();
      room.messages.push(message);
      if (room.messages.length > MOST) room.messages.shift(), room.first++;
      for (const tell of room.waiting) tell();
      return answer(200, {});
    }
    const last = () => room.first + room.messages.length;
    if (searchParams.get("after") === "now") return answer(200, { next: last(), messages: [] });
    const after = Number(searchParams.get("after"));
    if (!Number.isInteger(after)) return answer(400);
    if (after >= last()) {
      await new Promise((done) => {
        const tell = () => {
          clearTimeout(timer);
          room.waiting.delete(tell);
          done();
        };
        const timer = setTimeout(tell, wait);
        room.waiting.add(tell);
        response.on("close", tell);
      });
    }
    answer(200, { next: last(), messages: room.messages.slice(Math.max(0, after - room.first)) });
  });
  return server;
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8787);
  meeting().listen(port, () => console.log(`Meeting point on http://localhost:${port}`));
}
