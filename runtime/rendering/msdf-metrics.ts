import type { MSDFGlyph } from "./text.ts";

/** What a font needs besides its atlas. Sizes are in pixels at `fontSize`. */
export type MSDFMetrics = {
  fontSize: number;
  lineHeight: number;
  /** Distance in atlas pixels over which the field fades from inside to outside. */
  distanceRange: number;
  /** By Unicode code point. */
  glyphs: ReadonlyMap<number, MSDFGlyph>;
};

/** @internal The atlas that core/src/renderer/msdf.rs generates: ASCII 32 to 127 in 16 columns and 6 rows. */
export function builtinMetrics(): MSDFMetrics {
  const glyphs = new Map<number, MSDFGlyph>();
  for (let i = 0; i < 96; i++) {
    glyphs.set(i + 32, {
      char: i + 32, advance: 8, width: 8, height: 8, offsetX: 0, offsetY: 0,
      uv: [(i % 16) / 16, Math.floor(i / 16) / 6, 1 / 16, 1 / 6],
    });
  }
  return { fontSize: 8, lineHeight: 8, distanceRange: 4, glyphs };
}

/** @internal Read the JSON that msdf-bmfont or msdf-atlas-gen writes next to an atlas. */
export function parseMetrics(json: string): MSDFMetrics {
  let data: any;
  try {
    data = JSON.parse(json);
  } catch (error) {
    throw new Error(`Cannot read MSDF font metrics: ${(error as Error).message}`);
  }
  if (Array.isArray(data?.chars) && data.common) return parseBmfont(data);
  if (Array.isArray(data?.glyphs) && data.atlas) return parseAtlasGen(data);
  throw new Error("Cannot read MSDF font metrics: expected the JSON of msdf-bmfont or msdf-atlas-gen");
}

function parseBmfont({ info, common, distanceField, chars }: any): MSDFMetrics {
  const fontSize = info?.size ?? 32;
  const glyphs = new Map<number, MSDFGlyph>();
  for (const { id, x, y, width, height, xoffset = 0, yoffset = 0, xadvance = width } of chars) {
    glyphs.set(id, {
      char: id, advance: xadvance, width, height, offsetX: xoffset, offsetY: yoffset,
      uv: [x / common.scaleW, y / common.scaleH, width / common.scaleW, height / common.scaleH],
    });
  }
  return {
    fontSize,
    lineHeight: common.lineHeight ?? fontSize * 1.2,
    distanceRange: distanceField?.distanceRange ?? 4,
    glyphs,
  };
}

const NO_BOUNDS = { left: 0, right: 0, top: 0, bottom: 0 };

/** Its glyph sizes are in units of the font size. Characters without a shape have no bounds. */
function parseAtlasGen({ atlas, metrics, glyphs: entries }: any): MSDFMetrics {
  const fontSize = atlas.size ?? 32;
  const glyphs = new Map<number, MSDFGlyph>();
  for (const { unicode, advance = 0, atlasBounds: a = NO_BOUNDS, planeBounds: p = NO_BOUNDS } of entries) {
    glyphs.set(unicode, {
      char: unicode,
      advance: advance * fontSize,
      width: (p.right - p.left) * fontSize,
      height: (p.top - p.bottom) * fontSize,
      offsetX: p.left * fontSize,
      offsetY: p.top * fontSize,
      uv: [
        a.left / atlas.width, a.top / atlas.height,
        (a.right - a.left) / atlas.width, (a.bottom - a.top) / atlas.height,
      ],
    });
  }
  return {
    fontSize,
    lineHeight: fontSize * (metrics?.lineHeight ?? 1.2),
    distanceRange: atlas.distanceRange ?? 4,
    glyphs,
  };
}
