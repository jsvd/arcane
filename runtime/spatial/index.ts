export { TILE_UNITS } from "./types.ts";
export type { Area, Box, Connection, IsoView, Place, Space, Volume } from "./types.ts";
export { spaceProblems, tileArea } from "./space.ts";
export type { SpaceProblem } from "./space.ts";
export { clearance, occupants, supports, surfaceBelow } from "./query.ts";
export { pickSurfaces, pixelsToSpace, spaceToPixels } from "./iso-view.ts";
export { bodyAt, findSpacePath, legalSteps, spotProblem, stepProblem } from "./movement.ts";
export type { Mover, SpacePathOptions, SpacePathResult, Spot } from "./movement.ts";
