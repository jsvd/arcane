// Node 24. A meeting point on this computer, to try a game for two. It speaks as templates/meeting/worker.js does, which is
// the one for the internet, and scripts/meeting.test.mjs compares them.
//
//   node scripts/net/meeting.mjs [port]
//
// Everything is in memory. It limits nothing, so keep it at home.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const LARGEST = 32 * 1024;

/** @param ice - What it answers to "ice". Without servers, only computers in one network find each other. */
export function meeting({ ice = { ice: [] } } = {}) {
  const rooms = new Map();
  const server = createServer((_, response) => response.writeHead(404).end());
  server.on("upgrade", (request, socket) => {
    const name = /^\/([0-9a-f]{32})$/.exec(request.url)?.[1];
    if (!name) return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const room = rooms.get(name) ?? new Set();
    rooms.set(name, room);
    const say = (value) => socket.write(frame(1, Buffer.from(JSON.stringify(value))));
    for (const other of room) other("joined");
    room.add(say);
    socket.on("error", () => {}).on("close", () => {
      room.delete(say);
      if (!room.size) rooms.delete(name);
    });
    let rest = Buffer.alloc(0);
    socket.on("data", (data) => {
      rest = Buffer.concat([rest, data]);
      for (let next; (next = readFrame(rest)); rest = rest.subarray(next.end)) {
        if (next.kind === 8 || next.end > LARGEST) return socket.end(frame(8, Buffer.alloc(0)));
        if (next.kind === 9) socket.write(frame(10, next.data));
        if (next.kind !== 1) continue;
        const message = JSON.parse(next.data.toString());
        if (message === "ice") say(room.size > 1 ? ice : { error: "There is no relay for a room with nobody else in it" });
        else for (const other of room) if (other !== say) other(message);
      }
    });
  });
  return server;
}

/** A WebSocket message to a browser, in one piece. */
function frame(kind, data) {
  const long = data.length > 125;
  const head = Buffer.from([0x80 | kind, long ? 126 : data.length, ...(long ? [data.length >> 8, data.length & 255] : [])]);
  if (data.length > 65535) throw new Error("Too long for this meeting point");
  return Buffer.concat([head, data]);
}

/** One from a browser, which always covers it with a mask. Null while it is not all there. */
function readFrame(bytes) {
  if (bytes.length < 2) return null;
  let [size, at] = [bytes[1] & 127, 2];
  if (size === 126) [size, at] = [bytes.length < 4 ? Infinity : bytes.readUInt16BE(2), 4];
  else if (size === 127) return { kind: 8, end: Infinity };
  if (bytes.length < at + 4 + size) return null;
  const mask = bytes.subarray(at, at + 4);
  return { kind: bytes[0] & 15, data: Buffer.from(bytes.subarray(at + 4, at + 4 + size).map((byte, i) => byte ^ mask[i & 3])), end: at + 4 + size };
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 8787);
  meeting().listen(port, () => console.log(`Meeting point on ws://localhost:${port}`));
}
