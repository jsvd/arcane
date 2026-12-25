import type { Vec2 } from "../state/types.ts";

/** What {@link fieldOfView} has to know about a map. */
export type ViewGrid = Readonly<{
  /** Size in tiles. Nothing is seen outside. */
  width: number;
  height: number;
  /** Whether nobody can see through this tile. Asked only about tiles of the grid. */
  blocksSight(x: number, y: number): boolean;
}>;

/** What can be seen from one tile. */
export type FieldOfView = Readonly<{
  /** Whether this tile is seen. */
  has(x: number, y: number): boolean;
  /** Every tile that is seen, by rows. For what a game remembers as explored. */
  tiles: readonly Vec2[];
}>;

/** Between two slopes, light gets through to this depth. A slope is a fraction of whole numbers: columns to the side per depth. */
type Sector = { depth: number; start: Slope; end: Slope };
type Slope = readonly [columns: number, depth: number];

/** The slope of the edge between a column and the one before it. */
const edgeBefore = (column: number, depth: number): Slope => [2 * column - 1, 2 * depth];

/**
 * What a figure sees from its tile, as far as the radius reaches. If one of two free tiles sees the other, it is seen
 * from there too, so nobody can be shot from a place that they cannot see. Walls are seen when any part of them is in
 * view, so that rooms look complete. Everything is worked out in whole numbers, and is the same on every computer.
 *
 * It throws if the figure stands on a tile that blocks sight, where nothing of this could be promised.
 *
 * @param radius - How many tiles far, as a circle around the middle of the tile. The edge counts.
 *
 * @example
 * const seen = fieldOfView({ width, height, blocksSight: (x, y) => map[y][x] === WALL }, hero, 8);
 * if (seen.has(goblin.x, goblin.y)) { } // The goblin sees the hero as well
 */
export function fieldOfView({ width, height, blocksSight }: ViewGrid, from: Vec2, radius: number): FieldOfView {
  const [fromX, fromY] = [from.x | 0, from.y | 0];
  const isInside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  if (!isInside(fromX, fromY) || blocksSight(fromX, fromY)) {
    throw new Error(`Nobody can look around from ${fromX}, ${fromY}: this tile ${isInside(fromX, fromY) ? "blocks sight. For something on a wall, take the free tile before it" : "is outside of the map"}`);
  }

  const reach = Math.min(Math.floor(radius), Math.max(width, height));
  const [left, top] = [Math.max(0, fromX - reach), Math.max(0, fromY - reach)];
  const [right, bottom] = [Math.min(width - 1, fromX + reach), Math.min(height - 1, fromY + reach)];
  const row = right - left + 1;
  const seen = new Uint8Array(row * (bottom - top + 1));
  seen[(fromY - top) * row + fromX - left] = 1;

  // Up, down, right and left. Each quarter is looked at row by row, away from the figure.
  for (const [forwardX, forwardY] of [[0, -1], [0, 1], [1, 0], [-1, 0]]) {
    const sectors: Sector[] = [{ depth: 1, start: [-1, 1], end: [1, 1] }];
    for (let sector; (sector = sectors.pop());) {
      const { depth, end } = sector;
      let { start } = sector;
      if (depth > reach) continue;

      // The columns with a part inside of the sector. One that only touches its edge does not count.
      const first = Math.floor((2 * depth * start[0] + start[1]) / (2 * start[1]));
      const last = Math.ceil((2 * depth * end[0] - end[1]) / (2 * end[1]));
      let before: "wall" | "free" | null = null;
      for (let column = first; column <= last; column++) {
        const x = fromX + forwardX * depth + (forwardX === 0 ? column : 0);
        const y = fromY + forwardY * depth + (forwardY === 0 ? column : 0);
        const isWall = !isInside(x, y) || blocksSight(x, y);
        // Of a free tile the middle has to be in view. This is what makes it the same in both directions.
        const isMiddleSeen = column * start[1] >= depth * start[0] && column * end[1] <= depth * end[0];
        if ((isWall || isMiddleSeen) && isInside(x, y) && depth * depth + column * column <= radius * radius) {
          seen[(y - top) * row + x - left] = 1;
        }
        if (before === "wall" && !isWall) start = edgeBefore(column, depth);
        if (before === "free" && isWall) sectors.push({ depth: depth + 1, start, end: edgeBefore(column, depth) });
        before = isWall ? "wall" : "free";
      }
      if (before === "free") sectors.push({ depth: depth + 1, start, end });
    }
  }

  const tiles: Vec2[] = [];
  seen.forEach((isSeen, i) => { if (isSeen) tiles.push({ x: left + i % row, y: top + Math.floor(i / row) }); });
  return {
    has: (x, y) => x >= left && x <= right && y >= top && y <= bottom && seen[(y - top) * row + x - left] === 1,
    tiles,
  };
}
