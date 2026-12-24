import type { FrameShape } from "../rendering/atlas.ts";

type Point = Readonly<{ x: number; y: number }>;

/** One value for all frames of a sprite, or a list with one for each frame. */
type PerFrame<T> = T | readonly T[];

/** A hand-made image or the output of a generator, cut into cells of the size of a frame. */
export type Source = Readonly<{
  /** Who may use it, as an SPDX ID or a sentence. */
  license: string;
  /** Who made it, or where it comes from. */
  origin: string;
  /** A hand-made PNG. Either this or `generator`. */
  file?: string;
  /** The tool that makes the image. */
  generator?: string;
  /** Version of that tool. */
  version?: string;
  /** What the tool reads: IDs of other sources, or files. */
  inputs?: readonly string[];
  /** Settings of the tool, such as a seed, a prompt or colors. */
  params?: Readonly<Record<string, unknown>>;
  /** Hand-made replacements for single cells of a generated image. */
  fixes?: readonly Fix[];
  /** Where the first cell starts and how far cells are apart. Default: no border and no gaps. */
  grid?: Readonly<{ x: number; y: number; spacing: number }>;
  /** Sources of the same size with other properties of the same pixels. */
  channels?: Readonly<Partial<Record<Channel, string>>>;
}>;

/** `normal` has red to the right, green up and blue toward the viewer. `emissive` is the light a pixel gives off. */
export type Channel = "normal" | "emissive";
export const CHANNELS: readonly Channel[] = ["normal", "emissive"];

/** A reviewed hand-made cell. */
export type Fix = Readonly<{
  cell: number;
  /** A PNG of the size of a frame. */
  file: string;
  /** Hash of the generated cell that the fix was made for. The build stops when the generator makes another one. */
  replaces: string;
}>;

/** An animation, or a still image if it has one cell. */
export type SpriteSource = Readonly<{
  source: string;
  /** Cells in the order they are shown, counted from the left and then down. `["swing", 0]` is a cell of another source. */
  cells: readonly (number | readonly [source: string, cell: number])[];
  fps?: number;
  loop?: boolean;
  /** The point that is drawn at the position of the sprite. Default: the pivot of the manifest. */
  pivot?: PerFrame<Point>;
  /** Named places, such as the hand that holds a weapon. */
  points?: Readonly<Record<string, PerFrame<Point>>>;
  /** Named boxes and circles for collisions. */
  shapes?: Readonly<Record<string, PerFrame<FrameShape>>>;
  /** The lowest visible pixel must stand on the pivot in every frame. */
  grounded?: boolean;
}>;

/**
 * A hand-written file that says how a sprite sheet is made. All positions are whole pixels in a frame,
 * from its top-left corner, with y down.
 */
export type AssetManifest = Readonly<{
  format: "arcane.assets";
  version: 1;
  /** Lowercase letters, digits and dashes. Names the built files. */
  id: string;
  /** Size of every frame. */
  frame: Readonly<{ w: number; h: number }>;
  /** Transparent pixels around each frame in the sheet, at least 1. */
  padding: number;
  pivot: Point;
  /** `"hard"` refuses pixels that are neither solid nor fully transparent, for pixel art. */
  alpha?: "hard" | "soft";
  /** Points and shapes that every sprite must have. */
  requires?: Readonly<{ points?: readonly string[]; shapes?: readonly string[] }>;
  sources: Readonly<Record<string, Source>>;
  sprites: Readonly<Record<string, SpriteSource>>;
}>;

/** The cells of a sprite, each with its source. */
export function spriteCells({ source, cells }: SpriteSource): { source: string; cell: number }[] {
  return cells.map((cell) => typeof cell === "number" ? { source, cell } : { source: cell[0], cell: cell[1] });
}

/** An asset that must not be built. The message lists every problem that was found. */
export class AssetError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(problems.join("\n"));
    this.name = "AssetError";
    this.problems = problems;
  }
}

type Fields = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText: Check = (value) => typeof value === "string" && value.trim() !== "";
const isWhole = (from: number): Check => (value) => Number.isSafeInteger(value) && (value as number) >= from;
const isAny: Check = () => true;
const isListOf = (check: Check): Check => (value) => Array.isArray(value) && value.every(check);
const isId: Check = (value) => typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value);
/** Inside the folder of the manifest, so that a build reads and writes nothing else. */
const isPath: Check = (value) => isText(value) && !/^[/\\]|^[A-Za-z]:|(^|[/\\])\.\.([/\\]|$)/.test(value as string);
const isOneOf = (...values: unknown[]): Check => (value) => values.includes(value);

type Shape = Readonly<Record<string, readonly [Check, string] | readonly [Check, string, "optional"]>>;

const MANIFEST: Shape = {
  format: [isOneOf("arcane.assets"), '"arcane.assets"'],
  version: [isOneOf(1), "1, the only version this engine reads"],
  id: [isId, "lowercase letters, digits and dashes"],
  frame: [isObject, "{ w, h }"],
  padding: [isWhole(1), "a whole number from 1, or neighbors in the sheet bleed into a scaled sprite"],
  pivot: [isObject, "{ x, y }"],
  alpha: [isOneOf("hard", "soft"), '"hard" or "soft"', "optional"],
  requires: [isObject, "{ points, shapes }", "optional"],
  sources: [isObject, "an object of sources by ID"],
  sprites: [isObject, "an object of sprites by name"],
};
const SIZE: Shape = { w: [isWhole(1), "a whole number from 1"], h: [isWhole(1), "a whole number from 1"] };
const REQUIRES: Shape = {
  points: [isListOf(isText), "a list of names", "optional"],
  shapes: [isListOf(isText), "a list of names", "optional"],
};
const SOURCE: Shape = {
  license: [isText, "the license, for example CC0-1.0"],
  origin: [isText, "who made it or where it comes from"],
  file: [isPath, "a path inside the folder of the manifest", "optional"],
  generator: [isText, "the name of a tool", "optional"],
  version: [isText, "the version of the tool", "optional"],
  inputs: [isListOf(isPath), "a list of source IDs and files inside the folder of the manifest", "optional"],
  params: [isObject, "an object", "optional"],
  fixes: [isListOf(isObject), "a list of fixes", "optional"],
  grid: [isObject, "{ x, y, spacing }", "optional"],
  channels: [isObject, "{ normal, emissive }", "optional"],
};
const FIX: Shape = {
  cell: [isWhole(0), "a whole number from 0"],
  file: [isPath, "a path inside the folder of the manifest"],
  replaces: [isAny, "the hash of a cell"],
};
const GRID: Shape = {
  x: [isWhole(0), "a whole number from 0"], y: [isWhole(0), "a whole number from 0"], spacing: [isWhole(0), "a whole number from 0"],
};
const isCell: Check = (value) => isWhole(0)(value) || (Array.isArray(value) && value.length === 2 && isText(value[0]) && isWhole(0)(value[1]));
const SPRITE: Shape = {
  source: [isText, "the ID of a source"],
  cells: [(value) => isListOf(isCell)(value) && (value as unknown[]).length > 0, 'a list of cells, such as 0 or ["swing", 0]'],
  fps: [(value) => typeof value === "number" && value > 0 && Number.isFinite(value), "a number above 0", "optional"],
  loop: [isOneOf(true, false), "true or false", "optional"],
  pivot: [isAny, "", "optional"],
  points: [isObject, "an object of points by name", "optional"],
  shapes: [isObject, "an object of shapes by name", "optional"],
  grounded: [isOneOf(true, false), "true or false", "optional"],
};

/** Read a manifest. Throws an `AssetError` with every problem that can be seen without the images. */
export function parseManifest(text: string): AssetManifest {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new AssetError([`Not valid JSON: ${(error as Error).message}`]);
  }
  const problems: string[] = [];

  const check = (value: unknown, path: string, shape: Shape): value is Fields => {
    if (!isObject(value)) {
      problems.push(`${path || "The manifest"} must be an object`);
      return false;
    }
    const at = (key: string) => (path ? `${path}.${key}` : key);
    for (const [key, [fits, expected, optional]] of Object.entries(shape)) {
      if (value[key] === undefined ? !optional : !fits(value[key])) {
        problems.push(`${at(key)} must be ${expected}${value[key] === undefined ? "" : `, not ${JSON.stringify(value[key])}`}`);
      }
    }
    // A misspelled field would otherwise be ignored in silence.
    for (const key of Object.keys(value)) if (!Object.hasOwn(shape, key)) problems.push(`${at(key)} is not a field that Arcane knows`);
    return true;
  };

  const manifest = json as AssetManifest;
  if (!check(json, "", MANIFEST) || problems.length) throw new AssetError(problems);
  check(manifest.frame, "frame", SIZE);
  if (manifest.requires) check(manifest.requires, "requires", REQUIRES);

  for (const [id, source] of Object.entries(manifest.sources)) {
    const path = `sources.${id}`;
    if (!isId(id)) problems.push(`${path}: an ID has lowercase letters, digits and dashes`);
    if (!check(source, path, SOURCE)) continue;
    if ((source.file === undefined) === (source.generator === undefined)) problems.push(`${path} needs either a file or a generator`);
    if (source.generator !== undefined && source.version === undefined) problems.push(`${path}.version must be the version of the tool`);
    if (source.file !== undefined) {
      for (const key of ["version", "inputs", "params", "fixes"] as const) {
        if (source[key] !== undefined) problems.push(`${path}.${key} is only for generated images. Edit ${source.file} itself`);
      }
    }
    if (source.grid) check(source.grid, `${path}.grid`, GRID);
    if (Array.isArray(source.fixes)) source.fixes.forEach((fix, i) => check(fix, `${path}.fixes[${i}]`, FIX));
    if (isObject(source.channels)) {
      for (const [channel, name] of Object.entries(source.channels)) {
        if (!CHANNELS.includes(channel as Channel)) problems.push(`${path}.channels.${channel}: the channels are ${CHANNELS.join(" and ")}`);
        else if (!Object.hasOwn(manifest.sources, String(name))) problems.push(`${path}.channels.${channel}: there is no source "${name}"`);
      }
    }
    // Files have a dot in their name and IDs never do.
    if (Array.isArray(source.inputs)) {
      for (const input of source.inputs) {
        if (isId(input) && !Object.hasOwn(manifest.sources, input)) problems.push(`${path}.inputs: there is no source "${input}"`);
      }
    }
  }

  for (const [name, sprite] of Object.entries(manifest.sprites)) {
    const path = `sprites.${name}`;
    if (!check(sprite, path, SPRITE) || !isListOf(isCell)(sprite.cells)) continue;
    for (const source of new Set(spriteCells(manifest.sprites[name]).map((cell) => cell.source))) {
      if (!Object.hasOwn(manifest.sources, source)) problems.push(`${path}: there is no source "${source}"`);
    }
    for (const kind of ["points", "shapes"] as const) {
      for (const needed of manifest.requires?.[kind] ?? []) {
        const given = sprite[kind];
        if (!isObject(given) || !Object.hasOwn(given, needed)) problems.push(`${path}.${kind} needs "${needed}"`);
      }
    }
  }
  if (Object.keys(manifest.sprites).length === 0) problems.push("sprites must have at least one sprite");
  if (problems.length) throw new AssetError(problems);
  return manifest;
}
