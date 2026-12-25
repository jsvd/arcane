// Arcane Engine — Pathfinding Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/pathfinding

declare module "@arcane/runtime/pathfinding" {
  import type { HexCoord } from "@arcane/runtime/rendering";
  import type { Vec2 } from "@arcane/runtime/state";
  /**
   * A grid abstraction for pathfinding.
   *
   * Provides dimensions and callbacks for walkability and movement cost.
   * Tiles are addressed by integer (x, y) coordinates where (0,0) is the top-left.
   */
  export type PathGrid = {
      /** Grid width in tiles. Must be > 0. */
      width: number;
      /** Grid height in tiles. Must be > 0. */
      height: number;
      /**
       * Returns whether the tile at (x, y) can be traversed.
       * @param x - Tile X coordinate, 0..width-1.
       * @param y - Tile Y coordinate, 0..height-1.
       * @returns True if the tile is walkable.
       */
      isWalkable: (x: number, y: number) => boolean;
      /**
       * What it costs to enter the tile at (x, y). Default: 1. A diagonal step costs √2 times as much.
       * @param x - Tile X coordinate.
       * @param y - Tile Y coordinate.
       * @returns Movement cost. Must be >= 1. Lower costs can make the returned path longer than the shortest one.
       */
      cost?: (x: number, y: number) => number;
  };
  /**
   * Options for {@link findPath}.
   */
  export type PathOptions = {
      /** Allow diagonal movement (8-directional). Default: false (4-directional). */
      diagonal?: boolean;
      /**
       * What a diagonal step may do at walls. It passes two tiles, one on each side.
       * - `"cut"` — past one blocked tile, but not between two. Default.
       * - `"around"` — only if both are free. For bodies as wide as a tile, which would get stuck at the corner.
       * - `"squeeze"` — also between two blocked tiles that touch at their corners.
       */
      corners?: "cut" | "around" | "squeeze";
      /** Tiles to explore before giving up. Default: the whole grid. Set it to cap the time spent per call. */
      maxIterations?: number;
      /**
       * Heuristic function for distance estimation.
       * - `"manhattan"` — sum of axis distances. Default for 4-directional movement. Overestimates
       *   diagonal moves, so with `diagonal` it can return a longer path in exchange for speed.
       * - `"octile"` — the exact distance on open ground with diagonal steps. Default with `diagonal`.
       * - `"euclidean"` — straight-line distance. Looks at more tiles than `"octile"`.
       * - `"chebyshev"` — max of axis distances. Often looks at twice as many tiles as `"octile"`, or more.
       */
      heuristic?: "manhattan" | "euclidean" | "chebyshev" | "octile";
  };
  /** What a path search found. */
  export type SearchResult<Place> = {
      /** Whether there is a path. */
      found: boolean;
      /** True when `maxIterations` stopped the search. A path may still exist. */
      truncated: boolean;
      /** Every place from start to goal, both included. Empty if not found. */
      path: Place[];
      /** Total cost of the path. 0 if not found. */
      cost: number;
      /** Places looked at. Useful for profiling. */
      explored: number;
  };
  /** Result returned by {@link findPath}. The path has tile positions. */
  export type PathResult = SearchResult<Vec2>;

  /**
   * Find the shortest path between two tiles on a grid using A* search
   * with a binary min-heap for the open set.
   *
   * Returns immediately if start equals goal, or if either endpoint is
   * out of bounds / unwalkable. By default `found: false` means there is no path.
   * If `maxIterations` is set, check `truncated` first.
   *
   * @param grid - The pathfinding grid with dimensions, walkability, and optional cost function.
   * @param start - Starting tile position (integer coordinates).
   * @param goal - Goal tile position (integer coordinates).
   * @param options - Optional search parameters: diagonal movement, corners, max iterations, heuristic.
   * @returns A {@link PathResult} with `found`, `truncated`, `path`, `cost`, and `explored` count.
   *
   * @example
   * ```ts
   * const grid: PathGrid = {
   *   width: 10, height: 10,
   *   isWalkable: (x, y) => map[y][x] !== "wall",
   * };
   * const result = findPath(grid, { x: 0, y: 0 }, { x: 9, y: 9 }, { diagonal: true });
   * if (result.found) {
   *   for (const step of result.path) {
   *     console.log(`Move to (${step.x}, ${step.y})`);
   *   }
   * }
   * ```
   */
  export declare function findPath(grid: PathGrid, start: Vec2, goal: Vec2, options?: PathOptions): PathResult;

  /** A tile to go to. With a `cost` it counts as that much further away than it is, so others may be preferred. */
  export type FieldGoal = Readonly<{
      x: number;
      y: number;
      cost?: number;
  }>;
  /** Options for {@link distanceField}. `diagonal` and `corners` are those of `findPath`. */
  export type FieldOptions = Readonly<Pick<PathOptions, "diagonal" | "corners"> & {
      /** Leave out tiles from which the way costs more. Default: no limit. With a small limit, a large map costs little. */
      maxCost?: number;
  }>;
  /** What {@link distanceField} returns: the way to the nearest goal from every tile. */
  export type DistanceField = Readonly<{
      /** What the way from a tile to the nearest goal costs, as `findPath` says it. Infinity if there is none. */
      at(x: number, y: number): number;
      /** The next tile on a cheapest way from here. Null at a goal, and where there is no way. */
      next(from: Vec2): Vec2 | null;
  }>;
  /**
   * Search once for everybody who wants to reach the same place. `findPath` finds the way of one figure, and this the
   * way from every tile, with the same steps, corners and prices.
   *
   * It is worked out from the level, so make it from there and do not put it into the state of a game. It does not
   * notice changes: when a tile is blocked or freed, make a new one.
   *
   * @param goals - Where to go. Tiles outside of the grid or blocked are left out.
   *
   * @example
   * const toExit = distanceField(grid, [exit], { diagonal: true });
   * const steps = enemies.map(({ tile }) => toExit.next(tile));   // One search for all of them
   * const closed = toExit.at(entrance.x, entrance.y) === Infinity; // Nobody can leave
   */
  export declare function distanceField(grid: PathGrid, goals: readonly FieldGoal[], options?: FieldOptions): DistanceField;

  /**
   * Hex pathfinding — A* and flood-fill reachability on hex grids.
   *
   * Uses cube coordinates (q, r, s) throughout.
   * The search is the one of findPath.
   */
  /** Grid abstraction for hex pathfinding. */
  export type HexPathGrid = {
      /**
       * Returns whether a hex cell is walkable.
       * @param q - Cube q coordinate.
       * @param r - Cube r coordinate.
       */
      isWalkable: (q: number, r: number) => boolean;
      /**
       * Optional movement cost for entering a hex cell.
       * If omitted, all moves cost 1.
       * @param q - Cube q coordinate.
       * @param r - Cube r coordinate.
       * @returns Movement cost. Must be >= 1. Lower costs can make the returned path longer than the shortest one.
       */
      cost?: (q: number, r: number) => number;
  };
  /** Options for hex pathfinding. */
  export type HexPathOptions = {
      /** Cells to explore before giving up. Default: 10000, because a hex grid has no declared size. */
      maxIterations?: number;
  };
  /** Result of a hex pathfinding search. The path has hex coordinates. */
  export type HexPathResult = SearchResult<HexCoord>;
  /**
   * Find the shortest path between two hex cells using A* with hex distance heuristic.
   *
   * Uses the standard hex cube-coordinate distance as an admissible heuristic.
   *
   * @param grid - Hex pathfinding grid (walkability + optional cost).
   * @param start - Starting hex coordinate.
   * @param goal - Goal hex coordinate.
   * @param options - Optional max iterations.
   * @returns HexPathResult with found, truncated, path, cost, and explored count.
   *
   * @example
   * ```ts
   * const grid: HexPathGrid = {
   *   isWalkable: (q, r) => terrain.get(`${q},${r}`) !== "water",
   *   cost: (q, r) => terrain.get(`${q},${r}`) === "forest" ? 2 : 1,
   * };
   * const result = findHexPath(grid, hex(0, 0), hex(5, -3));
   * ```
   */
  export declare function findHexPath(grid: HexPathGrid, start: HexCoord, goal: HexCoord, options?: HexPathOptions): HexPathResult;
  /**
   * Find all hex cells reachable from a starting position within a movement budget.
   * Uses breadth-first flood-fill, respecting movement costs.
   *
   * @param grid - Hex pathfinding grid.
   * @param start - Starting hex coordinate.
   * @param movement - Maximum movement budget.
   * @returns Map from hex key ("q,r") to remaining movement at that cell.
   *          Includes the start cell (with full movement budget).
   *
   * @example
   * ```ts
   * const reachable = hexReachable(grid, hex(0, 0), 3);
   * for (const [key, remaining] of reachable) {
   *   const [q, r] = key.split(",").map(Number);
   *   highlightHex(q, r, remaining / 3); // opacity = remaining/max
   * }
   * ```
   */
  export declare function hexReachable(grid: HexPathGrid, start: HexCoord, movement: number): Map<string, number>;
  /**
   * Convert a reachable map (from hexReachable) to an array of HexCoord.
   *
   * @param reachable - Map from hexReachable().
   * @returns Array of reachable hex coordinates.
   */
  export declare function reachableToArray(reachable: Map<string, number>): HexCoord[];

  /** One step of {@link findPlacePath}. */
  export type PlaceStep<Place> = Readonly<{
      to: Place;
      /** 0 or more. A step that costs Infinity is never taken. */
      cost: number;
  }>;
  /** What {@link findPlacePath} has to know about the places. */
  export type PlacePathOptions<Place> = Readonly<{
      /** The name of a place. Two places with the same name are one, whatever else they say. */
      key(place: Place): string | number;
      isGoal(place: Place): boolean;
      /** Every step that can be made from a place. Their order decides between equally cheap paths. */
      steps(place: Place): Iterable<PlaceStep<Place>>;
      /** Places to look at before giving up. Default: no limit, so set it if there is no end of places. */
      maxIterations?: number;
  }>;
  /**
   * Find a cheapest path over places of any kind: spots where a body that jumps can stand, rooms, states of a puzzle.
   * On a grid, `findPath` is faster: it knows which way the goal is.
   *
   * A place may say more than its name, such as how or when it was reached. The path has what the cheapest way says.
   *
   * @example
   * const { found, path } = findPlacePath<Perch>({ ...cat, jump: false }, {
   *   key: ({ x, y, z }) => `${x},${y},${z}`,
   *   isGoal: ({ z }) => z === SHELF,
   *   steps: (from) => [
   *     ...walksFrom(from).map((to) => ({ to: { ...to, jump: false }, cost: 1 })),
   *     ...landingsFrom(from).map((to) => ({ to: { ...to, jump: true }, cost: 3 })),
   *   ],
   * });
   */
  export declare function findPlacePath<Place>(start: Place, { key, isGoal, steps, maxIterations }: PlacePathOptions<Place>): SearchResult<Place>;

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
  export declare function fieldOfView({ width, height, blocksSight }: ViewGrid, from: Vec2, radius: number): FieldOfView;

}
