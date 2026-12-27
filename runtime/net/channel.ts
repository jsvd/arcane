/** Ways for pages to reach each other before, or in place of, a direct connection. */

/**
 * Everybody who is in the same room hears everybody else. Messages can get lost. Each has a `slot`, and a new one in a slot
 * may take the place of an older one that has not been sent yet. So a slot is for what is true now, and not for a list.
 */
export type Channel = {
  post(slot: string, text: string): void;
  close(): void;
};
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
 * Over a meeting point of your own: `scripts/net/meeting.mjs`, or anything that answers as it does. It is slow, and only for
 * finding each other. See `direct` in peer.ts.
 */
export function meetingPoint(address: string): JoinRoom {
  type Answer = { ok: boolean; status: number; json(): Promise<{ next: number; messages: [string, string, string][] }> };
  const { fetch, setTimeout } = globalThis as unknown as {
    fetch(url: string, options?: { method?: string; body?: string }): Promise<Answer>;
    setTimeout(run: () => void, ms: number): void;
  };
  return async (room, heard) => {
    const url = `${address.replace(/\/$/, "")}/${room}`;
    const me = Math.random().toString(36).slice(2);
    let open = true;
    const first = await fetch(`${url}?after=now`);
    if (!first.ok) throw new Error(`The meeting point answered ${first.status}`);
    let { next } = await first.json();
    void (async () => {
      while (open) {
        try {
          const answer = await (await fetch(`${url}?after=${next}`)).json(); // Waits until there is something
          next = answer.next;
          for (const [from, slot, text] of answer.messages) if (open && from !== me) heard(slot, text);
        } catch {
          await new Promise<void>((done) => setTimeout(done, 1000));
        }
      }
    })();
    return {
      post: (slot, text) => { fetch(url, { method: "POST", body: JSON.stringify([me, slot, text]) }).catch(() => {}); },
      close: () => { open = false; },
    };
  };
}
