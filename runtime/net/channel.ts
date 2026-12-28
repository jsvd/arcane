/** Ways for pages to reach each other before, or in place of, a direct connection. */

/**
 * Everybody who is in the same room hears everybody else. Messages can get lost. Each has a `slot`, and a new one in a slot
 * may take the place of an older one that has not been sent yet. So a slot is for what is true now, and not for a list.
 */
export type Channel = {
  post(slot: string, text: string): void;
  close(): void;
  /** Messages arrive, and whoever comes later hears the last one of each slot. So nothing has to be said again. */
  readonly steady?: true;
  /** Servers for a connection of their own, for players who have found each other. A channel that has this only introduces them. */
  ice?(): Promise<readonly IceServer[]>;
};
/** As for `RTCPeerConnection`. */
export type IceServer = Readonly<{ urls: string | readonly string[]; username?: string; credential?: string }>;
export type Heard = (slot: string, text: string) => void;
/** Join a room. Rejects if this page cannot. */
export type JoinRoom = (room: string, heard: Heard) => Promise<Channel>;

/** Between windows of one browser. To try a game alone. A tab behind another one stands still, so use two windows. */
export const tabs: JoinRoom = async (room, heard) => {
  type Tabs = { postMessage(value: unknown): void; onmessage: ((event: { data: [string, string] }) => void) | null; close(): void };
  const { BroadcastChannel } = globalThis as unknown as { BroadcastChannel?: new (name: string) => Tabs };
  if (!BroadcastChannel) throw new Error("This browser cannot reach its other tabs");
  const channel = new BroadcastChannel(`arcane ${room}`);
  channel.onmessage = ({ data: [slot, text] }) => heard(slot, text);
  return { post: (slot, text) => channel.postMessage([slot, text]), close: () => channel.close() };
};

/** The part of the capability `room` of a page on claude.ai that this uses. */
type ClaudeRoom = {
  join(name: string): Promise<{
    presence(patch: Record<string, string | null>): Promise<void>;
    onPeers(handler: (change: { joined: readonly Peer[]; updated: readonly Peer[] }) => void, failed?: (error: { message: string }) => void): () => void;
    leave(): Promise<void>;
  }>;
};
type Peer = Readonly<{ peer: string; sameTab: boolean; presence: Readonly<Record<string, unknown>> }>;

/**
 * For a game that is an artifact on claude.ai and declares the capability `room`. Only people who are signed in and may open the
 * page are there. A message can have about 4,000 letters, with those in all other slots.
 */
export const claudeRoom: JoinRoom = async (room, heard) => {
  const { claude } = globalThis as unknown as { claude?: { use(name: "room"): Promise<ClaudeRoom | null> } };
  const all = await claude?.use("room");
  if (!all) throw new Error("This page has no room. It has to be an artifact that declares it, and you have to be signed in");
  const own = await all.join(room);
  const last = new Map<string, unknown>();
  const stop = own.onPeers(({ joined, updated }) => {
    for (const { peer, sameTab, presence } of [...joined, ...updated]) {
      if (sameTab) continue;
      for (const [slot, text] of Object.entries(presence)) {
        // Everything of a peer comes again when one slot changes
        if (typeof text !== "string" || last.get(`${peer} ${slot}`) === text) continue;
        last.set(`${peer} ${slot}`, text);
        heard(slot, text);
      }
    }
  });
  return {
    post: (slot, text) => { own.presence({ [slot]: text }).catch(() => {}); }, // Too long, or gone. The next one may work
    close: () => {
      stop();
      own.leave().catch(() => {});
    },
  };
};

/**
 * Over a meeting point on the internet: `templates/meeting` of the engine on an account of your own, or `scripts/net/meeting.mjs`
 * on this computer. It only introduces the two, and then the game goes over its relay.
 *
 * @param address - Such as `"https://meeting.my-name.workers.dev"`.
 */
export function meetingPoint(address: string): JoinRoom {
  type Socket = { readyState: number; send(text: string): void; close(): void; onopen: () => void; onclose: () => void; onmessage: (event: { data: unknown }) => void };
  const { WebSocket, setTimeout } = globalThis as unknown as { WebSocket: new (url: string) => Socket; setTimeout(run: () => void, ms: number): void };
  const url = address.replace(/\/$/, "").replace(/^http/, "ws");
  return (room, heard) => new Promise((done, failed) => {
    /** What is true now, for whoever comes later, and for when the connection was gone for a while. */
    const slots = new Map<string, string>();
    const asked = new Set<{ done(servers: readonly IceServer[]): void; failed(error: Error): void }>();
    let socket: Socket;
    let isOpen = true;
    let [joined, wait] = [false, 500];
    const send = (value: unknown) => { if (socket.readyState === 1) socket.send(JSON.stringify(value)); };
    const sayAll = () => { for (const [slot, text] of slots) send([slot, text]); };

    const channel: Channel = {
      steady: true,
      post(slot, text) {
        slots.set(slot, text);
        send([slot, text]);
      },
      ice: () => new Promise((done, failed) => {
        asked.add({ done, failed });
        send("ice");
      }),
      close() {
        isOpen = false;
        socket.close();
      },
    };

    const connect = () => {
      socket = new WebSocket(`${url}/${room}`);
      socket.onopen = () => {
        wait = 500;
        if (joined) {
          sayAll();
          if (asked.size) send("ice");
        }
        joined = true;
        done(channel);
      };
      socket.onmessage = ({ data }) => {
        if (!isOpen || typeof data !== "string") return;
        let said: unknown;
        try {
          said = JSON.parse(data);
        } catch {
          return;
        }
        if (said === "joined") return sayAll();
        if (Array.isArray(said) && typeof said[0] === "string" && typeof said[1] === "string") return heard(said[0], said[1]);
        const { ice, error } = (said ?? {}) as { ice?: unknown; error?: unknown };
        for (const one of asked) {
          if (Array.isArray(ice)) one.done(ice as IceServer[]);
          else if (typeof error === "string") one.failed(new Error(error));
        }
        asked.clear();
      };
      // A phone that slept, or another network. Before the first time, it is the wrong address or a page that may not
      socket.onclose = () => {
        if (!joined) return failed(new Error(`Nobody answers at ${address}`));
        if (isOpen) setTimeout(() => { if (isOpen) connect(); }, wait = Math.min(wait * 2, 15_000));
      };
    };
    connect();
  });
}

/**
 * Whatever fits the page: the room of an artifact on claude.ai, other windows of this browser on localhost, and everywhere else a
 * meeting point.
 *
 * @param address - The meeting point. Default: the address of the page, for a game that lies on its meeting point.
 */
export function anywhere(address?: string): JoinRoom {
  return (room, heard) => {
    const { claude, location } = globalThis as unknown as { claude?: { use?: unknown }; location: { hostname: string; origin: string } };
    const join = claude?.use ? claudeRoom
      : /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? tabs
      : meetingPoint(address ?? location.origin);
    return join(room, heard);
  };
}
