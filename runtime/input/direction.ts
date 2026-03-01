/**
 * Direction helpers for game development.
 * Provides utilities for mapping input to character facing directions,
 * supporting both screen-aligned (WASD) and grid-aligned (isometric) controls.
 */

/**
 * Standard 8-directional enum for character facing.
 * Useful for sprite animation selection and AI pathfinding.
 */
export enum Direction {
  NW = 0,  // Northwest (up-left)
  N = 1,   // North (up)
  NE = 2,  // Northeast (up-right)
  W = 3,   // West (left)
  E = 4,   // East (right)
  SW = 5,  // Southwest (down-left)
  S = 6,   // South (down)
  SE = 7,  // Southeast (down-right)
}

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
): Direction {
  const style = options?.style ?? 'screen-aligned';
  const defaultDir = options?.defaultDir ?? Direction.S;

  // Clamp to -1, 0, 1
  const x = moveX > 0 ? 1 : moveX < 0 ? -1 : 0;
  const y = moveY > 0 ? 1 : moveY < 0 ? -1 : 0;

  if (style === 'screen-aligned') {
    // WASD follows screen directions: W=up, A=left, S=down, D=right
    if (y < 0) {
      // Moving up on screen
      if (x > 0) return Direction.NE; // Up-right
      if (x < 0) return Direction.NW; // Up-left
      return Direction.N; // Pure up
    } else if (y > 0) {
      // Moving down on screen
      if (x > 0) return Direction.SE; // Down-right
      if (x < 0) return Direction.SW; // Down-left
      return Direction.S; // Pure down
    } else {
      // No vertical movement
      if (x > 0) return Direction.E; // Pure right
      if (x < 0) return Direction.W; // Pure left
      return defaultDir; // No input
    }
  } else {
    // Grid-aligned (isometric): WASD follows grid directions
    // W (up) → NE, A (left) → NW, S (down) → SW, D (right) → SE
    if (y < 0) {
      // Moving up (north on grid)
      if (x > 0) return Direction.NE; // NE
      if (x < 0) return Direction.NW; // NW
      return Direction.NE; // Pure up-grid = NE
    } else if (y > 0) {
      // Moving down (south on grid)
      if (x > 0) return Direction.SE; // SE
      if (x < 0) return Direction.SW; // SW
      return Direction.SW; // Pure down-grid = SW
    } else {
      // No vertical movement
      if (x > 0) return Direction.SE; // Right = SE
      if (x < 0) return Direction.NW; // Left = NW
      return defaultDir; // No input
    }
  }
}

/**
 * Convert a Direction to a readable name.
 * @param dir - Direction enum value
 * @returns Human-readable direction name
 */
export function directionName(dir: Direction): string {
  const names: Record<Direction, string> = {
    [Direction.NW]: 'NW',
    [Direction.N]: 'N',
    [Direction.NE]: 'NE',
    [Direction.W]: 'W',
    [Direction.E]: 'E',
    [Direction.SW]: 'SW',
    [Direction.S]: 'S',
    [Direction.SE]: 'SE',
  };
  return names[dir] ?? 'Unknown';
}

/**
 * Get the opposite direction.
 * @param dir - Direction to reverse
 * @returns The opposite direction
 *
 * @example
 * const opposite = oppositeDirection(Direction.N); // Direction.S
 */
export function oppositeDirection(dir: Direction): Direction {
  return (dir + 4) % 8;
}

/**
 * Rotate a direction clockwise by 45 degrees.
 * @param dir - Direction to rotate
 * @param steps - Number of 45-degree steps (default: 1)
 * @returns The rotated direction
 *
 * @example
 * const rotated = rotateDirection(Direction.N, 2); // Direction.E
 */
export function rotateDirection(dir: Direction, steps: number = 1): Direction {
  return (dir + steps) % 8;
}
