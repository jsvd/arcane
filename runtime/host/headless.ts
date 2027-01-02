import type { Asset, Draws, FrameInput, FrameOutput, Host, MaterialAsset, MeshAsset } from "./types.ts";
import type { StorageBackend } from "../persistence/types.ts";
import { createMemoryStorage } from "../persistence/storage.ts";

/** A host without a window. It keeps IDs, saves and the last frame, and draws nothing. */
export interface HeadlessHost extends Host {
  /** What the next frame reads. */
  input: FrameInput;
  /** A copy of the frame that was submitted last. */
  readonly lastFrame: FrameOutput | null;
  /** What {@link Host.load} was asked for when it returned this texture or render target. */
  texture(id: number): Asset | undefined;
  /** What {@link Host.load} was asked for when it returned this material. */
  material(id: number): MaterialAsset | undefined;
  /** What {@link Host.load} was asked for when it returned this mesh. */
  mesh(id: number): MeshAsset | undefined;
  /** The path of a sound that {@link Host.load} returned. */
  soundPath(id: number): string | undefined;
  /** Paths of the images and sounds that the game asked for. Nothing looks whether they exist. */
  readonly files: ReadonlySet<string>;
  /** Names of the effects that are on, by ID. */
  readonly effects: ReadonlyMap<number, string>;
}

/** Nothing held, nothing pressed and no time passed, in a window of 800 by 600. */
export const IDLE_INPUT: FrameInput = {
  dt: 0,
  viewport: { width: 800, height: 600, scale: 1 },
  keysDown: [],
  keysPressed: [],
  typedText: "",
  mouse: { x: 0, y: 0, down: [], pressed: [] },
  gamepad: { count: 0, name: "", down: [], pressed: [], axes: {} },
  touches: [],
};

export function createHeadlessHost(native: {
  readText?: (path: string) => string;
}): HeadlessHost {
  // The native host counts in the same order, so that both give a game the same IDs.
  const textures: Asset[] = [];
  const materials: MaterialAsset[] = [];
  const meshes: MeshAsset[] = [];
  const cached = new Map<string, number>();
  const files = new Set<string>();
  const effects = new Map<number, string>();
  const sounds: string[] = [];
  const counts = { shader: 0, effect: 0 };

  /** The ID of an asset that is loaded once, however often it is asked for. */
  const once = (key: string, create: () => number) => {
    let id = cached.get(key);
    if (id === undefined) cached.set(key, id = create());
    return id;
  };
  const texture = (asset: Asset, key?: string) =>
    key === undefined ? textures.push(asset) : once(key, () => textures.push(asset));

  /** Other assets have numbers of their own, which can be the same. */
  const isTexture = (key: string) => /^(image|color|pixels):/.test(key);
  const isSound = (key: string) => /^sound(-bytes)?:/.test(key);

  let lastFrame: FrameOutput | null = null;

  return {
    input: IDLE_INPUT,
    get lastFrame() { return lastFrame; },
    texture: (id) => textures[id - 1],
    material: (id) => materials[id - 1],
    soundPath: (id) => sounds[id - 1],
    mesh: (id) => meshes[id - 1],
    files,
    effects,

    readFrame() { return this.input; },
    submitFrame(frame) {
      const passes = frame.passes.map((pass) => ({
        ...copy(pass),
        masks: pass.masks.map((mask) => ({
          ...mask, area: { world: copy(mask.area.world), screen: copy(mask.area.screen) }, draws: copy(mask.draws),
        })),
      }));
      lastFrame = { ...frame, passes };
    },
    load(asset) {
      if ("path" in asset && asset.path !== undefined) files.add(asset.path);
      switch (asset.type) {
        case "image": return texture(asset, `image:${asset.filtering}:${!!asset.raw}:${!!asset.red}:${asset.path}`);
        case "color": return texture(asset, `color:${asset.name}`);
        case "pixels": return texture(asset, `pixels:${asset.filtering}:${!!asset.raw}:${asset.name}`);
        case "material":
          return once(`material:${asset.normal}:${asset.emissive}:${asset.emissiveIntensity}`, () => materials.push(asset));
        case "mesh": return meshes.push(asset);
        case "bitmap-font": return texture(asset, "bitmap-font");
        case "msdf-atlas": return texture(asset, `msdf-atlas:${asset.path ?? ""}`);
        case "target": return texture(asset);
        case "shader":
        case "msdf-shader": return ++counts.shader;
        case "effect":
          effects.set(++counts.effect, asset.effect);
          return counts.effect;
        case "sound": return once(`sound:${asset.path}`, () => sounds.push(asset.path));
        case "sound-bytes": return once(`sound-bytes:${asset.name}`, () => sounds.push(asset.name));
      }
    },
    textureState: () => "loaded",
    release(kind, id) {
      if (kind === "effect") effects.delete(id);
      else delete (kind === "sound" ? sounds : textures)[id - 1];
      const has = kind === "texture" ? isTexture : kind === "sound" ? isSound : undefined;
      if (has) for (const [key, at] of cached) if (at === id && has(key)) cached.delete(key);
    },
    readText: native.readText ?? readTextInNode,
    storage: withFileKeys(createMemoryStorage()),
  };
}

/** Draws with buffers of their own. */
function copy<T extends Draws>(draws: T): T {
  const { sprites, vertices, places, shapes } = draws;
  return { ...draws, sprites: sprites.slice(), vertices: vertices.slice(), places: places.slice(), shapes: shapes.slice() };
}

/** Paths are relative to the folder that Node was started in. */
function readTextInNode(path: string): string {
  return (globalThis as any).process.getBuiltinModule("node:fs").readFileSync(path, "utf8");
}

/** Refuse the keys that a save file cannot have, so that every host takes the same ones. See save_files.rs. */
export function withFileKeys(storage: StorageBackend): StorageBackend {
  const check = (key: string) => {
    if (/^[\p{Alphabetic}\p{N}_-]+$/u.test(key)) return;
    const error = new Error(`invalid save key ${JSON.stringify(key)}: use letters, digits, "_" and "-"`);
    error.name = "InvalidKeyError";
    throw error;
  };
  return {
    write(key, value) { check(key); storage.write(key, value); },
    read(key) { check(key); return storage.read(key); },
    remove(key) { check(key); storage.remove(key); },
    list: () => storage.list(),
  };
}
