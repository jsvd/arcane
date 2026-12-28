import { describe, it, assert } from "../testing/harness.ts";
import type { JoinRoom } from "./channel.ts";
import { createSeal, linkTo, makeSecret, secretIn } from "./key.ts";
import { createOnline } from "./online.ts";


// Embedded V8 has no Web Crypto, and no game there goes online
const canClose = typeof (globalThis as { crypto?: { subtle?: unknown } }).crypto?.subtle === "object";

type World = { x: number[]; seed: number };
type Press = { right: number };

/** A room in memory, where everything can be seen. A share of the messages is lost. */
function createRooms(loses = 0, longest = Infinity) {
  const rooms = new Map<string, Set<(slot: string, text: string) => void>>();
  const seen: string[] = [];
  let seed = 5;
  const join: JoinRoom = async (name, heard) => {
    const room = rooms.get(name) ?? new Set();
    rooms.set(name, room.add(heard));
    return {
      post(slot, text) {
        seen.push(`${slot} ${text}`);
        seed = (seed * 48271) % 2147483647;
        if (seed / 2147483647 < loses || text.length > longest) return;
        for (const other of room) if (other !== heard) other(slot, text);
      },
      close: () => { room.delete(heard); },
    };
  };
  return { join, seen, rooms };
}

const game = (through: JoinRoom) => createOnline<World, Press, { seed: number }>({
  rules: {
    start: ({ seed }) => ({ x: [0, 0], seed }),
    step: (world, inputs) => inputs.forEach((input, i) => { world.x[i] += input.right; }),
    idle: { right: 0 },
  },
  through,
});
type Game = ReturnType<typeof game>;

/** Let time go by for all of them. Closing and opening messages takes a moment of real time. */
async function pass(seconds: number, games: Game[], press: (i: number) => Press = () => ({ right: 0 })): Promise<void> {
  const { setTimeout } = globalThis as unknown as { setTimeout(run: () => void, ms: number): void };
  for (let i = 0; i < seconds * 60; i++) {
    games.forEach((one, at) => one.frame(1 / 60, () => press(at)));
    await new Promise<void>((done) => setTimeout(done, 0));
  }
}
const until = async (games: Game[], done: () => boolean) => {
  for (let i = 0; i < 100 && !done(); i++) await pass(0.1, games);
  assert.ok(done(), games.map(({ phase, why, error }) => `${phase} ${why} ${error}`).join(", "));
};

describe("a lobby", () => {
  it("has a link that holds a secret, and nothing else counts as one", () => {
    if (!canClose) return;
    const secret = makeSecret();
    assert.match(secret, /^[a-z2-9]{26}$/);
    const link = linkTo("https://example.com/game/?a=1#old", secret);
    assert.equal(link, `https://example.com/game/?a=1#join-${secret}`);
    assert.deepEqual([secretIn(link), secretIn(`#join-${secret}`), secretIn(`join-${secret}`)], [secret, secret, secret]);
    for (const wrong of ["", "#join-", "#join-abc", `#join-${secret}x`, "#costs"]) assert.equal(secretIn(wrong), null);
  });

  it("closes messages, so that a wrong code or a changed letter opens nothing", async () => {
    if (!canClose) return;
    const secret = makeSecret();
    const seal = await createSeal(secret, "1234");
    const text = await seal.close({ hello: "é" });
    assert.deepEqual(await (await createSeal(secret, "1234")).open(text), { hello: "é" });
    for (const other of [await createSeal(secret), await createSeal(secret, "1235"), await createSeal(makeSecret(), "1234")]) assert.equal(await other.open(text), null);
    assert.equal(await seal.open(text.replace(/.$/, "A").replace(/^./, text[0] === "B" ? "C" : "B")), null);
    assert.equal(await seal.open("no message"), null);
  });

  it("brings two players into one game with the link alone, over a bad connection", async () => {
    if (!canClose) return;
    const { join, seen, rooms } = createRooms(0.3);
    const [host, guest] = [game(join), game(join)];
    host.open({ seed: 42 });
    assert.deepEqual([host.phase, host.code], ["waiting", null]);
    guest.enter(host.secret!);
    await until([host, guest], () => host.phase === "playing" && guest.phase === "playing");
    await pass(3, [host, guest], (i) => ({ right: i + 1 }));
    await pass(1, [host, guest]);
    const [a, b] = [host.session!, guest.session!];
    assert.deepEqual([host.me, guest.me, b.state.seed], [0, 1, 42]);
    assert.ok(a.state.x[0] > 120 && a.state.x[1] === 2 * a.state.x[0] || Math.abs(a.state.x[1] - 2 * a.state.x[0]) < 40, `${a.state.x}`);
    assert.deepEqual(a.state, b.state);
    // Whoever looks on sees neither the secret nor what is said
    assert.ok(!seen.some((text) => text.includes(host.secret!) || text.includes("seed") || text.includes("right")));
    assert.ok(![...rooms.keys()].some((name) => name.includes(host.secret!)));
  });

  it("asks for the code, and lets nobody in without it", async () => {
    if (!canClose) return;
    const { join } = createRooms();
    const [host, guest] = [game(join), game(join)];
    host.open({ seed: 1 }, { code: true });
    assert.match(host.code!, /^\d{4}$/);
    guest.enter(host.secret!);
    await until([host, guest], () => guest.phase === "code");
    assert.deepEqual([host.phase, guest.code], ["waiting", null]);
    const wrong = host.code === "0000" ? "1111" : "0000";
    guest.tell(wrong);
    await until([host, guest], () => guest.phase === "code");
    assert.deepEqual([guest.tries, host.phase], [4, "waiting"]);
    guest.tell(host.code!);
    await until([host, guest], () => host.phase === "playing" && guest.phase === "playing");
  });

  it("closes after five wrong codes", async () => {
    if (!canClose) return;
    const { join } = createRooms();
    const [host, guest] = [game(join), game(join)];
    host.open({ seed: 1 }, { code: true });
    guest.enter(host.secret!);
    for (let i = 0; i < 5; i++) {
      await until([host, guest], () => guest.phase === "code" && guest.tries === 5 - i);
      guest.tell(host.code === "0000" ? "1111" : "0000");
    }
    await until([host, guest], () => guest.phase === "ended" && host.phase === "ended");
    assert.deepEqual([guest.why, host.why], ["code", "code"]);
  });

  it("has room for one guest", async () => {
    if (!canClose) return;
    const { join } = createRooms();
    const [host, guest, late] = [game(join), game(join), game(join)];
    host.open({ seed: 1 });
    guest.enter(host.secret!);
    await until([host, guest], () => guest.phase === "playing");
    late.enter(host.secret!);
    await until([host, guest, late], () => late.phase === "ended");
    assert.deepEqual([late.why, guest.phase], ["full", "playing"]);
  });

  it("goes on when the two games differ and the state is too long to be sent", async () => {
    if (!canClose) return;
    for (const [longest, corrected] of [[Infinity, true], [4000, false]] as const) {
      const { join } = createRooms(0, longest);
      const [host, guest] = [0, 1].map((me) => createOnline<{ list: number[] }, Press, null>({
        rules: { start: () => ({ list: new Array(3000).fill(0) }), step: (state) => { state.list[0] += 1 + me * 1e-9; }, idle: { right: 0 } },
        through: join,
      }));
      host.open(null);
      guest.enter(host.secret!);
      const both = [host, guest] as unknown as Game[];
      await until(both, () => guest.phase === "playing" && host.phase === "playing");
      await pass(4, both);
      assert.ok(host.session!.tick > 200 && guest.session!.tick > 200, `${host.session!.tick}, ${guest.session!.tick}`);
      assert.equal(guest.session!.stats.corrected > 0, corrected);
    }
  });

  it("goes over the relay by itself after a channel that only introduces, and else over the channel", async () => {
    if (!canClose) return;
    const world = globalThis as unknown as { RTCPeerConnection?: unknown };
    const before = world.RTCPeerConnection;
    const ways: unknown[] = [];
    world.RTCPeerConnection = class {
      connectionState = "new";
      constructor(options: { iceTransportPolicy: string }) { ways.push(options.iceTransportPolicy); }
      createDataChannel() { return { readyState: "connecting" }; }
      createOffer() { return new Promise(() => {}); }
      close() {}
    };
    try {
      for (const [introduces, direct, expected] of [
        [true, undefined, ["relay", "relay"]], [true, { relay: false }, ["all", "all"]], [false, undefined, []], [false, { relay: false }, []],
      ] as const) {
        ways.length = 0;
        const { join, seen } = createRooms();
        const through: JoinRoom = async (room, heard) => ({ ...await join(room, heard), ...(introduces && { ice: async () => [{ urls: "turn:t.example" }] }) });
        const [host, guest] = [0, 1].map(() => createOnline<World, Press, { seed: number }>({
          rules: { start: ({ seed }) => ({ x: [0, 0], seed }), step: () => {}, idle: { right: 0 } }, through, direct,
        }));
        host.open({ seed: 1 });
        guest.enter(host.secret!);
        await until([host, guest], () => host.phase === "playing" && guest.phase === "playing");
        await pass(0.5, [host, guest]);
        assert.deepEqual(ways, expected);
        assert.equal(seen.some((text) => text.startsWith("to-")), !introduces, "the game goes over the channel");
        host.leave();
        guest.leave();
      }
    } finally {
      world.RTCPeerConnection = before;
    }
  });

  it("says when nobody is there, when the other one is gone, and when a page can reach nobody", async () => {
    if (!canClose) return;
    const { join } = createRooms();
    const [host, guest, alone, broken] = [game(join), game(join), game(join), game(async () => { throw new Error("no room here"); })];
    alone.enter(makeSecret());
    host.open({ seed: 1 });
    guest.enter(host.secret!);
    broken.open({ seed: 1 });
    await until([host, guest, broken], () => guest.phase === "playing" && broken.phase === "ended");
    assert.deepEqual([broken.why, broken.error], ["failed", "no room here"]);
    guest.leave();
    await pass(16, [host, alone]);
    assert.deepEqual([host.phase, host.why, alone.phase, guest.phase], ["ended", "gone", "joining", "off"]);
    for (let i = 0; i < 125; i++) alone.frame(1, () => ({ right: 0 }));
    assert.deepEqual([alone.phase, alone.why], ["ended", "silent"]);
    assert.ok(host.session!.tick > 0, "the end of the game can still be shown");
  });
});

