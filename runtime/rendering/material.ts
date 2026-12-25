import type { MaterialId, TextureId } from "./types.ts";
import { host } from "../host/index.ts";

/**
 * An image for a material channel: the path of a PNG, or pixels. Pixels are cached by name, as
 * in `uploadRgbaTexture()`.
 */
export type MaterialImage =
  | string
  | { name: string; width: number; height: number; pixels: Uint8Array };

/**
 * What a material adds to the color texture of a sprite. Both images have the layout of that texture:
 * the UVs of a sprite or an atlas frame apply to them unchanged. They may be larger or smaller.
 * They are filtered like the color texture.
 */
export type MaterialOptions = {
  /**
   * Normal map: the direction that each pixel faces. Red is right, green is up in the image, blue is
   * towards the viewer, and 128 is zero, so `(128, 128, 255)` is flat. This is the OpenGL convention.
   * For a DirectX map, invert green. Values are used as they are, not as sRGB. Alpha is ignored.
   * Default: flat.
   */
  normal?: MaterialImage;
  /**
   * What each pixel gives off, as sRGB colors with straight alpha. It is added to the lit color, so
   * it shows in the dark. Lights and GI do not change it. The sprite's own alpha and opacity do.
   * Default: nothing.
   */
  emissive?: MaterialImage;
  /** Multiplies the emissive image. Default: 1. */
  emissiveIntensity?: number;
};

/** The largest texture that the engine asks a GPU for. */
const MAX_SIDE = 8192;

/**
 * Create a material: a normal map, an emissive map, or both. Any number of sprites and atlas frames
 * can share it. Equal options give the same handle.
 *
 * Point, spot and directional lights shade the normal map. Ambient light and GI reach the
 * surface as if it were flat. Emission does not light other sprites: use `addEmissive()` for that.
 * If an image cannot be loaded, that channel is absent and the log says why.
 *
 * @param options - The channels.
 * @returns Material handle for `materialId` in drawSprite(), atlas.draw() and createTilemap().
 *
 * @example
 * const wall = loadTexture("assets/wall.png");
 * const stone = createMaterial({ normal: "assets/wall-normal.png", emissive: "assets/wall-runes.png" });
 *
 * onFrame(() => {
 *   setAmbientLight(0.1, 0.1, 0.15);
 *   addPointLight(torch.x, torch.y, 200, 1, 0.7, 0.4);
 *   drawSprite({ textureId: wall, materialId: stone, x: 0, y: 0, w: 128, h: 128 });
 * });
 */
export function createMaterial(options: MaterialOptions): MaterialId {
  const { normal, emissive, emissiveIntensity = 1 } = options;
  if (!(emissiveIntensity >= 0 && emissiveIntensity < Infinity)) {
    throw new Error(`createMaterial(): emissiveIntensity is ${emissiveIntensity}. It has to be 0 or more`);
  }
  return host.load({
    type: "material",
    normal: load("normal", normal, true),
    emissive: load("emissive", emissive, false),
    emissiveIntensity,
  });
}

function load(channel: string, image: MaterialImage | undefined, raw: boolean): TextureId {
  if (image === undefined) return 0;
  if (typeof image === "string") return host.load({ type: "image", path: image, filtering: "nearest", raw });
  const { name, width, height, pixels } = image;
  const side = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE;
  if (!side(width) || !side(height)) {
    throw new Error(`createMaterial(): ${channel} "${name}" is ${width}x${height}. ` +
      `Each side has to be a whole number from 1 to ${MAX_SIDE}`);
  }
  if (pixels.length !== width * height * 4) {
    throw new Error(`createMaterial(): ${channel} "${name}" has ${pixels.length} bytes. ` +
      `${width}x${height} pixels of RGBA take ${width * height * 4}`);
  }
  return host.load({ type: "pixels", name, width, height, rgba: pixels, filtering: "nearest", raw });
}
