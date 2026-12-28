/** A connection between two browsers, over WebRTC. It needs a channel to find the other one. */
import type { IceServer } from "./channel.ts";

type Description = { type: string; sdp: string };
type DataChannel = {
  readyState: string;
  send(text: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
};
type Connection = {
  localDescription: Description | null;
  iceGatheringState: string;
  connectionState: string;
  createDataChannel(name: string, options: object): DataChannel;
  createOffer(): Promise<Description>;
  createAnswer(): Promise<Description>;
  setLocalDescription(description: Description): Promise<void>;
  setRemoteDescription(description: Description): Promise<void>;
  addEventListener(name: string, run: () => void): void;
  close(): void;
};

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
export function connect({ relay = true, iceServers = [] }: Direct, first: boolean, say: (description: unknown) => void, heard: (text: string) => void): Peer {
  const { RTCPeerConnection, setTimeout } = globalThis as unknown as {
    RTCPeerConnection?: new (options: object) => Connection; setTimeout(run: () => void, ms: number): void;
  };
  if (!RTCPeerConnection) throw new Error("This page cannot connect to another browser. Pages on claude.ai have to use claudeRoom");
  if (relay && !iceServers.some(({ urls }) => [urls].flat().some((url) => /^turns?:/.test(url)))) {
    throw new Error("There is no relay. Give the meeting point a key for one, or use direct: { relay: false }, and the players see each other's address");
  }
  const connection = new RTCPeerConnection({ iceServers, iceTransportPolicy: relay ? "relay" : "all" });
  // Both sides know the two channels before they are connected, so none has to be announced
  const fast = connection.createDataChannel("fast", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
  const whole = connection.createDataChannel("whole", { negotiated: true, id: 1 });
  for (const channel of [fast, whole]) channel.onmessage = ({ data }) => { if (typeof data === "string") heard(data); };
  let known = false;
  let failed = false;

  /** All ways to reach this computer in one message, so that the channel has to carry only one. */
  async function describe(description: Description): Promise<void> {
    await connection.setLocalDescription(description);
    await new Promise<void>((done) => {
      if (connection.iceGatheringState === "complete") return done();
      connection.addEventListener("icegatheringstatechange", () => { if (connection.iceGatheringState === "complete") done(); });
      setTimeout(done, 3000); // Some of them may be enough
    });
    const { type, sdp } = connection.localDescription!;
    // Next to the address of the relay, a browser may write from where it was reached
    say({ type, sdp: relay ? sdp.replace(/ raddr \S+ rport \d+/g, " raddr 0.0.0.0 rport 9") : sdp });
  }
  const attempt = (work: Promise<void>) => { work.catch(() => { failed = true; }); };
  if (first) attempt(connection.createOffer().then(describe));

  const send = (channel: DataChannel, text: string) => { if (channel.readyState === "open") channel.send(text); };
  return {
    get ready() { return fast.readyState === "open" && whole.readyState === "open"; },
    get broken() { return failed || ["failed", "closed"].includes(connection.connectionState); },
    hear(description) {
      const { type, sdp } = (description ?? {}) as Partial<Description>;
      if (known || type !== (first ? "answer" : "offer") || typeof sdp !== "string") return;
      known = true;
      const heardIt = connection.setRemoteDescription({ type, sdp });
      attempt(first ? heardIt : heardIt.then(() => connection.createAnswer()).then(describe));
    },
    send: (text) => send(fast, text),
    sendWhole: (text) => send(whole, text),
    close: () => connection.close(),
  };
}
