import { anywhere } from "./channel.ts";
import type { Channel, JoinRoom } from "./channel.ts";
import { createSeal, makeCode, makeSecret, roomOf } from "./key.ts";
import type { Seal } from "./key.ts";
import { connect } from "./peer.ts";
import type { Direct, Peer } from "./peer.ts";
import { createSession } from "./session.ts";
import type { Correction, Session, SessionOptions } from "./session.ts";

/**
 * - `off`: nothing yet, or after leave()
 * - `waiting`: the lobby is open. Send the link
 * - `joining`: looking for the lobby of the link
 * - `code`: the lobby asks for its code. Answer with tell()
 * - `playing`
 * - `ended`: `why` says how
 */
export type OnlinePhase = "off" | "waiting" | "joining" | "code" | "playing" | "ended";
/**
 * - `code`: five wrong codes. The host has to open a new lobby
 * - `full`: somebody else was faster
 * - `silent`: no answer. The host has closed the page, or the link is old
 * - `gone`: the other player has left, or the connection broke
 * - `failed`: this page cannot reach others. `error` says more
 */
export type OnlineEnd = "code" | "full" | "silent" | "gone" | "failed";

export type OnlineOptions<S, I, Setup> = Readonly<{
  rules: Omit<SessionOptions<S, I>, "start" | "players" | "me"> & Readonly<{
    /** The game at the first tick. `setup` is what the host chose, such as a level and the seed for chance. */
    start: (setup: Setup) => S;
    /** Ticks in a second. Default: 60. */
    tickRate?: number;
  }>;
  /** How pages find each other. Default: `anywhere()`, which is right for a game that lies on its meeting point. */
  through?: JoinRoom;
  /**
   * The connection of their own, on which the two go on after a meeting point. Default: over its relay. A room or windows of one
   * browser carry the game themselves, and leave this out.
   */
  direct?: Direct;
}>;

export type Online<S, I, Setup> = {
  readonly phase: OnlinePhase;
  readonly why: OnlineEnd | null;
  readonly error: string | null;
  /** For the host: what the link of the lobby has to hold. See linkTo(). */
  readonly secret: string | null;
  /** For the host: the code that the lobby asks for. Null without one. */
  readonly code: string | null;
  /** How many wrong codes are left, for who was asked for it. */
  readonly tries: number;
  /** The game, while playing and afterwards. `me` is 0 for the host and 1 for the guest. */
  readonly session: Session<S, I> | null;
  readonly me: number;
  /** Open a lobby as the host. With `code`, the link alone is not enough. */
  open(setup: Setup, options?: { code?: boolean }): void;
  /** Go into the lobby of a link. See secretIn(). */
  enter(secret: string): void;
  /** The code that the host told. */
  tell(code: string): void;
  /**
   * Call this in every frame, also in a lobby. `press` is asked once for each tick, so give out a key press only once.
   * @returns How many ticks were played.
   */
  frame(dt: number, press: () => I): number;
  leave(): void;
};

/** What the two tell each other in the lobby, again and again, because messages get lost. */
type HostSays = Readonly<{ host: string; asks: boolean; guest?: string; setup?: string; refused?: Readonly<Record<string, readonly [string, number]>> }>;
type GuestSays = Readonly<{ guest: string; proof?: string }>;

const TRIES = 5;
/** Seconds without a word before the other one counts as gone. */
const PATIENCE = 15;
/** Seconds before a guest gives up on a lobby. A host who sends the link from a phone has another app open, and the page sleeps. */
const LOBBY_PATIENCE = 120;

/** A game for two players on two computers, from the link to the end. Call `frame` in each frame. */
export function createOnline<S, I, Setup>(options: OnlineOptions<S, I, Setup>): Online<S, I, Setup> {
  const { rules, through = anywhere(), direct = {} } = options;
  const { start, tickRate = 60, ...rest } = rules;
  const now = { phase: "off" as OnlinePhase, why: null as OnlineEnd | null, error: null as string | null, secret: null as string | null, code: null as string | null, tries: TRIES };
  let session: Session<S, I> | null = null;
  let me = 0;
  let setup: Setup;
  let channel: Channel | null = null;
  let peer: Peer | null = null;
  /** The channel only introduces the two, and the game needs a connection of its own. */
  let introduces = false;
  /** What the other one said for the connection, which can be before this page has the servers for it. */
  let found: unknown;
  /** For everybody with the link, and for those who know the code too. */
  let outer: Seal | null = null;
  let inner: Seal | null = null;
  let id = "";
  let other: string | null = null;
  let refused: Record<string, readonly [string, number]> = {};
  /** For the host: those that it has seen, because a guest says the same one again and again. */
  let proofs = new Set<string>();
  /** For a guest: that it knows the code. */
  let proof: string | undefined;
  let hostSaid: HostSays | null = null;
  /** Changes with each lobby, so that late answers for an old one are left out. */
  let turn = 0;
  let quiet = 0;
  let sinceWord = 0;
  let sincePacket = 0;
  let due = 0;

  function end(why: OnlineEnd, error?: unknown): void {
    now.phase = "ended";
    now.why = why;
    now.error = error === undefined ? null : String((error as Error).message ?? error);
    close();
  }
  function close(): void {
    turn++;
    channel?.close();
    peer?.close();
    channel = peer = null;
    found = undefined;
  }

  function begin(phase: OnlinePhase, secret: string, code: string | null): void {
    close();
    Object.assign(now, { phase, why: null, error: null, secret, code, tries: TRIES });
    session = null;
    other = hostSaid = null;
    refused = {};
    proofs = new Set();
    proof = undefined;
    id = makeSecret().slice(0, 10);
    quiet = due = 0;
    sinceWord = Infinity;
    const mine = turn;
    void (async () => {
      const seals = await Promise.all([createSeal(secret), code === null ? null : createSeal(secret, code)]);
      const joined = await through(await roomOf(secret), (slot, text) => { if (mine === turn) void hear(slot, text, mine); });
      if (mine !== turn) return joined.close();
      outer = seals[0];
      // A guest learns only later whether there is a code
      inner = seals[1] ?? seals[0];
      channel = joined;
      introduces = !!(joined.ice || direct.iceServers);
    })().catch((error) => { if (mine === turn) end("failed", error); });
  }

  async function hear(slot: string, text: string, mine: number): Promise<void> {
    const seal = slot === "host" || slot === "guest" ? outer : inner;
    const said = await seal?.open(text) as Record<string, unknown> | null | undefined;
    if (mine !== turn || typeof said !== "object" || !said) return;
    if (slot === "guest" && me === 0) await hearGuest(said as GuestSays, mine);
    else if (slot === "host" && me === 1) await hearHost(said as HostSays, mine);
    else if (slot === `to-${id}` || slot === `fix-${id}`) hearGame(said);
    else if (slot === `find-${id}`) {
      quiet = 0;
      found = said;
      peer?.hear(said);
    }
  }

  // --- The lobby ---

  async function hearGuest({ guest, proof }: GuestSays, mine: number): Promise<void> {
    if (typeof guest !== "string") return;
    if (other) {
      if (guest === other) quiet = 0;
      else if (!refused[guest]) {
        refused[guest] = ["full", 0];
        sinceWord = Infinity;
      }
      return;
    }
    if (now.code !== null) {
      if (typeof proof !== "string" || proofs.has(proof)) return;
      proofs.add(proof);
      const { guest: proven, host } = ((await inner!.open(proof)) ?? {}) as { guest?: string; host?: string };
      if (mine !== turn || other) return;
      if (proven !== guest || host !== id) {
        now.tries--;
        refused[guest] = ["code", now.tries];
        sinceWord = Infinity;
        return;
      }
    }
    other = guest;
    quiet = 0;
    sinceWord = Infinity;
    play();
  }

  async function hearHost(said: HostSays, mine: number): Promise<void> {
    if (hostSaid && hostSaid.host !== said.host) return;
    hostSaid = said;
    quiet = 0;
    const [why, tries] = said.refused?.[id] ?? [];
    if (why === "full" || (said.guest && said.guest !== id)) return end("full");
    if (why === "code" && tries !== now.tries) {
      now.tries = tries!;
      now.code = null;
      proof = undefined;
      if (!tries) return end("code");
      now.phase = "code";
    }
    if (said.asks && now.code === null && !proof && now.phase === "joining") now.phase = "code";
    if (said.guest === id && said.setup && !session) {
      const opened = await inner!.open(said.setup) as { setup: Setup } | null;
      if (mine !== turn || !opened || session) return;
      setup = opened.setup;
      other = said.host;
      play();
    }
  }

  async function speak(mine: number): Promise<void> {
    if (me === 0) {
      const said: HostSays = {
        host: id, asks: now.code !== null, refused,
        ...(other && { guest: other, setup: await inner!.close({ setup }) }),
      };
      const text = await outer!.close(said);
      if (mine === turn) channel?.post("host", text);
      if (now.tries <= 0 && !other && mine === turn) end("code");
      return;
    }
    const text = await outer!.close({ guest: id, ...(proof && { proof }) } satisfies GuestSays);
    if (mine === turn) channel?.post("guest", text);
  }

  // --- The game ---

  function play(): void {
    now.phase = "playing";
    due = sincePacket = 0;
    session = createSession({ ...rest, start: start(setup), players: 2, me });
    const mine = turn;
    if (introduces) findOther(mine).catch((error) => { if (mine === turn) end("failed", error); });
  }

  async function findOther(mine: number): Promise<void> {
    const to = other;
    const iceServers = direct.iceServers ?? await channel?.ice?.();
    if (mine !== turn) return;
    peer = connect({ ...direct, iceServers }, me === 0, (description) => {
      const mine = turn;
      void inner!.close(description).then((text) => { if (mine === turn) channel?.post(`find-${to}`, text); });
    }, (text) => {
      // Nobody else can send here, because the two found each other through closed messages
      try {
        hearGame(JSON.parse(text));
      } catch { /* Not from this game */ }
    });
    if (found) peer.hear(found);
  }

  function hearGame(said: { packet?: unknown; correction?: unknown }): void {
    if (!session) return;
    quiet = 0;
    if (said.packet) session.receive(1 - me, said.packet);
    if (said.correction && typeof said.correction === "object") session.correct(said.correction as Correction<S>);
  }

  function tellGame(): void {
    const packet = { packet: session!.packet(1 - me) };
    const correction = session!.correction(1 - me);
    if (introduces) {
      if (!peer?.ready) return;
      peer.send(JSON.stringify(packet));
      if (correction) peer.sendWhole(JSON.stringify({ correction }));
      return;
    }
    const mine = turn;
    // Two messages, because a room can refuse one that is too long, and a large state must not hold up what is pressed
    const post = (slot: string, value: unknown) => { void inner!.close(value).then((text) => { if (mine === turn) channel?.post(`${slot}-${other}`, text); }); };
    post("to", packet);
    if (correction) post("fix", { correction });
  }

  return {
    get phase() { return now.phase; },
    get why() { return now.why; },
    get error() { return now.error; },
    get secret() { return now.secret; },
    get code() { return me === 0 ? now.code : null; },
    get tries() { return now.tries; },
    get session() { return session; },
    get me() { return me; },

    open(chosen, { code = false } = {}) {
      me = 0;
      setup = chosen;
      begin("waiting", makeSecret(), code ? makeCode() : null);
    },
    enter(secret) {
      me = 1;
      begin("joining", secret, null);
    },
    tell(code) {
      if (now.phase !== "code" || !now.secret) return;
      now.phase = "joining";
      now.code = code;
      const mine = turn;
      void (async () => {
        const seal = await createSeal(now.secret!, code);
        const text = await seal.close({ guest: id, host: hostSaid!.host });
        if (mine !== turn) return;
        inner = seal;
        proof = text;
        sinceWord = Infinity;
      })();
    },

    frame(dt, press) {
      if (now.phase === "off" || now.phase === "ended") return 0;
      if (peer?.broken) {
        end("gone");
        return 0;
      }
      if (channel) quiet += dt;
      if (now.phase !== "waiting" && quiet > (now.phase === "playing" ? PATIENCE : LOBBY_PATIENCE)) {
        end(now.phase === "playing" ? "gone" : "silent");
        return 0;
      }
      // In a game, the host still tells others that it is full, and a guest that it is there until the game reaches it
      sinceWord += dt;
      if (channel && sinceWord > (channel.steady ? 60 : session ? 2 : 0.5)) {
        sinceWord = 0;
        void speak(turn);
      }
      if (!session || (introduces && !peer?.ready)) return 0;
      due = Math.min(due + dt * tickRate, 5);
      let played = 0;
      for (; due >= 1; due--) if (session.advance(press())) played++;
      sincePacket += dt;
      if (channel && sincePacket >= (introduces ? 0 : 1 / 30)) {
        sincePacket = 0;
        tellGame();
      }
      return played;
    },

    leave() {
      close();
      now.phase = "off";
      session = null;
    },
  };
}
