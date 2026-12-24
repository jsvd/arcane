export { TILE_UNITS } from "./types.ts";
export type { Area, Box, Connection, IsoView, Place, Point3, Space, Volume } from "./types.ts";
export { spaceProblems, tileArea } from "./space.ts";
export type { SpaceProblem } from "./space.ts";
export { clearance, occupants, supports, surfaceBelow } from "./query.ts";
export { pickSurfaces, pixelsToSpace, spaceToPixels } from "./iso-view.ts";
export { cutaway, drawOrder, pickSpots, tileParts } from "./iso-stack.ts";
export type { Cutaway } from "./iso-stack.ts";
export { bodyAt, findSpacePath, inReach, legalSteps, spotProblem, stepProblem } from "./movement.ts";
export type { Mover, SpacePathOptions, SpacePathResult, Spot } from "./movement.ts";
export { TRACE_LIMIT, traceSegment } from "./trace.ts";
export type { SegmentHit } from "./trace.ts";
export { checkLine, lineOverlay } from "./line.ts";
export type { LineCheck, LineHit, LineOverlay } from "./line.ts";
export { compileLevel, levelProblems } from "./level.ts";
export type {
  BlockSource, ConnectionSource, DecorationLayer, DecorationPiece, DecorationSource, Level, LevelProblem, LevelSource,
  MapTile, PlaceSource, RoomSource, TileKind,
} from "./level-types.ts";
