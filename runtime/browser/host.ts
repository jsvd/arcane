import { createHeadlessHost, withFileKeys } from "../host/headless.ts";
import type { Asset, FrameInput, FrameOutput, Host, TextureState } from "../host/types.ts";
import type { StorageBackend } from "../persistence/types.ts";
import type { AudioPlayer } from "./audio.ts";
import { isEffect } from "./effects.ts";
import { bitmapFont, distanceFont } from "./font.ts";
import { MISSING } from "./renderer.ts";
import type { Renderer, Sampling } from "./renderer.ts";
import { unsupportedAsset, unsupportedInFrame } from "./unsupported.ts";
import type { Unsupported } from "./unsupported.ts";

/** What a page gives the host. Tests give something simpler. */
export type PageParts = {
  /** The input of the frame that starts now. */
  readInput(): FrameInput;
  renderer: Renderer;
  audio: Pick<AudioPlayer, "add" | "remove" | "run" | "takeEnded">;
  storage: StorageBackend;
  /** The glyphs of the built-in font, 8 bytes each. */
  glyphs: Uint8Array;
  /** Text files of the game, fetched before it starts, because `readText` answers at once. */
  texts: ReadonlyMap<string, string>;
  /** Start to download a file of the game. Rejects if it is not there. */
  fetchFile(path: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; blob(): Promise<unknown> }>;
  decodeImage(blob: unknown): Promise<{ width: number; height: number }>;
  /** Put these around the picture, and draw it so that this much fits. Said for every frame. */
  arrange(layout: Pick<FrameOutput, "touchControls" | "minViewport" | "maxPixelRatio" | "background" | "fullscreen">): void;
  /** Called once for each thing that the game uses and this host cannot do. */
  unsupported(what: Unsupported): void;
  /** Something of the game is broken, such as a missing file. The game goes on. */
  fail(message: string): void;
};

/** The host of a game in a web page. */
export function createPageHost(page: PageParts): Host {
  const { renderer, audio, fail } = page;
  /** It hands out IDs, in the order of the other hosts. */
  const ids = createHeadlessHost({});
  const loaded = new Set<string>();
  const reported = new Set<string>();
  const report = (what: Unsupported | null) => {
    if (!what || reported.has(what.feature)) return;
    reported.add(what.feature);
    page.unsupported(what);
  };
  let input = page.readInput();

  /** The images from files, by the ID of their texture. */
  const images = new Map<number, TextureState>();
  /** Images from the background that wait for the GPU. */
  const arrived: { pixels: number; add: () => void }[] = [];
  const loadImage = (id: number, path: string, sampling: Sampling, background = false) => {
    const broken = (error: unknown) => {
      if (!images.has(id)) return;
      images.set(id, "failed");
      fail(`The image "${path}" cannot be shown. ${error}`);
      // Distances and normals have no color that would be loud
      if (sampling.srgb) renderer.addPixels(id, MISSING, sampling);
    };
    images.set(id, "loading");
    page.fetchFile(path).then((file) => file.blob()).then(page.decodeImage).then((image) => {
      const add = () => {
        if (!images.has(id)) return; // Given back meanwhile
        try {
          images.set(id, renderer.addImage(id, image, sampling) ? "loaded" : "failed");
        } catch (error) {
          broken(error);
        }
      };
      if (background) arrived.push({ pixels: image.width * image.height, add });
      else add();
    }).catch(broken);
  };
  /** Give the GPU some of the images that arrived from the background, so that no frame takes long. As add_arrived in Rust. */
  const addArrived = () => {
    let pixels = 0;
    while (arrived.length && pixels < 2048 * 2048) {
      const next = arrived.shift()!;
      pixels += next.pixels;
      next.add();
    }
  };

  function start(id: number, asset: Asset): void {
    const crisp = { smooth: false, srgb: true };
    const distances = { smooth: true, srgb: false };
    switch (asset.type) {
      case "image": {
        const smooth = asset.filtering === "linear";
        return loadImage(id, asset.path, asset.red ? { smooth, srgb: false, red: true } : { smooth, srgb: !asset.raw }, asset.background);
      }
      case "color":
        return renderer.addPixels(id, { width: 1, height: 1, rgba: new Uint8Array([asset.r, asset.g, asset.b, asset.a]) }, crisp);
      case "pixels":
        return renderer.addPixels(id, { ...asset, rgba: asset.rgba.slice() }, { smooth: asset.filtering === "linear", srgb: !asset.raw });
      case "bitmap-font": return renderer.addPixels(id, bitmapFont(page.glyphs), crisp);
      case "msdf-atlas":
        if (asset.path === undefined) return renderer.addPixels(id, distanceFont(page.glyphs), distances);
        return loadImage(id, asset.path, distances);
      case "material": return renderer.addMaterial(id, asset);
      case "mesh": return renderer.addMesh(id, asset);
      case "target": return renderer.addTarget(id, asset.width, asset.height, asset.filtering);
      case "effect": return isEffect(asset.effect) ? renderer.addEffect(id, asset.effect) : undefined; // Reported above
      case "shader": return renderer.addShader(id, asset.name, asset.source);
      case "msdf-shader": return renderer.addShader(id, "msdf");
      case "sound": return audio.add(id, page.fetchFile(asset.path).then((file) => file.arrayBuffer()), asset.path);
      case "sound-bytes": return audio.add(id, Promise.resolve(asset.bytes.slice().buffer), asset.name);
    }
  }

  return {
    readFrame: () => input = { ...page.readInput(), soundsEnded: audio.takeEnded() },
    submitFrame(frame) {
      for (const what of unsupportedInFrame(frame)) report(what);
      page.arrange(frame);
      addArrived();
      renderer.render(frame, input);
      audio.run(frame.audio);
    },
    load(asset) {
      const id = ids.load(asset);
      report(unsupportedAsset(asset));
      const key = `${asset.type}:${id}`;
      if (!loaded.has(key)) start(id, asset);
      loaded.add(key);
      return id;
    },
    textureState: (id) => images.get(id) ?? "loaded",
    release(kind, id) {
      ids.release(kind, id);
      if (kind === "texture") {
        images.delete(id);
        renderer.removeTexture(id);
      } else if (kind === "target") renderer.removeTarget(id);
      else if (kind === "sound") audio.remove(id);
      else renderer.removeEffect(id);
    },
    readText(path) {
      const text = page.texts.get(path);
      if (text === undefined) throw new Error(`"${path}" is not in this build. Build it with --include ${path}`);
      return text;
    },
    storage: withFileKeys(page.storage),
  };
}
