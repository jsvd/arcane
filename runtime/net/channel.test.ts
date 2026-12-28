import { describe, it, assert } from "../testing/harness.ts";
import { anywhere } from "./channel.ts";

/** What `anywhere` takes on a page: the address of a WebSocket, the name of a channel between windows, or a room of claude.ai. */
async function taken(location: { hostname: string; origin: string }, address?: string, claude?: unknown): Promise<string> {
  const world = globalThis as unknown as Record<string, unknown>;
  const before = ["location", "claude", "WebSocket", "BroadcastChannel"].map((name) => [name, Object.getOwnPropertyDescriptor(world, name)] as const);
  let what = "";
  const put = (name: string, value: unknown) => Object.defineProperty(world, name, { value, configurable: true, writable: true });
  put("location", location);
  put("claude", claude);
  put("WebSocket", class {
    onopen = () => {};
    constructor(url: string) {
      what = url;
      void Promise.resolve().then(() => this.onopen());
    }
  });
  put("BroadcastChannel", class { constructor(name: string) { what = name; } });
  try {
    await anywhere(address)("room", () => {});
    return what;
  } finally {
    for (const [name, old] of before) {
      if (old) Object.defineProperty(world, name, old);
      else delete world[name];
    }
  }
}

describe("anywhere", () => {
  it("takes the meeting point that the page lies on, or the one that it is given", async () => {
    const page = { hostname: "game.example", origin: "https://game.example" };
    assert.equal(await taken(page), "wss://game.example/room");
    assert.equal(await taken(page, "https://meeting.example/"), "wss://meeting.example/room");
    assert.equal(await taken({ hostname: "localhost.example", origin: "https://localhost.example" }), "wss://localhost.example/room");
  });

  it("takes other windows on this computer, and the room on claude.ai", async () => {
    for (const hostname of ["localhost", "game.localhost", "127.0.0.1", "[::1]"]) {
      assert.equal(await taken({ hostname, origin: `http://${hostname}:8080` }, "https://meeting.example"), "arcane room");
    }
    let joined = "";
    const claude = { use: async () => ({ join: async (name: string) => { joined = name; return { onPeers: () => () => {} }; } }) };
    assert.equal(await taken({ hostname: "x.example", origin: "https://x.example" }, undefined, claude), "");
    assert.equal(joined, "room");
  });
});
