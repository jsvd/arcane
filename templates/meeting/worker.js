// A meeting point on Cloudflare, for games made with Arcane that two people play over the internet. README.md says how to
// put it there. It carries a few short messages until the two browsers have found each other, and gives them a relay.
//
// It cannot read the messages: the game closes them with the secret in the link. It keeps nothing.
//
//   wss://<this worker>/<32 hex digits>
//     to it:    ["slot", "text"], for everybody else in the room      "ice", to ask for the relay
//     from it:  ["slot", "text"]      "joined", when somebody came      { "ice": [...] }      { "error": "..." }
const LARGEST = 32 * 1024, PLACES = 6, MESSAGES = 500, PASSES = 3;
/** Seconds that a pass for the relay is good for. A game that is longer than this breaks off. */
const PASS = 6 * 3600;

export default {
  async fetch(request, env) {
    const { pathname, origin: own } = new URL(request.url);
    const name = /^\/([0-9a-f]{32})$/.exec(pathname)?.[1];
    if (!name) return new Response("A meeting point for games. There is nothing to see here.\n", { status: 404 });
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("This needs a WebSocket.\n", { status: 426 });
    // A browser always says which page asks. Without a list, every page may. A game that lies here with it always may
    const pages = (env.PAGES ?? "").split(/[\s,]+/).filter(Boolean);
    if (pages.length && ![own, ...pages].includes(request.headers.get("origin"))) return new Response("This page may not use this meeting point.\n", { status: 403 });
    const who = request.headers.get("cf-connecting-ip") ?? "";
    if (env.JOINS && !(await env.JOINS.limit({ key: who })).success) return new Response("Too many at once.\n", { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request);
  },
};

/** One lobby. It sleeps while nobody says anything, and that costs nothing. So what it knows is with its sockets. */
export class Room {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch() {
    const others = this.state.getWebSockets();
    if (others.length >= PLACES) return new Response("This room is full.\n", { status: 503 });
    const [page, own] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(own);
    own.serializeAttachment({ messages: 0, passes: 0 });
    for (const other of others) say(other, "joined");
    return new Response(null, { status: 101, webSocket: page });
  }

  async webSocketMessage(socket, text) {
    const used = socket.deserializeAttachment();
    if (typeof text !== "string" || text.length > LARGEST || ++used.messages > MESSAGES) return socket.close(1008, "too much");
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return socket.close(1003, "not JSON");
    }
    if (message === "ice") {
      // Only for two who have met, and not again and again
      const may = ++used.passes <= PASSES && this.state.getWebSockets().length > 1;
      socket.serializeAttachment(used);
      return say(socket, may ? await relay(this.env) : { error: "There is no relay for a room with nobody else in it" });
    }
    socket.serializeAttachment(used);
    if (!Array.isArray(message) || message.length !== 2 || !message.every((part) => typeof part === "string")) return socket.close(1003, "no message");
    for (const other of this.state.getWebSockets()) if (other !== socket) say(other, message);
  }

  webSocketClose(socket) {
    socket.close();
  }
}

/** Counts the passes of a day for the whole meeting point, so that nobody can use up the relay. */
export class Day {
  constructor(state) {
    this.state = state;
  }

  async fetch() {
    const today = new Date().toISOString().slice(0, 10);
    const { day, passes } = (await this.state.storage.get("day")) ?? {};
    const count = (day === today ? passes : 0) + 1;
    await this.state.storage.put("day", { day: today, passes: count });
    return Response.json(count);
  }
}

function say(socket, value) {
  try {
    socket.send(JSON.stringify(value));
  } catch { /* It has just gone */ }
}

/** @returns `{ ice }` as for RTCPeerConnection, or `{ error }` for the player. */
async function relay({ TURN_KEY_ID, TURN_KEY_API_TOKEN, TURN_API = "https://rtc.live.cloudflare.com", PASSES_PER_DAY = 1000, DAYS }) {
  // Without a key there is no relay. This one is free, and enough for games with relay: false
  if (!TURN_KEY_ID || !TURN_KEY_API_TOKEN) return { ice: [{ urls: "stun:stun.cloudflare.com:3478" }] };
  const today = await (await DAYS.get(DAYS.idFromName("all")).fetch("https://day")).json();
  if (today > Number(PASSES_PER_DAY)) return { error: "Too many games today. Try again tomorrow" };
  const answer = await fetch(`${TURN_API}/v1/turn/keys/${TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: "POST", headers: { authorization: `Bearer ${TURN_KEY_API_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ ttl: PASS }),
  });
  if (!answer.ok) {
    console.error(`The relay answered ${answer.status}: ${await answer.text()}`);
    return { error: `The relay did not answer (${answer.status})` };
  }
  return { ice: (await answer.json()).iceServers };
}
