import type { PackDefinition } from "../rendering/atlas.ts";
import { GENERATORS } from "./generators.ts";
import type { Input } from "./generators.ts";
import { crop, paste } from "./image.ts";
import type { Image } from "./image.ts";
import { AssetError, CHANNELS, parseManifest } from "./manifest.ts";
import type { AssetManifest, Channel, Source } from "./manifest.ts";
import { cellRect, compileSheet, describeSheet, layoutCells, sheetProblems, sizeProblems, spriteProblems } from "./sheet.ts";

/** Raise this when the same sources give other sheets. */
const COMPILER = "arcane.sheet 1";

/** The files that a build may use. Paths are relative to the folder of the manifest. */
export type Workspace = Readonly<{
  /** Text of a file, or null if there is none. */
  text: (path: string) => string | null;
  /** Pixels of a PNG, or null if there is none. Throws if it cannot be read. */
  image: (path: string) => Image | null;
  /** Write a file as a whole or not at all. */
  write: (path: string, content: string | Image) => void;
  remove: (path: string) => void;
  /** Names of the files in a folder. */
  list: (folder: string) => readonly string[];
  /** A hash of text, or of the size and pixels of an image. At least 12 hexadecimal digits. */
  hash: (content: string | Image) => string;
}>;

/** A tool that is not part of the engine, for example an image model. Its result may differ each time. */
export type Adapter = Readonly<{
  name: string;
  version: string;
  generate: (inputs: readonly Input[], params: Readonly<Record<string, unknown>>, frame: AssetManifest["frame"]) => Image | Promise<Image>;
}>;

/** What a generated image was made from. Stored beside it. */
type GeneratedRecord = Readonly<{
  /** Hash of the tool, its version, its settings and all inputs. */
  key: string;
  /** Hash of the pixels. */
  output: string;
  generator: string;
  version: string;
  params: unknown;
  inputs: Readonly<Record<string, string>>;
  license: string;
  origin: string;
}>;

/** What the built files were made from. */
type BuildRecord = Readonly<{
  format: "arcane.build";
  version: 1;
  compiler: string;
  sources: Readonly<Record<string, unknown>>;
  /** By name, such as "color": the file, and a hash of everything it depends on. */
  sheets: Readonly<Record<string, Readonly<{ file: string; key: string; pixels: string }>>>;
}>;

/** What a build did. A second build of the same files makes and writes nothing. */
export type BuildResult = Readonly<{
  definition: PackDefinition;
  /** Generated images and sheets that were made again, such as `source knight` or `sheet color`. */
  made: readonly string[];
  /** Those that were still valid. */
  kept: readonly string[];
  /** Files that were written or removed. */
  changed: readonly string[];
}>;

const SHORT_HASH = 12;

/** Read an image that must be there. */
function needImage(files: Workspace, path: string, field: string): Image {
  let image: Image | null;
  try {
    image = files.image(path);
  } catch (error) {
    throw new AssetError([`${field}: cannot read ${path}: ${(error as Error).message}`]);
  }
  if (!image) throw new AssetError([`${field}: there is no file ${path}`]);
  return image;
}

const generatedPath = (manifest: AssetManifest, id: string) => `generated/${manifest.id}.${id}`;

/** The inputs of a generator, and a hash of everything that can change its result. */
function recipe(files: Workspace, manifest: AssetManifest, id: string, source: Source, sourceImage: (id: string) => Image) {
  const inputs = (source.inputs ?? []).map((name): Input => {
    if (Object.hasOwn(manifest.sources, name)) return { name, image: sourceImage(name) };
    if (name.endsWith(".png")) return { name, image: needImage(files, name, `sources.${id}.inputs`) };
    const text = files.text(name);
    if (text === null) throw new AssetError([`sources.${id}.inputs: there is no file ${name}`]);
    return { name, text };
  });
  const hashes = inputs.map((input) => [input.name, files.hash("text" in input ? input.text : input.image)] as const);
  const { generator, version, params = {} } = source;
  const key = files.hash(JSON.stringify([generator, version, params, manifest.frame, hashes]));
  return { inputs, params, key, hashes: Object.fromEntries(hashes) };
}

function readRecord<T>(files: Workspace, path: string): T | null {
  const text = files.text(path);
  try {
    return text === null ? null : JSON.parse(text) as T;
  } catch {
    return null; // The record only saves work. Without it everything is made again.
  }
}

/** Store a generated image and what it was made from. The image comes first, because the record vouches for it. */
function storeGenerated(files: Workspace, manifest: AssetManifest, id: string, image: Image, { key, hashes, params }: ReturnType<typeof recipe>): void {
  const { generator, version, license, origin } = manifest.sources[id];
  const record = { key, output: files.hash(image), generator, version, params, inputs: hashes, license, origin };
  files.write(`${generatedPath(manifest, id)}.png`, image);
  files.write(`${generatedPath(manifest, id)}.json`, `${JSON.stringify(record, null, 2)}\n`);
}

/** Finished images by source, made on demand and at most once. */
function createSources(files: Workspace, manifest: AssetManifest) {
  const images = new Map<string, Image>();
  const open = new Set<string>();
  const made: string[] = [];
  const kept: string[] = [];

  function generated(id: string, source: Source): Image {
    const path = `${generatedPath(manifest, id)}.png`;
    const builtIn = Object.hasOwn(GENERATORS, source.generator!) ? GENERATORS[source.generator!] : null;
    if (builtIn && source.version !== builtIn.version) {
      throw new AssetError([`sources.${id}.version: this engine has ${source.generator} ${builtIn.version}, not ${source.version}`]);
    }
    const work = recipe(files, manifest, id, source, get);
    const record = readRecord<GeneratedRecord>(files, `${generatedPath(manifest, id)}.json`);
    const stored = files.image(path);
    const untouched = stored !== null && record?.output === files.hash(stored);
    if (untouched && record.key === work.key) {
      kept.push(`source ${id}`);
      return stored;
    }
    if (!builtIn) {
      if (stored && !untouched) throw new AssetError([edited(id, path)]);
      throw new AssetError([stored
        ? `sources.${id}: ${path} was not made from these inputs and settings. ` +
          `Run ${source.generator} ${source.version} again with --generate ${id}, or restore what it was made from`
        : `sources.${id}: a build never runs ${source.generator}. Run it once with --generate ${id}`]);
    }
    let image: Image;
    try {
      image = builtIn.generate(work.inputs, work.params, manifest.frame);
    } catch (error) {
      throw new AssetError([`sources.${id}: ${source.generator} failed: ${(error as Error).message}`]);
    }
    if (stored && !untouched && files.hash(stored) !== files.hash(image)) throw new AssetError([edited(id, path)]);
    storeGenerated(files, manifest, id, image, work);
    made.push(`source ${id}`);
    return image;
  }

  /** The image with its hand-made cells. The generated file stays as it was. */
  function fixed(id: string, source: Source, image: Image): Image {
    if (!source.fixes?.length) return image;
    const result = { ...image, data: image.data.slice() };
    const problems = sizeProblems(id, image, source, manifest.frame);
    if (problems.length) throw new AssetError(problems);
    source.fixes.forEach((fix, i) => {
      const path = `sources.${id}.fixes[${i}]`;
      const { x, y, w, h } = cellRect(image, manifest.frame, fix.cell, source.grid);
      if (x + w > image.width || y + h > image.height) throw new AssetError([`${path}: there is no cell ${fix.cell}`]);
      const hand = needImage(files, fix.file, path);
      if (hand.width !== w || hand.height !== h) {
        throw new AssetError([`${path}: ${fix.file} has ${hand.width} x ${hand.height} pixels and a frame ${w} x ${h}`]);
      }
      const current = files.hash(crop(image, { x, y, w, h })).slice(0, SHORT_HASH);
      if (fix.replaces !== current) {
        problems.push(`${path}: ${fix.file} was made for another version of cell ${fix.cell}. Compare it with ` +
          `${generatedPath(manifest, id)}.png. If the fix is still right, set "replaces" to "${current}"`);
      }
      paste(result, hand, x, y);
    });
    if (problems.length) throw new AssetError(problems);
    return result;
  }

  function get(id: string): Image {
    const ready = images.get(id);
    if (ready) return ready;
    if (open.has(id)) throw new AssetError([`sources.${id} is made from itself: ${[...open, id].join(" -> ")}`]);
    open.add(id);
    const source = manifest.sources[id];
    const image = source.file !== undefined
      ? needImage(files, source.file, `sources.${id}.file`)
      : fixed(id, source, generated(id, source));
    const problems = sizeProblems(id, image, source, manifest.frame);
    if (problems.length) throw new AssetError(problems);
    open.delete(id);
    images.set(id, image);
    return image;
  }
  return { get, made, kept };
}

function edited(id: string, path: string): string {
  return `sources.${id}: ${path} was edited by hand, and a new build would lose that. ` +
    `Save the edited cells as files under "fixes", then restore or delete ${path}`;
}

/**
 * Run a tool that is not part of the engine and keep its result for later builds. Only a person or an agent who wants
 * a new image calls this. `buildAssets` never does.
 */
export async function generateSource(files: Workspace, manifestPath: string, id: string, adapter: Adapter): Promise<void> {
  const manifest = readManifest(files, manifestPath);
  const source = Object.hasOwn(manifest.sources, id) ? manifest.sources[id] : null;
  if (!source?.generator || Object.hasOwn(GENERATORS, source.generator)) {
    throw new AssetError([`sources.${id} does not come from a tool outside the engine`]);
  }
  if (adapter.name !== source.generator || adapter.version !== source.version) {
    throw new AssetError([`sources.${id} asks for ${source.generator} ${source.version}. The adapter is ${adapter.name} ${adapter.version}`]);
  }
  const path = `${generatedPath(manifest, id)}.png`;
  const stored = files.image(path);
  const record = readRecord<GeneratedRecord>(files, `${generatedPath(manifest, id)}.json`);
  if (stored && record?.output !== files.hash(stored)) throw new AssetError([edited(id, path)]);
  const work = recipe(files, manifest, id, source, createSources(files, manifest).get);
  const image = await adapter.generate(work.inputs, work.params, manifest.frame);
  const problems = sizeProblems(id, image, source, manifest.frame);
  if (problems.length) throw new AssetError(problems);
  storeGenerated(files, manifest, id, image, work);
}

function readManifest(files: Workspace, path: string): AssetManifest {
  const text = files.text(path);
  if (text === null) throw new AssetError([`There is no file ${path}`]);
  return parseManifest(text);
}

/**
 * Build the sheet of a manifest, its channels and the module that a game imports, all in `built/`. Generated images are
 * kept in `generated/`. It makes only what depends on a changed file, and never runs a tool outside the engine.
 *
 * Throws an `AssetError` if anything is wrong. The last valid build then stays in place: the module is written last and
 * names its sheets by content, so a game sees either the old build or the new one.
 */
export function buildAssets(files: Workspace, manifestPath: string): BuildResult {
  const changed: string[] = [];
  const log: Workspace = {
    ...files,
    write: (path, content) => { files.write(path, content); changed.push(path); },
    remove: (path) => { files.remove(path); changed.push(path); },
  };
  const manifest = readManifest(files, manifestPath);
  const { id, frame, padding } = manifest;
  const { get, made, kept } = createSources(log, manifest);

  const problems: string[] = [];
  const attempt = <T>(work: () => T): T | null => {
    try {
      return work();
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      problems.push(...error.problems.filter((problem) => !problems.includes(problem)));
      return null;
    }
  };

  const images: Record<string, Image> = {};
  for (const name of Object.keys(manifest.sources)) {
    const image = attempt(() => get(name));
    if (image) images[name] = image;
  }
  if (problems.length) throw new AssetError(problems);
  for (const [name, { channels = {} }] of Object.entries(manifest.sources)) {
    for (const [channel, other] of Object.entries(channels)) {
      if (images[other].width !== images[name].width || images[other].height !== images[name].height) {
        problems.push(`sources.${name}.channels.${channel}: ${other} has another size than ${name}`);
      }
    }
  }
  if (problems.length) throw new AssetError(problems);
  for (const [name, sprite] of Object.entries(manifest.sprites)) problems.push(...spriteProblems(name, sprite, manifest, images));
  if (problems.length) throw new AssetError(problems);

  const layout = layoutCells(manifest);
  const shown = [...new Set(layout.cells.map((cell) => cell.source))];
  const last = readRecord<BuildRecord>(files, `built/${id}.build.json`);
  const sheets: Record<string, { file: string; key: string; pixels: string }> = {};
  const newSheets: { file: string; sheet: Image }[] = [];
  const makeSheet = (channel: Channel | null): string => {
    const name = channel ?? "color";
    // Everything that this sheet depends on. The other channels are not part of it.
    const parts = shown.map((source) => {
      const other = channel ? manifest.sources[source].channels?.[channel] : source;
      const normals = channel === "normal" && !other ? [files.hash(images[source])] : [];
      return [source, manifest.sources[source].grid ?? null, other ? files.hash(images[other]) : null, ...normals];
    });
    const key = files.hash(JSON.stringify([COMPILER, name, frame, padding, layout, parts]));
    const old = last?.sheets?.[name];
    if (old?.key === key) {
      const stored = files.image(`built/${old.file}`);
      if (stored && files.hash(stored) === old.pixels) {
        kept.push(`sheet ${name}`);
        sheets[name] = old;
        return old.file;
      }
    }
    const sheet = compileSheet(manifest, layout, images, channel);
    const pixels = files.hash(sheet);
    const file = `${id}.${channel ? `${channel}.` : ""}${pixels.slice(0, SHORT_HASH)}.png`;
    sheets[name] = { file, key, pixels };
    newSheets.push({ file: `built/${file}`, sheet });
    made.push(`sheet ${name}`);
    return file;
  };
  const color = makeSheet(null);
  const channels: Partial<Record<Channel, string>> = {};
  for (const channel of CHANNELS) {
    if (shown.some((source) => manifest.sources[source].channels?.[channel])) channels[channel] = makeSheet(channel);
  }
  const definition = describeSheet(manifest, layout, { color, channels });
  for (const { file, sheet } of newSheets) {
    problems.push(...sheetProblems(definition, sheet, padding).map((problem) => `${file}: ${problem}`));
  }
  if (problems.length) throw new AssetError(problems);

  // From here on the build is valid. The module comes after the sheets that it names, and old sheets go last.
  for (const { file, sheet } of newSheets) log.write(file, sheet);
  const record: BuildRecord = {
    format: "arcane.build", version: 1, compiler: COMPILER,
    sources: Object.fromEntries(Object.entries(manifest.sources).map(([name, source]) => {
      const { license, origin, file, generator, version, inputs, params, fixes } = source;
      return [name, { license, origin, file, generator, version, inputs, params, fixes, pixels: files.hash(images[name]) }];
    })),
    sheets,
  };
  for (const [path, text] of [
    [`built/${id}.ts`, moduleText(definition, manifestPath)],
    [`built/${id}.build.json`, `${JSON.stringify(record, null, 2)}\n`],
  ]) {
    if (files.text(path) !== text) log.write(path, text);
  }
  const current = new Set(Object.values(sheets).map((sheet) => sheet.file));
  const ours = new RegExp(`^${id}\\.(${CHANNELS.map((channel) => `${channel}\\.`).join("|")})?[0-9a-f]{${SHORT_HASH}}\\.png$`);
  for (const file of files.list("built")) if (ours.test(file) && !current.has(file)) log.remove(`built/${file}`);
  return { definition, made, kept, changed };
}

/** The module that a game imports. Data only, with one line for each frame. */
function moduleText(definition: PackDefinition, manifestPath: string): string {
  const name = definition.id.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());
  const { sprites, ...rest } = definition;
  const lines = Object.entries(rest).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`);
  for (const [sprite, def] of Object.entries(sprites)) {
    if (!("frames" in def)) continue;
    const { frames, ...play } = def;
    lines.push(`    ${JSON.stringify(sprite)}: {`,
      ...Object.entries(play).map(([key, value]) => `      ${key}: ${JSON.stringify(value)},`),
      "      frames: [", ...frames.map((frame) => `        ${JSON.stringify(frame)},`), "      ],", "    },");
  }
  const at = lines.findIndex((line) => line.startsWith("    "));
  lines.splice(at, 0, "  sprites: {");
  return `// Built from ${manifestPath}. Do not edit: change the sources and build again.\n` +
    `export const ${name} = {\n${lines.join("\n")}\n  },\n};\n`;
}
