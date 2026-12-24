import { spaceToPixels } from "./iso-view.ts";
import { _overlap } from "./query.ts";
import { traceSegment } from "./trace.ts";
import type { SegmentHit } from "./trace.ts";
import type { Area, IsoView, Point3, Volume } from "./types.ts";

/** Where a line meets a volume. Like {@link SegmentHit}, but with the ID only, so it is small enough to keep. */
export type LineHit = Readonly<{ id: string; t: number; at: Point3; normal: Point3 | null }>;

/** What `checkLine` found, as plain data. Keep it in the state, and the inspector and agents can read it. */
export type LineCheck = Readonly<{
  /** What wanted to get through, such as `"sight"`. */
  kind: string;
  from: Point3;
  to: Point3;
  /** The first volume that stops it, or null if it gets through. */
  blocker: LineHit | null;
  /** What it went through before that, nearest first. */
  passed: readonly LineHit[];
  /** The same in words. */
  reason: string;
}>;

const SIDES: Record<string, string> = {
  "0,0,1": "its top", "0,0,-1": "its underside",
  "1,0,0": "a side facing east", "-1,0,0": "a side facing west",
  "0,1,0": "a side facing south", "0,-1,0": "a side facing north",
};

function reasonFor(kind: string, blocker: LineHit | null, passed: readonly LineHit[]): string {
  const through = passed.length ? ` after passing ${passed.map(({ id }) => `"${id}"`).join(", ")}` : "";
  if (!blocker) return `Nothing stops ${kind}${through}`;
  const { id, t, at, normal } = blocker;
  if (!normal && t === 0) return `"${id}" stops ${kind} right at the start`;
  const side = normal ? SIDES[`${normal.x},${normal.y},${normal.z}`] : "an edge";
  const [x, y, z] = [at.x, at.y, at.z].map((value) => Math.round(value * 100) / 100);
  return `"${id}" stops ${kind} at (${x}, ${y}, ${z}), on ${side}${through}`;
}

/**
 * Whether something gets from one point to another in a straight line, and if not, what stops it and where.
 * A volume lets a kind through if its `passes` lists it. Kinds are names that you choose.
 *
 * Leave out the one who looks or shoots, as it starts inside. If the target is in the list, it is the blocker.
 *
 * @example
 * const window: Volume = { id: "window", area, bottom: 0, top: 96, passes: ["sight"] };
 * const shot = checkLine([...space.solids, window, bat], eye, aim, "projectile");
 * if (shot.blocker?.id === "bat") { } // It hits. Otherwise shot.reason says what was in the way.
 */
export function checkLine(volumes: readonly Volume[], from: Point3, to: Point3, kind: string): LineCheck {
  const hits = traceSegment(volumes, from, to);
  const stop = hits.findIndex(({ volume }) => !volume.passes?.includes(kind));
  const found = hits.map(({ volume, t, at, normal }): LineHit => ({ id: volume.id, t, at, normal }));
  const blocker = stop < 0 ? null : found[stop];
  const passed = stop < 0 ? found : found.slice(0, stop);
  return { kind, from, to, blocker, passed, reason: reasonFor(kind, blocker, passed) };
}

/** What to draw to see a line check, in the pixels that `drawLine` uses. */
export type LineOverlay = Readonly<{
  /** The free part of the line, the part behind the blocker, and the edges of every volume that was met. */
  segments: readonly Readonly<{
    role: "clear" | "blocked" | "edge"; from: { x: number; y: number }; to: { x: number; y: number };
  }>[];
  /** Where the line met something. */
  points: readonly Readonly<{ role: "blocker" | "passed"; id: string; x: number; y: number }>[];
}>;

/**
 * Turn a line check into segments and points to draw. It draws nothing itself and traces nothing again,
 * so the picture shows what the rules decided. Pass the volumes that were checked.
 *
 * @example
 * for (const { role, from, to } of lineOverlay(state.shot, space.solids, view).segments) {
 *   drawLine(from.x, from.y, to.x, to.y, { color: COLORS[role], layer: 9000 });
 * }
 */
export function lineOverlay(line: LineCheck, volumes: readonly Volume[], view: IsoView): LineOverlay {
  const pixel = ({ x, y, z }: Point3) => spaceToPixels(x, y, z, view);
  const { from, to, blocker, passed } = line;
  const end = blocker?.at ?? to;
  const met = new Set([...passed, ...blocker ? [blocker] : []].map(({ id }) => id));

  const edges = volumes.filter(({ id }) => met.has(id)).flatMap(({ area, holes = [], bottom, top }) =>
    // The part of a hole past the edge of its volume opens nothing.
    [area, ...holes.map((hole) => _overlap(hole, area))].flatMap((part) => part ? boxEdges(part, bottom, top) : []));
  return {
    segments: [
      ...edges.map(([a, b]) => ({ role: "edge", from: pixel(a), to: pixel(b) }) as const),
      { role: "clear", from: pixel(from), to: pixel(end) },
      ...blocker ? [{ role: "blocked", from: pixel(end), to: pixel(to) } as const] : [],
    ],
    points: [
      ...passed.map(({ id, at }) => ({ role: "passed", id, ...pixel(at) }) as const),
      ...blocker ? [{ role: "blocker", id: blocker.id, ...pixel(blocker.at) } as const] : [],
    ],
  };
}

/** The twelve edges of a box. */
function boxEdges({ x0, y0, x1, y1 }: Area, bottom: number, top: number): [Point3, Point3][] {
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return corners.flatMap(([x, y], i) => {
    const [nextX, nextY] = corners[(i + 1) % 4];
    return [
      [{ x, y, z: bottom }, { x: nextX, y: nextY, z: bottom }],
      [{ x, y, z: top }, { x: nextX, y: nextY, z: top }],
      [{ x, y, z: bottom }, { x, y, z: top }],
    ];
  });
}
