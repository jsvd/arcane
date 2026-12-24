/// MSDF (Multi-channel Signed Distance Field) font support.
///
/// MSDF fonts encode distance-to-edge information in RGB channels, enabling
/// resolution-independent text rendering with crisp edges at any scale.
/// Outlines and shadows are mathematical operations on the distance field.
///
/// This file generates the atlas of the built-in font from CP437 8x8 bitmap data. Other atlases
/// are images. All glyph metrics are in runtime/rendering/msdf-metrics.ts.
///
/// The MSDF shader computes median(R, G, B), then uses smoothstep for anti-aliased edges.

/// The MSDF fragment shader source (used with ShaderStore::create).
/// This is the fragment portion only; the standard vertex preamble and
/// ShaderParams uniform are prepended by the ShaderStore automatically.
pub const MSDF_FRAGMENT_SOURCE: &str = include_str!("shaders/msdf.wgsl");

// ============================================================================
// Built-in MSDF font generation from CP437 bitmap data
// ============================================================================

/// Distance field padding (pixels around each glyph in the atlas).
const SDF_PAD: u32 = 4;
/// Glyph cell size in the source bitmap.
const SRC_GLYPH_W: u32 = 8;
const SRC_GLYPH_H: u32 = 8;
/// Output glyph cell size in the MSDF atlas (source + 2*padding).
const DST_GLYPH_W: u32 = SRC_GLYPH_W + 2 * SDF_PAD;
const DST_GLYPH_H: u32 = SRC_GLYPH_H + 2 * SDF_PAD;
/// Atlas layout: 16 columns x 6 rows = 96 glyphs (ASCII 32-127).
const ATLAS_COLS: u32 = 16;
const ATLAS_ROWS: u32 = 6;
/// Distance field range in pixels.
const DIST_RANGE: f32 = 4.0;

/// Generate the atlas of the built-in font. Returns its RGBA pixels, width and height.
/// R, G and B hold the distance field.
pub fn generate_builtin_msdf_font() -> (Vec<u8>, u32, u32) {
    let atlas_w = ATLAS_COLS * DST_GLYPH_W;
    let atlas_h = ATLAS_ROWS * DST_GLYPH_H;

    // First, decode the bitmap font into a boolean grid
    let font_data = super::font::generate_builtin_font();
    let (bmp_pixels, bmp_w, _bmp_h) = font_data;

    let mut atlas_pixels = vec![0u8; (atlas_w * atlas_h * 4) as usize];

    for glyph_idx in 0..96u32 {
        let src_col = glyph_idx % 16;
        let src_row = glyph_idx / 16;
        let src_base_x = src_col * SRC_GLYPH_W;
        let src_base_y = src_row * SRC_GLYPH_H;

        let dst_col = glyph_idx % ATLAS_COLS;
        let dst_row = glyph_idx / ATLAS_COLS;
        let dst_base_x = dst_col * DST_GLYPH_W;
        let dst_base_y = dst_row * DST_GLYPH_H;

        // Extract source bitmap as boolean array
        let mut src_bits = [[false; SRC_GLYPH_W as usize]; SRC_GLYPH_H as usize];
        for py in 0..SRC_GLYPH_H {
            for px in 0..SRC_GLYPH_W {
                let bmp_offset =
                    (((src_base_y + py) * bmp_w + (src_base_x + px)) * 4 + 3) as usize;
                src_bits[py as usize][px as usize] = bmp_pixels[bmp_offset] > 0;
            }
        }

        // For each pixel in the destination cell, compute signed distance
        for dy in 0..DST_GLYPH_H {
            for dx in 0..DST_GLYPH_W {
                // Position relative to source glyph (accounting for padding)
                let sx = dx as f32 - SDF_PAD as f32 + 0.5;
                let sy = dy as f32 - SDF_PAD as f32 + 0.5;

                // Compute signed distance to nearest edge
                let dist = compute_signed_distance(&src_bits, sx, sy);

                // Normalize distance to 0-1 range (0.5 = on edge)
                let normalized = 0.5 + dist / (2.0 * DIST_RANGE);
                let clamped = normalized.clamp(0.0, 1.0);
                let byte_val = (clamped * 255.0) as u8;

                let out_x = dst_base_x + dx;
                let out_y = dst_base_y + dy;
                let offset = ((out_y * atlas_w + out_x) * 4) as usize;

                // For a pseudo-MSDF, encode the same distance in all 3 channels.
                // True MSDF would use different edge segments per channel, but for
                // the CP437 bitmap font this gives excellent results with the
                // median shader.
                atlas_pixels[offset] = byte_val;     // R
                atlas_pixels[offset + 1] = byte_val; // G
                atlas_pixels[offset + 2] = byte_val; // B
                atlas_pixels[offset + 3] = 255;      // A (always opaque)
            }
        }
    }

    (atlas_pixels, atlas_w, atlas_h)
}

/// Compute the signed distance from point (sx, sy) to the nearest edge in the bitmap.
/// Positive = inside the glyph, negative = outside.
fn compute_signed_distance(bits: &[[bool; 8]; 8], sx: f32, sy: f32) -> f32 {
    let w = SRC_GLYPH_W as i32;
    let h = SRC_GLYPH_H as i32;

    // Determine if the sample point is inside or outside
    let ix = sx.floor() as i32;
    let iy = sy.floor() as i32;
    let inside = if ix >= 0 && ix < w && iy >= 0 && iy < h {
        bits[iy as usize][ix as usize]
    } else {
        false
    };

    // Find minimum distance to any edge transition
    let mut min_dist_sq = f32::MAX;

    // Check distance to every pixel boundary that represents an edge
    // An edge exists between adjacent pixels where one is filled and one is empty
    for py in -1..=h {
        for px in -1..=w {
            let is_filled = if px >= 0 && px < w && py >= 0 && py < h {
                bits[py as usize][px as usize]
            } else {
                false
            };

            // Check right neighbor
            let right_filled = if (px + 1) >= 0 && (px + 1) < w && py >= 0 && py < h {
                bits[py as usize][(px + 1) as usize]
            } else {
                false
            };

            if is_filled != right_filled {
                // Vertical edge at x = px+1
                let edge_x = (px + 1) as f32;
                let edge_y_min = py as f32;
                let edge_y_max = (py + 1) as f32;
                let dist_sq = point_to_segment_dist_sq(
                    sx, sy, edge_x, edge_y_min, edge_x, edge_y_max,
                );
                if dist_sq < min_dist_sq {
                    min_dist_sq = dist_sq;
                }
            }

            // Check bottom neighbor
            let bottom_filled = if px >= 0 && px < w && (py + 1) >= 0 && (py + 1) < h {
                bits[(py + 1) as usize][px as usize]
            } else {
                false
            };

            if is_filled != bottom_filled {
                // Horizontal edge at y = py+1
                let edge_y = (py + 1) as f32;
                let edge_x_min = px as f32;
                let edge_x_max = (px + 1) as f32;
                let dist_sq = point_to_segment_dist_sq(
                    sx, sy, edge_x_min, edge_y, edge_x_max, edge_y,
                );
                if dist_sq < min_dist_sq {
                    min_dist_sq = dist_sq;
                }
            }
        }
    }

    let dist = min_dist_sq.sqrt();
    if inside { dist } else { -dist }
}

/// Squared distance from point (px, py) to line segment (x1, y1)-(x2, y2).
fn point_to_segment_dist_sq(px: f32, py: f32, x1: f32, y1: f32, x2: f32, y2: f32) -> f32 {
    let dx = x2 - x1;
    let dy = y2 - y1;
    let len_sq = dx * dx + dy * dy;

    if len_sq < 1e-10 {
        // Degenerate segment (point)
        let ex = px - x1;
        let ey = py - y1;
        return ex * ex + ey * ey;
    }

    let t = ((px - x1) * dx + (py - y1) * dy) / len_sq;
    let t = t.clamp(0.0, 1.0);

    let closest_x = x1 + t * dx;
    let closest_y = y1 + t * dy;

    let ex = px - closest_x;
    let ey = py - closest_y;
    ex * ex + ey * ey
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_msdf_font_generates() {
        let (pixels, w, h) = generate_builtin_msdf_font();
        assert_eq!(w, ATLAS_COLS * DST_GLYPH_W);
        assert_eq!(h, ATLAS_ROWS * DST_GLYPH_H);
        assert_eq!(pixels.len(), (w * h * 4) as usize);
    }

    #[test]
    fn builtin_msdf_distance_field_correctness() {
        let (pixels, w, _h) = generate_builtin_msdf_font();
        // Check that the 'A' glyph has varying distance values (not all zero or all 255).
        // 'A' = glyph 33 (65 - 32), at col=1 row=2 in the atlas.
        // The CP437 font has thin 1-2px strokes, so interior distances are small.
        // With distance_range=4.0, the normalized range is 0.5 +/- dist/(2*4).
        // A pixel 1.0 units inside the stroke gives value ~0.5 + 1.0/8.0 = ~0.625 = ~159.
        let glyph_x = 1 * DST_GLYPH_W;
        let glyph_y = 2 * DST_GLYPH_H;

        let mut has_outside = false;  // < 110 (clearly outside)
        let mut has_edge = false;     // 110..170 (near edge, ~128 = on edge)
        let mut has_inside = false;   // > 140 (inside the stroke)

        for py in 0..DST_GLYPH_H {
            for px in 0..DST_GLYPH_W {
                let offset = (((glyph_y + py) * w + (glyph_x + px)) * 4) as usize;
                let val = pixels[offset]; // R channel
                if val < 110 { has_outside = true; }
                if val > 110 && val < 170 { has_edge = true; }
                if val > 140 { has_inside = true; }
            }
        }

        assert!(has_outside, "'A' glyph should have outside distance values");
        assert!(has_edge, "'A' glyph should have edge distance values");
        assert!(has_inside, "'A' glyph should have inside distance values");
    }

    #[test]
    fn space_glyph_is_outside() {
        let (pixels, w, _h) = generate_builtin_msdf_font();
        // Space is glyph 0 at col=0, row=0. All source pixels are empty,
        // so the SDF should be all "outside" (values < 128) in the padded center region.
        let glyph_x = 0;
        let glyph_y = 0;

        // Center of the glyph (away from edges of neighboring glyphs)
        let cx = glyph_x + DST_GLYPH_W / 2;
        let cy = glyph_y + DST_GLYPH_H / 2;
        let offset = ((cy * w + cx) * 4) as usize;
        let val = pixels[offset];
        assert!(val < 128, "Space center should be outside (val={val}, expected < 128)");
    }

    #[test]
    fn point_to_segment_distance() {
        // Point at origin, segment from (1,0) to (1,1) -> distance = 1
        let d = point_to_segment_dist_sq(0.0, 0.5, 1.0, 0.0, 1.0, 1.0);
        assert!((d - 1.0).abs() < 0.001);

        // Point on segment -> distance = 0
        let d = point_to_segment_dist_sq(0.5, 0.0, 0.0, 0.0, 1.0, 0.0);
        assert!(d < 0.001);
    }
}
