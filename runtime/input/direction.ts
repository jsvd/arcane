/**
 * Direction helpers for game development.
 * Provides utilities for mapping input to character facing directions,
 * supporting both screen-aligned (WASD) and grid-aligned (isometric) controls.
 */

/**
 * Standard 8-directional enum for character/sprite facing.
 * Useful for sprite animation selection and AI pathfinding.
 *
 * Note: Distinct from procgen's `Direction` (cardinal directions for WFC adjacency).
 */
export const SpriteDirection = {
  NW: 0, // Northwest (up-left)
  N: 1, // North (up)
  NE: 2, // Northeast (up-right)
  W: 3, // West (left)
  E: 4, // East (right)
  SW: 5, // Southwest (down-left)
  S: 6, // South (down)
  SE: 7, // Southeast (down-right)
} as const;
export type SpriteDirection = (typeof SpriteDirection)[keyof typeof SpriteDirection];

/**
 * Backwards compatibility alias: Direction = SpriteDirection
 * Exported as both value (so Direction.N works) and type.
 */
export const Direction = SpriteDirection;
export type Direction = SpriteDirection;

/**
 * Direction mapping options
 */
export type DirectionMapOptions = {
  /** 'screen-aligned': WASD follows arrow key directions (W=up, S=down, A=left, D=right)
   *  'grid-aligned': WASD follows isometric grid directions (W=NE, D=SE, etc.)
   *  Default: 'screen-aligned'
   */
  style?: 'screen-aligned' | 'grid-aligned';
  /** Optional current direction to return if no input. Default: Direction.S */
  defaultDir?: Direction;
};

/**
 * Map input movement to a character facing direction.
 * Useful for isometric games, top-down games, or any game with 8-directional sprites.
 *
 * @param moveX - Input X (-1 = left, 0 = none, 1 = right)
 * @param moveY - Input Y (-1 = up, 0 = none, 1 = down)
 * @param options - Mapping style and defaults
 * @returns Direction enum value for sprite selection
 *
 * @example
 * // Screen-aligned (WASD follows keyboard directions)
 * const dir = mapScreenDirectionToSprite(moveX, moveY, { style: 'screen-aligned' });
 * // W (up) → Direction.N, D (right) → Direction.E, etc.
 *
 * @example
 * // Grid-aligned (for isometric tile-based games)
 * const dir = mapScreenDirectionToSprite(moveX, moveY, { style: 'grid-aligned' });
 * // W (up) → Direction.NE, D (right) → Direction.SE, etc.
 *
 * @example
 * // Use with animation system
 * const spriteDir = mapScreenDirectionToSprite(input.moveX, input.moveY);
 * const animFrame = getAnimationFrame(spriteDir, isMoving);
 */
export function mapScreenDirectionToSprite(
  moveX: number,
  moveY: number,
  options?: DirectionMapOptions,
): SpriteDirection {
  const style = options?.style ?? 'screen-aligned';
  const defaultDir = options?.defaultDir ?? SpriteDirection.S;

  // Clamp to -1, 0, 1
  const x = moveX > 0 ? 1 : moveX < 0 ? -1 : 0;
  const y = moveY > 0 ? 1 : moveY < 0 ? -1 : 0;

  if (style === 'screen-aligned') {
    // WASD follows screen directions: W=up, A=left, S=down, D=right
    if (y < 0) {
      // Moving up on screen
      if (x > 0) return SpriteDirection.NE; // Up-right
      if (x < 0) return SpriteDirection.NW; // Up-left
      return SpriteDirection.N; // Pure up
    } else if (y > 0) {
      // Moving down on screen
      if (x > 0) return SpriteDirection.SE; // Down-right
      if (x < 0) return SpriteDirection.SW; // Down-left
      return SpriteDirection.S; // Pure down
    } else {
      // No vertical movement
      if (x > 0) return SpriteDirection.E; // Pure right
      if (x < 0) return SpriteDirection.W; // Pure left
      return defaultDir; // No input
    }
  } else {
    // Grid-aligned (isometric): WASD follows grid directions
    // W (up) → NE, A (left) → NW, S (down) → SW, D (right) → SE
    if (y < 0) {
      // Moving up (north on grid)
      if (x > 0) return SpriteDirection.NE; // NE
      if (x < 0) return SpriteDirection.NW; // NW
      return SpriteDirection.NE; // Pure up-grid = NE
    } else if (y > 0) {
      // Moving down (south on grid)
      if (x > 0) return SpriteDirection.SE; // SE
      if (x < 0) return SpriteDirection.SW; // SW
      return SpriteDirection.SW; // Pure down-grid = SW
    } else {
      // No vertical movement
      if (x > 0) return SpriteDirection.SE; // Right = SE
      if (x < 0) return SpriteDirection.NW; // Left = NW
      return defaultDir; // No input
    }
  }
}

/**
 * Convert a SpriteDirection to a readable name.
 * @param dir - SpriteDirection enum value
 * @returns Human-readable direction name
 */
export function directionName(dir: SpriteDirection): string {
  const names: Record<SpriteDirection, string> = {
    [SpriteDirection.NW]: 'NW',
    [SpriteDirection.N]: 'N',
    [SpriteDirection.NE]: 'NE',
    [SpriteDirection.W]: 'W',
    [SpriteDirection.E]: 'E',
    [SpriteDirection.SW]: 'SW',
    [SpriteDirection.S]: 'S',
    [SpriteDirection.SE]: 'SE',
  };
  return names[dir] ?? 'Unknown';
}

// The values follow grid order, not compass order, so turning needs its own list.
const CLOCKWISE: readonly SpriteDirection[] = [
  SpriteDirection.N, SpriteDirection.NE, SpriteDirection.E, SpriteDirection.SE,
  SpriteDirection.S, SpriteDirection.SW, SpriteDirection.W, SpriteDirection.NW,
];

/**
 * Get the opposite direction.
 * @param dir - SpriteDirection to reverse
 * @returns The opposite direction
 *
 * @example
 * const opposite = oppositeDirection(SpriteDirection.N); // SpriteDirection.S
 */
export function oppositeDirection(dir: SpriteDirection): SpriteDirection {
  return rotateDirection(dir, 4);
}

/**
 * Rotate a direction clockwise in 45-degree steps.
 * @param dir - SpriteDirection to rotate
 * @param steps - Whole number of steps, negative for counter-clockwise (default: 1)
 * @returns The rotated direction
 *
 * @example
 * const rotated = rotateDirection(SpriteDirection.N, 2); // SpriteDirection.E
 */
export function rotateDirection(dir: SpriteDirection, steps: number = 1): SpriteDirection {
  return CLOCKWISE[(((CLOCKWISE.indexOf(dir) + steps) % 8) + 8) % 8];
}
