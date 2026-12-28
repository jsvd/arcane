/** Games for two players on two computers, in browsers. On trial: everything here can still change. */
export { createOnline } from "./online.ts";
export type { Online, OnlineEnd, OnlineOptions, OnlinePhase } from "./online.ts";
export { linkTo, secretIn } from "./key.ts";
export { anywhere, claudeRoom, meetingPoint, tabs } from "./channel.ts";
export type { Channel, Heard, IceServer, JoinRoom } from "./channel.ts";
export type { Direct } from "./peer.ts";
export { ENGLISH, lobbyPanel, PORTUGUESE } from "./panel.ts";
export type { PanelTexts } from "./panel.ts";
export { createSession } from "./session.ts";
export type { Correction, Packet, Session, SessionOptions, SessionStats } from "./session.ts";
