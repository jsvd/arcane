// Arcane Engine — Multiplayer Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/net

declare module "@arcane/runtime/net" {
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
  export type IceServer = Readonly<{
      urls: string | readonly string[];
      username?: string;
      credential?: string;
  }>;
  export type Heard = (slot: string, text: string) => void;
  /** Join a room. Rejects if this page cannot. */
  export type JoinRoom = (room: string, heard: Heard) => Promise<Channel>;
  /** Between windows of one browser. To try a game alone. A tab behind another one stands still, so use two windows. */
  export declare const tabs: JoinRoom;
  /**
   * For a game that is an artifact on claude.ai and declares the capability `room`. Only people who are signed in and may open the
   * page are there. A message can have about 4,000 letters, with those in all other slots.
   */
  export declare const claudeRoom: JoinRoom;
  /**
   * Over a meeting point on the internet: `templates/meeting` of the engine on an account of your own, or `scripts/net/meeting.mjs`
   * on this computer. It only introduces the two, and then the game goes over its relay.
   *
   * @param address - Such as `"https://meeting.my-name.workers.dev"`.
   */
  export declare function meetingPoint(address: string): JoinRoom;
  /**
   * Whatever fits the page: the room of an artifact on claude.ai, other windows of this browser on localhost, and everywhere else a
   * meeting point.
   *
   * @param address - The meeting point. Default: the address of the page, for a game that lies on its meeting point.
   */
  export declare function anywhere(address?: string): JoinRoom;

  /** What a link of a lobby holds, and how messages are closed so that only those with the link and the code can read them. */
  /** A name for a lobby that nobody can guess: 26 letters out of 31, more than 128 bits. */
  export declare function makeSecret(): string;
  /** Four digits, to tell a friend in another way than the link. */
  export declare function makeCode(): string;
  /** The address that opens a lobby. A browser does not send what is after `#` to the server of the page. */
  export declare function linkTo(address: string, secret: string): string;
  /** The secret in an address or after its `#`. Null if there is none. */
  export declare function secretIn(address: string): string | null;
  /** Closes and opens messages. */
  export type Seal = Readonly<{
      close(value: unknown): Promise<string>;
      /** Null if somebody else closed it, or if it was changed. */
      open(text: string): Promise<unknown>;
  }>;
  /** What a meeting point is told, from which nobody can find the secret. */
  export declare function roomOf(secret: string): Promise<string>;
  export declare function createSeal(secret: string, code?: string): Promise<Seal>;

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
      open(setup: Setup, options?: {
          code?: boolean;
      }): void;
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
  /** A game for two players on two computers, from the link to the end. Call `frame` in each frame. */
  export declare function createOnline<S, I, Setup>(options: OnlineOptions<S, I, Setup>): Online<S, I, Setup>;

  /** What the panel says. */
  export type PanelTexts = Readonly<{
      invite: string;
      sendLink: string;
      copy: string;
      copied: string;
      share: string;
      tellCode: string;
      waiting: string;
      joining: string;
      enterCode: string;
      go: string;
      triesLeft: (tries: number) => string;
      cancel: string;
      again: string;
      ended: Readonly<Record<OnlineEnd, string>>;
  }>;
  export declare const ENGLISH: PanelTexts;
  export declare const PORTUGUESE: PanelTexts;
  /**
   * A panel over the game for everything before and after it: opening a lobby, sending the link, the code, and what went wrong.
   * It is made of real buttons and fields, because only those can copy a link or bring up the keyboard of a phone. If the page was
   * opened with the link of a lobby, it goes there at once. On a phone, opening a lobby brings up the list of apps to send the link with.
   *
   * @param options.setup - Asked when somebody opens a lobby: what the game begins with, such as a level and a seed.
   * @param options.address - The address that friends open. Default: that of this page. A page inside of another one, as on claude.ai,
   *   does not know its own.
   * @param options.code - The lobby asks for a code of four digits too, which the host tells in another way than the link. Default: false.
   * @returns `update`, to call in every frame, and `remove`.
   */
  export declare function lobbyPanel<S, I, Setup>(online: Online<S, I, Setup>, options: Readonly<{
      setup: () => Setup;
      address?: string;
      code?: boolean;
      texts?: PanelTexts;
  }>): {
      update(): void;
      remove(): void;
  };

  /** A connection between two browsers, over WebRTC. It needs a channel to find the other one. */
  export type Direct = Readonly<{
      /**
       * Everything goes over the relay of the meeting point, so that no player learns the internet address of the other one, and it
       * works in networks that let nothing else through. False connects the two computers with each other where that is possible.
       * It is a little faster, and each learns the address of the other. Default: true.
       */
      relay?: boolean;
      /** Servers of your own, as for `RTCPeerConnection`. Default: those of the meeting point. */
      iceServers?: readonly IceServer[];
  }>;
  export type Peer = {
      readonly ready: boolean;
      readonly broken: boolean;
      /** What the other one said through the channel. Only the first time counts. */
      hear(description: unknown): void;
      /** May get lost, and may overtake another one. */
      send(text: string): void;
      /** Arrives. */
      sendWhole(text: string): void;
      close(): void;
  };
  /**
   * @param first - One of the two has to begin.
   * @param say - Called once with something for the other side.
   */
  export declare function connect({ relay, iceServers }: Direct, first: boolean, say: (description: unknown) => void, heard: (text: string) => void): Peer;

  /**
   * One game on several computers. Each runs the same rules, and only what the players press goes over the wire.
   *
   * Nobody waits for the others: what they press is guessed to be what they pressed last. When the truth arrives and was
   * something else, the game goes back to that tick and plays again from there, within one frame. This is called rollback.
   *
   * Nothing here knows how computers reach each other. See lobby.ts for that.
   */
  /** What goes over the wire. Plain JSON. */
  export type Packet<I> = Readonly<{
      /** The first tick of `inputs`. */
      from: number;
      /** What the sender presses, tick after tick. Those that the other one may not have yet are sent again in each packet. */
      inputs: readonly I[];
      /** The sender has all inputs of the receiver before this tick. */
      has: number;
      /** How many ticks the sender is ahead of the last input that it got. */
      lead: number;
      /** From the first player only: a tick that nobody can change any more, and a number for how the game was before it. */
      check?: readonly [tick: number, hash: number];
      /** From another player: the game was different before this tick. */
      differs?: number;
  }>;
  /** The game of the first player, for somebody whose own one went another way. */
  export type Correction<S> = Readonly<{
      tick: number;
      state: S;
  }>;
  export type SessionOptions<S, I> = Readonly<{
      /** The rules for one tick. They may change `state`, or return another one. Everything that they need has to be in it. */
      step: (state: S, inputs: readonly I[], tick: number) => S | void;
      /** The same for all players. */
      start: S;
      players: number;
      /** Which player sits here, from 0. The game of player 0 is right if two are different. */
      me: number;
      /** What a player presses who does nothing. */
      idle: I;
      /** What somebody probably presses after `last`. Default: the same. Leave out what lasts one tick only, such as a jump. */
      guess?: (last: I) => I;
      /** How many ticks later a press counts, also here. Hides a part of the way. Default: 2. */
      delay?: number;
      /** How many ticks the game goes on without news from the others, before it waits. Default: 12. */
      patience?: number;
      /** Ticks between two checks whether all games are the same. Default: 60. */
      checkEvery?: number;
      /** Default: a copy by JSON. The state of the rules has to survive that. */
      copy?: (state: S) => S;
  }>;
  export type SessionStats = Readonly<{
      /** How often a guess was wrong. */
      rollbacks: number;
      /** Ticks that were played again. */
      replayed: number;
      /** Frames in which the game stood still, because the others were too far behind. */
      waited: number;
      /** How often this game was different from that of the first player, and was corrected. */
      corrected: number;
  }>;
  export type Session<S, I> = {
      /** Now, with guesses. Draw this, and do not change it. */
      readonly state: S;
      /** The tick that comes next. */
      readonly tick: number;
      /** All inputs before this tick are known, so nothing before it will change. */
      readonly settled: number;
      readonly stats: SessionStats;
      /** Play one tick with what is pressed here. False if the game waits for the others. Call it at the tick rate of the rules. */
      advance(input: I): boolean;
      /** What to send to this player now. Call it often, at least 20 times a second. Lost packets do no harm. */
      packet(to: number): Packet<I>;
      /** A packet arrived. It may be late, double or out of order. Packets that make no sense are left out. */
      receive(from: number, packet: unknown): void;
      /** For player 0: what to send to a player who said that the game was different. It has to arrive as a whole. Null if nobody did. */
      correction(to: number): Correction<S> | null;
      /** The answer of player 0. */
      correct(correction: Correction<S>): void;
      /** Somebody has gone, and presses nothing from here on. With two players only: more would have to agree on the tick. */
      drop(player: number): void;
  };
  /** Start a game that several computers play together. */
  export declare function createSession<S, I>(options: SessionOptions<S, I>): Session<S, I>;

}
