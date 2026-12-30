import type { TextureId } from "./types.ts";
import type { Color } from "../ui/types.ts";
import { host } from "../host/index.ts";
import type { TextureState } from "../host/types.ts";
import { _refuseDeviceInRule } from "../sim/rule-scope.ts";

/**
 * Load a texture from a PNG or WebP file. Returns an opaque texture handle.
 * Caches by path, filtering and format -- loading the same one twice returns the same handle.
 *
 * @param path - A PNG or WebP file, relative to the folder of the entry file: from `src/visual.ts`, "assets/hero.png" is
 *   `src/assets/hero.png`. If it cannot be read, the terminal says why and everything drawn with it is pink.
 * @param options - Optional texture loading options.
 * @param options.filtering - Texture filtering mode. Default: "nearest" (crisp pixels).
 * @param options.format - `"r8"` is for values that a shader reads, such as numbers of colors, and not for colors. It keeps
 *   only red, as it is in the file, in one byte for each pixel in place of four. Do not save the file as a gray PNG: an
 *   iPhone changes its values. A lossless WebP, a PNG with a palette and one with RGB keep them. In a shader,
 *   `textureLoad(t_diffuse, at, 0).r` is the value divided by 255, and without a shader the picture is red.
 *   Default: "rgba8".
 * @returns Texture handle for use with drawSprite(), createTilemap(), etc.
 *
 * **Filtering modes:**
 * - `"nearest"` (default) — Crisp, pixel-perfect. Use for pixel art, retro games, UI.
 * - `"linear"` — Smooth, blended. Use for gradients, photos, pre-rendered 3D sprites.
 *
 * @example Pixel art (crisp edges, default)
 * const heroTex = loadTexture("assets/hero.png");
 * drawSprite({ textureId: heroTex, x: 0, y: 0, w: 32, h: 32 });
 *
 * @example Smooth gradient
 * const skyTex = loadTexture("assets/sky-gradient.png", { filtering: "linear" });
 * drawSprite({ textureId: skyTex, x: 0, y: 0, w: 800, h: 600 });
 */
export function loadTexture(
  path: string,
  options?: { filtering?: "nearest" | "linear"; format?: "rgba8" | "r8" }
): TextureId {
  return image(path, options);
}

/** @internal Name of the white texture that shows its tint as a plain color. Recorded frames know it by this. */
export const PLAIN = "__plain";

/**
 * Create a 1x1 solid-color texture. Useful for rectangles, placeholder sprites,
 * and UI elements. Cached by name -- creating the same name twice returns the same handle.
 *
 * @param name - Unique name for caching (e.g. "red", "health-green").
 * @param color - Color with 0.0-1.0 RGBA components. Use rgb() to create from 0-255 values.
 * @returns Texture handle for use with drawSprite().
 *
 * @example
 * const redTex = createSolidTexture("red", { r: 1, g: 0, b: 0, a: 1 });
 * drawSprite({ textureId: redTex, x: 10, y: 10, w: 50, h: 50 });
 */
export function createSolidTexture(
  name: string,
  color: Color,
): TextureId {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const a = Math.round((color.a ?? 1) * 255);
  return known(host.load({ type: "color", name, r, g, b, a }), `"${name}"`);
}

/**
 * Upload a raw RGBA pixel buffer as a texture. Cached by name and filtering --
 * uploading the same one twice returns the existing handle.
 *
 * @param name - Unique name for caching (e.g. "__circle_64").
 * @param w - Texture width in pixels.
 * @param h - Texture height in pixels.
 * @param pixels - RGBA pixel data (Uint8Array of length w * h * 4).
 * @param options - Optional, as for {@link loadTexture}.
 * @param options.filtering - `"nearest"` (default) keeps pixels crisp. `"linear"` is for round things that are drawn at another size.
 * @returns Texture handle for use with drawSprite().
 */
export function uploadRgbaTexture(
  name: string,
  w: number,
  h: number,
  pixels: Uint8Array,
  options?: { filtering?: "nearest" | "linear" },
): TextureId {
  const id = host.load({ type: "pixels", name, width: w, height: h, rgba: pixels, filtering: options?.filtering ?? "nearest" });
  return known(id, `"${name}"`);
}

// --- Giving textures back ---

/** What {@link unloadTexture} takes, with a name for messages. */
const names = new Map<TextureId, string>();
/** Textures that were given back. The value says whether that was reported when somebody drew one. */
const released = new Map<TextureId, { name: string; reported: boolean }>();

function known(id: TextureId, name: string): TextureId {
  names.set(id, name);
  return id;
}

/**
 * Free the memory of a texture. For pictures that only one part of a game needs, when that part ends. A picture of
 * 2048 by 2048 pixels takes 16 MB, however small its file is.
 *
 * **It is gone for everybody.** `loadTexture()` gives the same number to all who ask for a file, so give back only what
 * nobody draws any more. Who still draws it sees pink, and the terminal says which texture it was. Giving it back twice
 * does nothing.
 *
 * Loading the file again gives a new number, so ask `loadTexture()` again and do not keep the old one.
 *
 * @param id - From loadTexture(), createSolidTexture() or uploadRgbaTexture(). For a render target, there is destroyRenderTarget().
 *
 * @example
 * // From one level to the next. What both use stays
 * for (const path of HARBOR) if (!FOREST.includes(path)) unloadTexture(loadTexture(path));
 * preloadTextures(FOREST);
 */
export function unloadTexture(id: TextureId): void {
  if (released.has(id)) return;
  const name = names.get(id);
  if (name === undefined) {
    throw new Error(`unloadTexture(): ${id} is not from loadTexture(), createSolidTexture() or uploadRgbaTexture(). ` +
      "destroyRenderTarget() frees a render target");
  }
  names.delete(id);
  for (const [path, ids] of byPath) if (ids.delete(id) && !ids.size) byPath.delete(path);
  released.set(id, { name, reported: false });
  host.release("texture", id);
}

/** @internal What to draw in place of a texture that was given back. Undefined for all others. */
export function _pinkFor(id: TextureId): TextureId | undefined {
  const texture = released.get(id);
  if (!texture) return undefined;
  if (!texture.reported) {
    texture.reported = true;
    console.warn(`[arcane] Texture ${id}, ${texture.name}, is drawn after unloadTexture(). It is shown in pink. ` +
      "Load it again, and use the number that this gives");
  }
  return createSolidTexture("__released", { r: 1, g: 0, b: 1, a: 1 });
}

// --- Loading while the game goes on ---

/** The textures of each file that was asked for here. One for each filtering and format. */
const byPath = new Map<string, Set<TextureId>>();
/** What the last preloadTextures() asked for. */
let wanted: string[] = [];

/**
 * Load textures while the game goes on. Returns at once. Ask {@link getLoadingProgress} in each frame, and draw a
 * loading screen until it is 1.
 *
 * {@link loadTexture} for one of them gives the texture afterwards. In the window, it waits for one that is not there
 * yet. In a browser, everything loads while the game goes on, and what is not there yet is not drawn.
 *
 * @param paths - PNG or WebP files, as for loadTexture().
 * @param options - Have to be the same as for loadTexture(), because each filtering and format is a texture of its own.
 *
 * @example
 * preloadTextures(["assets/boss.webp", "assets/tower.webp"]);
 * game.onFrame(() => {
 *   const progress = getLoadingProgress();
 *   if (progress < 1) return drawBar(100, 280, 600, 40, progress);
 *   drawSprite({ textureId: loadTexture("assets/boss.webp"), x: 0, y: 0, w: 512, h: 512 });
 * });
 */
export function preloadTextures(
  paths: readonly string[],
  options?: { filtering?: "nearest" | "linear"; format?: "rgba8" | "r8" },
): void {
  wanted = [...new Set(paths)];
  for (const path of wanted) image(path, options, true);
}

/**
 * Whether the texture of a file is there and can be drawn. False while it loads, if the file cannot be shown, and if
 * nobody asked for it. Tests and commands without a window do not look at files, and say true for all that was asked for.
 *
 * @param path - A file that loadTexture() or preloadTextures() was asked for. If it was asked for in several ways, all have to be there.
 */
export function isTextureLoaded(path: string): boolean {
  _refuseDeviceInRule("isTextureLoaded");
  return byPath.has(path) && stateOf(path) === "loaded";
}

/**
 * How much of the last {@link preloadTextures} is done, from 0 to 1, with frame sheets that were asked for after it. A file that cannot be shown is done too, so that a
 * loading screen always ends. {@link getFailedTextures} names those. 1 if nothing was asked for.
 */
export function getLoadingProgress(): number {
  _refuseDeviceInRule("getLoadingProgress");
  if (!wanted.length) return 1;
  return wanted.filter((path) => stateOf(path) !== "loading").length / wanted.length;
}

/** Files that were asked for and cannot be shown. The terminal, or the console of a browser, says why. They are drawn in pink. */
export function getFailedTextures(): string[] {
  _refuseDeviceInRule("getFailedTextures");
  return [...byPath.keys()].filter((path) => stateOf(path) === "failed");
}

/** @internal A page of a frame sheet. In the background, a loading screen counts it. */
export function _loadPage(path: string, background: boolean): TextureId {
  if (background && !wanted.includes(path)) wanted.push(path);
  return image(path, { format: "r8" }, background);
}

/** @internal */
export function _isLoading(id: TextureId): boolean {
  _refuseDeviceInRule("isFrameSheetReady");
  return !released.has(id) && host.textureState(id) === "loading";
}

function image(
  path: string, { filtering = "nearest", format }: NonNullable<Parameters<typeof loadTexture>[1]> = {}, background = false,
): TextureId {
  const id = host.load({ type: "image", path, filtering, ...(background && { background }), ...(format === "r8" && { red: true }) });
  const ids = byPath.get(path);
  if (ids) ids.add(id);
  else byPath.set(path, new Set([id]));
  return known(id, `"${path}"`);
}

/** Of all textures of a file together. */
function stateOf(path: string): TextureState {
  // Without any, it was given back meanwhile, and nobody has to wait for it
  const states = [...byPath.get(path) ?? []].map((id) => host.textureState(id));
  return states.find((state) => state !== "loaded") ?? "loaded";
}
