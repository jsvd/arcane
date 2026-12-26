/**
 * Lightweight entity handles: a position with a sprite.
 */

import type { Entity, EntityOptions, EntitySprite, DrawBodyOptions } from "./types.ts";
import type { Body } from "../physics/types.ts";
import { drawSprite } from "../rendering/sprites.ts";

/**
 * Create a lightweight game entity.
 *
 * Binds a world position to a sprite configuration. For things that fall and bounce, keep bodies in the state
 * of a game made with `defineGame`, and draw them with {@link drawBody}.
 *
 * @param x - Initial world X position.
 * @param y - Initial world Y position.
 * @param opts - Optional entity configuration (sprite, tag).
 * @returns A new Entity object.
 *
 * @example
 * const player = createEntity(100, 200, {
 *   sprite: { color: rgb(0, 128, 255), w: 32, h: 32 },
 *   tag: "player",
 * });
 */
export function createEntity(x: number, y: number, opts?: EntityOptions): Entity {
  return {
    x,
    y,
    angle: 0,
    sprite: opts?.sprite ?? null,
    tag: opts?.tag ?? "",
    active: true,
  };
}

/**
 * Draw all active entities that have sprite configurations.
 * Call once per frame during the render phase.
 *
 * Entities without a sprite or that are inactive are skipped.
 * If an entity sprite has a `color` but no `textureId`, a solid-color
 * texture is auto-created and cached.
 *
 * @param entities - Array of entities to draw.
 *
 * @example
 * drawEntities(entities);
 */
export function drawEntities(entities: Entity[]): void {
  for (const ent of entities) {
    if (!ent.active || !ent.sprite) continue;
    const s = ent.sprite;

    // Need either a textureId or a color
    if (!s.textureId && !s.color) continue;

    const offsetX = s.offsetX ?? -(s.w / 2);
    const offsetY = s.offsetY ?? -(s.h / 2);

    drawSprite({
      textureId: s.textureId,
      color: s.color,
      x: ent.x + offsetX,
      y: ent.y + offsetY,
      w: s.w,
      h: s.h,
      layer: s.layer ?? 0,
      rotation: s.rotation ?? ent.angle,
      flipX: s.flipX,
      flipY: s.flipY,
      opacity: s.opacity,
      blendMode: s.blendMode,
    });
  }
}

/**
 * Draw a sprite centered on a body of `physics`, turned as it is.
 *
 * @param body - From `getBody()` or `physics.bodies`.
 * @param opts - Sprite dimensions and visual options.
 *
 * @example
 * for (const body of state.physics.bodies) drawBody(body, { color: rgb(180, 120, 60), w: 40, h: 30, layer: 2 });
 */
export function drawBody(body: Pick<Body, "x" | "y" | "angle">, opts: DrawBodyOptions): void {
  drawSprite({
    ...opts,
    x: body.x - opts.w / 2,
    y: body.y - opts.h / 2,
    rotation: body.angle,
    originX: 0.5,
    originY: 0.5,
  });
}

/**
 * Mark an entity as inactive.
 *
 * After destruction the entity will be skipped by drawEntities()
 * and by the functions that find entities.
 *
 * @param entity - The entity to destroy.
 *
 * @example
 * destroyEntity(bullet);
 */
export function destroyEntity(entity: Entity): void {
  entity.active = false;
}

/**
 * Find the first active entity with a matching tag.
 *
 * @param entities - Array of entities to search.
 * @param tag - Tag string to match.
 * @returns The first matching active entity, or undefined.
 *
 * @example
 * const player = findEntity(entities, "player");
 * if (player) { ... }
 */
export function findEntity(entities: Entity[], tag: string): Entity | undefined {
  return entities.find((e) => e.active && e.tag === tag);
}

/**
 * Find all active entities with a matching tag.
 *
 * @param entities - Array of entities to search.
 * @param tag - Tag string to match.
 * @returns Array of matching active entities (may be empty).
 *
 * @example
 * const coins = findEntities(entities, "coin");
 * for (const coin of coins) { ... }
 */
export function findEntities(entities: Entity[], tag: string): Entity[] {
  return entities.filter((e) => e.active && e.tag === tag);
}
