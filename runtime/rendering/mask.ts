import { drawMasked } from "../host/frame.ts";

/**
 * Limit what `draw` draws to an area.
 *
 * `area` draws the area. It is not shown. A pixel belongs to it if something there has an alpha of
 * at least 0.5, whatever the color. Use sprites, tiles, shapes or text with `font: getDefaultFont()`.
 * A `shaderId`, text in the default MSDF font and SDF shapes throw.
 *
 * Everything in `draw` is limited: sprites, shapes, text, tilemaps and SDF shapes, in the world and on
 * the screen. Its layers count together with those of the rest of the frame. On the same layer, masked
 * draws come after others of the same kind. Masks inside `draw` are limited to this one.
 *
 * A mask lasts for one frame. It belongs to the window or to the render target that is drawn into when
 * `withMask()` is called. Draws into another render target are not limited.
 *
 * @param area - Draws the area.
 * @param draw - Draws what is limited to it.
 * @param options.invert - Draw outside of the area instead. Default: false.
 *
 * @example
 * // A window into another place
 * withMask(() => drawCircle(200, 150, 60), () => drawTilemap(otherWorld));
 *
 * @example
 * // Cut a hole into the roof above the player
 * withMask(() => drawCircle(player.x, player.y, 48), () => drawSprite(roof), { invert: true });
 */
export function withMask(area: () => void, draw: () => void, options: { invert?: boolean } = {}): void {
  drawMasked(area, draw, options.invert ?? false);
}
