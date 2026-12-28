import { describe, it, assert } from "../testing/harness.ts";
import { connect } from "./peer.ts";

const SDP = "a=candidate:1 1 udp 1 203.0.113.9 50000 typ relay raddr 192.0.2.77 rport 41000 generation 0\r\na=x\r\n";

/** Runs with a stand-in for the connection of a browser. @returns what it was made with, and what was said to the other side. */
async function said(direct: Parameters<typeof connect>[0]) {
  const page = globalThis as unknown as { RTCPeerConnection?: unknown };
  const before = page.RTCPeerConnection;
  let options: { iceTransportPolicy?: string } = {};
  page.RTCPeerConnection = class {
    localDescription: unknown = null;
    iceGatheringState = "complete";
    constructor(given: object) { options = given; }
    createDataChannel() { return {}; }
    async createOffer() { return { type: "offer", sdp: SDP }; }
    async setLocalDescription(description: unknown) { this.localDescription = description; }
    close() {}
  };
  try {
    const description = await new Promise((done) => { connect(direct, true, done, () => {}); });
    return { options, sdp: (description as { sdp: string }).sdp };
  } finally {
    page.RTCPeerConnection = before;
  }
}

describe("a connection to the other player", () => {
  it("goes over the relay unless told otherwise, and does not say where this computer is", async () => {
    const { options, sdp } = await said({ iceServers: [{ urls: ["stun:s.example"] }, { urls: ["turn:t.example"], username: "u", credential: "c" }] });
    assert.equal(options.iceTransportPolicy, "relay");
    assert.ok(!sdp.includes("192.0.2.77"), sdp);
    assert.match(sdp, /203\.0\.113\.9 50000 typ relay raddr 0\.0\.0\.0 rport 9 generation 0\r\na=x/);
  });

  it("goes the direct way only when the game says so", async () => {
    const { options, sdp } = await said({ relay: false, iceServers: [{ urls: "stun:s.example" }] });
    assert.deepEqual([options.iceTransportPolicy, sdp], ["all", SDP]);
  });

  it("fails without a relay, and does not go the direct way in silence", async () => {
    for (const iceServers of [[], [{ urls: "stun:s.example" }]]) {
      let message = "";
      await said({ iceServers }).catch((error: Error) => { message = error.message; });
      assert.match(message, /There is no relay\. Give the meeting point a key for one, or use direct: \{ relay: false \}/);
    }
  });
});
