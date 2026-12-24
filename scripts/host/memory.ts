// A second implementation of the host interface, with no Rust in it. It draws nothing.
// It follows the native host's ID order and font metrics, so its frames can be compared byte for byte.
import type { Font, FrameInput, Host } from "./host.ts";

const NO_KEYS: ReadonlySet<string> = new Set();

export type MemoryHost = Host & {
  /** Keys to report as pressed on the next frame only. */
  press(...keys: string[]): void;
};

export function createMemoryHost(dt = 1 / 60): MemoryHost {
  const textures = new Map<string, number>();
  const texture = (key: string) => {
    if (!textures.has(key)) textures.set(key, textures.size + 1);
    return textures.get(key)!;
  };
  let camera = { x: 0, y: 0, zoom: 1 };
  let pressed = NO_KEYS;

  return {
    press(...keys) { pressed = new Set(keys); },
    readFrame(): FrameInput {
      const keys = pressed;
      pressed = NO_KEYS;
      return {
        dt, viewport: { width: 800, height: 600, scale: 1 }, camera,
        mouse: { x: 0, y: 0, down: 0, pressed: 0 }, keysDown: keys, keysPressed: keys,
      };
    },
    submitFrame(output) { camera = output.camera ?? camera; },
    loadTexture: (path) => texture(`file:${path}`),
    solidTexture: (name) => texture(`solid:${name}`),
    builtinFont: () => builtinFont(texture("font")),
  };
}

/** Metrics of the 16 by 6 atlas that core/src/renderer/msdf.rs generates. */
function builtinFont(textureId: number): Font {
  const shaderPool = [1, 2, 3, 4, 5, 6, 7, 8];
  return {
    fontId: 1, textureId, shaderId: 1, shaderPool, fontSize: 8, lineHeight: 8, distanceRange: 4,
    glyphs: (text) => [...text].map((c) => c.codePointAt(0)!).filter((c) => c >= 32 && c < 128)
      .map((char) => ({
        char, advance: 8, width: 8, height: 8, offsetX: 0, offsetY: 0,
        uv: [(char - 32) % 16 / 16, Math.floor((char - 32) / 16) / 6, 1 / 16, 1 / 6],
      })),
  };
}
