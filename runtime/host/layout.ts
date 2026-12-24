/** How draws are packed. Apart from frame.ts, because a page needs it before there is a host. */

/** Four-byte values per sprite and floats per shape. Rust reads the same layouts in render_ops.rs. */
export const SPRITE_STRIDE = 21;
export const SHAPE_STRIDE = 12;

/** Bits of a sprite's flags. */
export const FLIP_X = 1;
export const FLIP_Y = 2;
/** The sprite has a depth. */
export const HAS_DEPTH = 4;
export const TRANSLUCENT = 8;
/** Two bits of blend mode, so that it takes no slot of its own. */
export const BLEND_SHIFT = 4;
/** UVs beyond the texture start it again. Without this, they go on with the pixels at its edge. */
export const REPEAT = 64;
/** The material is above the other bits. */
export const MATERIAL_SHIFT = 7;
/** The top bit. The sprite is a mesh, and the slots of its UVs say which. */
export const HAS_MESH = 1 << 31;
