/** The shader of an SDF shape, as `generate_sdf_shader` in sdf.rs. Each expression and fill has one of its own. */
import type { SdfShape } from "../host/types.ts";
import { sdf } from "./native.ts";

/** Floats per shape: position, bounds, rotation, scale, opacity, two unused ones and the color. */
export const SDF_FLOATS = 12;

/** What the fill writes into its shader, in the order of the template. */
function fillNumbers({ fill, color, color2, fillParam, gradientScale, palette }: SdfShape): readonly number[] {
  switch (fill) {
    case "solid": return color;
    case "outline": case "glow": return [...color, fillParam];
    case "solid_outline": return [...color, ...color2, fillParam];
    case "gradient": return [...color, ...color2, fillParam, gradientScale];
    case "cosine_palette": return palette;
  }
}

/** Shapes with the same key share a shader. */
export const sdfKey = (shape: SdfShape): string => `${shape.fill} ${fillNumbers(shape)} ${shape.expr}`;

export function sdfShader(shape: SdfShape): string {
  const numbers = fillNumbers(shape);
  let next = 0;
  const fill = sdf.fills[shape.fill].replaceAll("{:.6}", () => Math.fround(numbers[next++]).toFixed(6));
  // The expression comes last and as a function, because it may hold anything
  return sdf.shader.replace("{fill_code}", fill).replace("{SDF_PRIMITIVES_WGSL}", sdf.primitives).replaceAll("{sdf_expr}", () => shape.expr);
}

export function sdfInstance({ x, y, bounds, rotation, scale, opacity, fill, color, palette }: SdfShape): readonly number[] {
  return [x, y, bounds, rotation, scale, opacity, 0, 0, ...(fill === "cosine_palette" ? [...palette.slice(0, 3), 1] : color)];
}
