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
export type Correction<S> = Readonly<{ tick: number; state: S }>;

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
export function createSession<S, I>(options: SessionOptions<S, I>): Session<S, I> {
  const { step, players, me, idle, guess = (last) => last, delay = 2, patience = 12, checkEvery = 60 } = options;
  const { copy = (state) => JSON.parse(JSON.stringify(state)) as S } = options;
  if (!(Number.isInteger(me) && me >= 0 && me < players)) throw new Error(`me must be a player from 0 to ${players - 1}, not ${me}`);

  let state = copy(options.start);
  let tick = 0;
  /** How the game was before each tick that can still change. */
  const before = new Map<number, S>();
  /** By player: what is known, by tick. The first `delay` ticks are idle for everybody. */
  const known = Array.from({ length: players }, () => Array.from({ length: delay }, () => idle));
  /** By player, what the ticks were played with. */
  const used = Array.from({ length: players }, () => [] as I[]);
  /** From which tick on a player is gone. */
  const goneFrom = Array.from({ length: players }, () => Infinity);
  /** By player: the first tick whose input of ours it does not have. */
  const theyHave = Array.from({ length: players }, () => delay);
  const theirLead = Array.from({ length: players }, () => 0);
  /** The first tick that was played with a wrong guess. */
  let wrong = Infinity;
  /** How the game was here before some ticks that nobody can change any more. */
  const hashes = new Map<number, number>();
  /** How it was for player 0, until it is compared. */
  let theirs: readonly [tick: number, hash: number] | undefined;
  let compared = 0;
  let differs: number | undefined;
  /** For player 0: the tick before which it was different for somebody, and the last one that was answered. */
  const asked = new Map<number, number>();
  const answered = new Map<number, number>();
  let sinceWait = 0;
  const stats = { rollbacks: 0, replayed: 0, waited: 0, corrected: 0 };

  const knownUntil = (player: number) => (goneFrom[player] < Infinity ? Infinity : known[player].length);
  const settled = () => Math.min(tick, ...known.map((_, player) => knownUntil(player)));

  function inputAt(player: number, at: number): I {
    if (at >= goneFrom[player]) return idle;
    const own = known[player];
    if (at < own.length) return own[at];
    return own.length ? guess(own[own.length - 1]) : idle;
  }

  function play(): void {
    before.set(tick, copy(state));
    const inputs = known.map((_, player) => {
      const input = inputAt(player, tick);
      used[player][tick] = input;
      return input;
    });
    state = step(state, inputs, tick) ?? state;
    tick++;
  }

  /** Go back to where a guess was wrong, and play again from there. */
  function repair(): void {
    if (wrong >= tick) {
      wrong = Infinity;
      return;
    }
    const now = tick;
    stats.rollbacks++;
    stats.replayed += now - wrong;
    state = copy(before.get(wrong)!);
    tick = wrong;
    wrong = Infinity;
    while (tick < now) play();
  }

  function check(): void {
    const safe = settled();
    for (const [at, was] of before) {
      if (at > safe) break;
      if (at > 0 && at % checkEvery === 0 && !hashes.has(at)) hashes.set(at, hash(was));
      if (at < safe - delay - 2) before.delete(at); // A correction goes back a bit further than what is settled
    }
    for (const at of hashes.keys()) if (at < safe - 20 * checkEvery) hashes.delete(at);
    const own = theirs && hashes.get(theirs[0]);
    if (own === undefined) return;
    differs = own === theirs![1] ? undefined : theirs![0];
    compared = theirs![0];
    theirs = undefined;
  }

  return {
    get state() { return state; },
    get tick() { return tick; },
    get settled() { return settled(); },
    get stats() { return { ...stats }; },

    advance(input) {
      repair();
      const others = known.map((_, player) => player).filter((player) => player !== me && goneFrom[player] === Infinity);
      const last = Math.min(...others.map((player) => known[player].length), Infinity);
      // Too far ahead of what is known. Or a bit ahead of the others, who then guess more than we do
      const lead = Math.max(0, ...others.map((player) => (tick - known[player].length - theirLead[player]) / 2));
      sinceWait++;
      if (tick - last >= patience || (lead >= 1 && sinceWait > 15)) {
        sinceWait = 0;
        stats.waited++;
        return false;
      }
      if (known[me].length === tick + delay) known[me].push(input);
      play();
      check();
      return true;
    },

    packet(to) {
      const from = theyHave[to];
      return {
        // Not everything if somebody is silent for long. It is sent when the first of them have arrived
        from, inputs: known[me].slice(from, from + 40), has: known[to].length, lead: tick - known[to].length,
        ...(me === 0 && hashes.size && { check: [...hashes].at(-1) }), ...(to === 0 && differs !== undefined && { differs }),
      };
    },

    receive(from, packet) {
      if (from === me || !(from in known) || !isPacket<I>(packet)) return;
      const own = known[from];
      packet.inputs.forEach((input, i) => {
        const at = packet.from + i;
        if (at !== own.length) return; // Known already, or something before it is missing
        own.push(input);
        if (at < tick && at < goneFrom[from] && !same(used[from][at], input)) wrong = Math.min(wrong, at);
      });
      theyHave[from] = Math.max(theyHave[from], Math.min(packet.has, known[me].length));
      theirLead[from] = packet.lead;
      if (from === 0 && packet.check && packet.check[0] > Math.max(compared, theirs?.[0] ?? 0)) theirs = packet.check;
      if (me === 0 && packet.differs !== undefined && packet.differs > (answered.get(from) ?? 0)) asked.set(from, packet.differs);
    },

    correction(to) {
      const at = asked.get(to);
      if (at === undefined) return null;
      repair();
      // The others may be a bit behind, and cannot jump over ticks of their own
      const from = Math.max(settled() - delay - 1, 0);
      if (!before.has(from)) return null;
      asked.delete(to);
      answered.set(to, at);
      return { tick: from, state: copy(before.get(from)!) };
    },

    correct({ tick: at, state: right }) {
      // One that does not fit is left out. The next check finds the difference again
      if (me === 0 || !Number.isSafeInteger(at) || at > tick || at < tick - 4 * checkEvery || at < 0) return;
      stats.corrected++;
      differs = undefined;
      compared = Math.max(compared, at);
      const now = tick;
      state = copy(right);
      tick = at;
      wrong = Infinity;
      for (const key of before.keys()) if (key >= at) before.delete(key);
      for (const key of hashes.keys()) if (key > at) hashes.delete(key);
      while (tick < now) play();
    },

    drop(player) {
      if (player === me || goneFrom[player] < Infinity) return;
      goneFrom[player] = known[player].length;
      wrong = Math.min(wrong, goneFrom[player]);
    },
  };
}

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Nobody outside can be trusted to send what this page would. */
function isPacket<I>(value: unknown): value is Packet<I> {
  const packet = value as Packet<I> | null;
  const whole = (n: unknown) => Number.isSafeInteger(n);
  return typeof packet === "object" && packet !== null && whole(packet.from) && packet.from >= 0 && Array.isArray(packet.inputs)
    && packet.inputs.length <= 40 && whole(packet.has) && whole(packet.lead)
    && (packet.check === undefined || (Array.isArray(packet.check) && packet.check.length === 2 && packet.check.every(whole)))
    && (packet.differs === undefined || whole(packet.differs));
}

/** A number for a state. Two states that are different have the same one by chance once in four billion times. */
function hash(state: unknown): number {
  const text = JSON.stringify(state);
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}
