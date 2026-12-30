/** How draws are packed. Apart from frame.ts, because a page needs it before there is a host. */

/** Four-byte values per sprite and floats per shape. Rust reads the same layouts in render_ops.rs. */
export const SPRITE_STRIDE = 21;
export const SHAPE_STRIDE = 12;
/**
 * Kinds of shapes. A shape is its kind, layer, r, g, b and a, then six numbers: the corners of a triangle, the ends and
 * thickness of a line, or the middle and radii of an ellipse. Rust reads them in frame_ops.rs.
 */
export const TRIANGLE = 0;
export const LINE = 1;
export const ELLIPSE = 2;

/** Straight pieces of a whole turn, at least. */
export const CIRCLE_SEGMENTS = 64;
/**
 * Straight pieces of a circle. They stay within an eighth of a unit of the round edge, up to a radius of 26,000. Hosts
 * make an ellipse of as many where a ring may touch it. As in core/src/renderer/geometry.rs.
 */
export const circleSegments = (radius: number): number =>
  Math.min(1024, Math.max(CIRCLE_SEGMENTS, Math.ceil(Math.PI * 2 * Math.sqrt(Math.abs(radius)))));
/** Values per place of a sprite: its position among the sprites, 1 if it is upright, then x0, y0, bottom, x1, y1, top. */
export const PLACE_STRIDE = 8;

/** The most boxes and lights of `lightSpace()` that a frame can hold. As in core/src/renderer/space_light.rs. */
export const MAX_SPACE_BOXES = 256;
export const MAX_SPACE_LIGHTS = 8;

/** The most lights without a height, of all kinds together. As in core/src/renderer/lighting.rs and shaders/sprite.wgsl. */
export const MAX_LIGHTS = 16;

/** Bits of a sprite's flags. */
export const FLIP_X = 1;
export const FLIP_Y = 2;
/** The sprite has a depth. */
export const HAS_DEPTH = 4;
/** UVs beyond the texture start it again. Without this, they go on with the pixels at its edge. */
export const REPEAT = 8;
/** Two bits of blend mode, so that it takes no slot of its own. */
export const BLEND_SHIFT = 4;
/** The material is above the other bits. */
export const MATERIAL_SHIFT = 6;
/** The top bit. The sprite is a mesh, and the slots of its UVs say which. */
export const HAS_MESH = 1 << 31;
