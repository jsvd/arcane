/** A direct connection between two browsers, over WebRTC. It needs a channel to find the other one. */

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

/** `iceServers` as for `RTCPeerConnection`. Without any, only computers in one network find each other. */
export type Direct = Readonly<{ iceServers: readonly Readonly<{ urls: string; username?: string; credential?: string }>[] }>;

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
export function connect(direct: Direct, first: boolean, say: (description: unknown) => void, heard: (text: string) => void): Peer {
  const { RTCPeerConnection, setTimeout } = globalThis as unknown as {
    RTCPeerConnection?: new (options: object) => Connection; setTimeout(run: () => void, ms: number): void;
  };
  if (!RTCPeerConnection) throw new Error("This page cannot connect to another browser. Pages on claude.ai have to use claudeRoom");
  const connection = new RTCPeerConnection({ iceServers: direct.iceServers });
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
    say(connection.localDescription);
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
