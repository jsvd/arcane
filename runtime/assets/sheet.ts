import type { FrameShape, PackDefinition } from "../rendering/atlas.ts";
import { crop, createImage, paste, pixel, visibleBounds } from "./image.ts";
import type { Image, Rect } from "./image.ts";
import { CHANNELS, spriteCells } from "./manifest.ts";
import type { AssetManifest, Channel, Source, SpriteSource } from "./manifest.ts";

/** Finished images by source ID. */
export type Images = Readonly<Record<string, Image>>;

/** Where each cell of each source is in the sheet. */
export type Layout = Readonly<{
  width: number;
  height: number;
  cells: readonly Readonly<{ source: string; cell: number; x: number; y: number }>[];
}>;

/** The largest texture that every supported GPU takes. */
const LARGEST_SHEET = 8192;

const NO_GRID = { x: 0, y: 0, spacing: 0 };

/** How many cells an image has, across and down. Not a whole number if it does not fit. */
function cellCounts(image: Image, frame: AssetManifest["frame"], { x, y, spacing }: NonNullable<Source["grid"]>) {
  return { columns: (image.width - x + spacing) / (frame.w + spacing), rows: (image.height - y + spacing) / (frame.h + spacing) };
}

/** The pixels of one cell in its source. */
export function cellRect(image: Image, frame: AssetManifest["frame"], cell: number, grid = NO_GRID): Rect {
  const columns = Math.floor(cellCounts(image, frame, grid).columns);
  return {
    x: grid.x + (cell % columns) * (frame.w + grid.spacing),
    y: grid.y + Math.floor(cell / columns) * (frame.h + grid.spacing),
    w: frame.w,
    h: frame.h,
  };
}

/** Whether an image has the size that its source says. */
export function sizeProblems(id: string, image: Image, { grid }: Source, frame: AssetManifest["frame"]): string[] {
  const { columns, rows } = cellCounts(image, frame, grid ?? NO_GRID);
  // A grid with a border may have one on the far side too.
  const fits = grid ? columns >= 1 && rows >= 1 : Number.isInteger(columns) && Number.isInteger(rows);
  return fits ? [] : [`sources.${id}: ${image.width} x ${image.height} pixels is not a whole number of ${frame.w} x ${frame.h} frames`];
}

/** The value of a sprite field in one frame. */
function inFrame<T extends object>(value: T | readonly T[], index: number): T {
  return Array.isArray(value) ? value[index] : value as T;
}

function positionProblems(path: string, value: unknown, fields: readonly string[], frame: AssetManifest["frame"]): string[] {
  const position = value as Record<string, number>;
  if (typeof value !== "object" || value === null || Object.keys(value).sort().join() !== [...fields].sort().join()) {
    return [`${path} must be { ${fields.join(", ")} }, not ${JSON.stringify(value)}`];
  }
  const broken = fields.find((field) => !Number.isInteger(position[field]));
  if (broken) {
    return [`${path}.${broken} must be a whole number of pixels from the top-left corner of the frame, not ${position[broken]}`];
  }
  const { x, y, w = 0, h = 0, radius = 0 } = position;
  if ((fields.includes("w") && (w < 1 || h < 1)) || (fields.includes("radius") && radius < 1)) return [`${path} is empty`];
  if (x - radius < 0 || y - radius < 0 || x + w + radius > frame.w || y + h + radius > frame.h) {
    return [`${path} is outside the ${frame.w} x ${frame.h} frame: ${JSON.stringify(value)}`];
  }
  return [];
}

/** Check the positions and pixels of a sprite against its finished sources. */
export function spriteProblems(name: string, sprite: SpriteSource, manifest: AssetManifest, images: Images): string[] {
  const { frame, sources } = manifest;
  const cells = spriteCells(sprite);
  const missing = cells.flatMap(({ source, cell }) => {
    const { columns, rows } = cellCounts(images[source], frame, sources[source].grid ?? NO_GRID);
    const count = Math.floor(columns) * Math.floor(rows);
    return cell < count ? [] : [`sprites.${name}.cells: ${source} has ${count} cells, so there is no cell ${cell}`];
  });
  if (missing.length) return missing;

  const problems: string[] = [];
  const named: [string, unknown, readonly string[] | null][] = [["pivot", sprite.pivot ?? manifest.pivot, ["x", "y"]]];
  for (const [key, value] of Object.entries(sprite.points ?? {})) named.push([`points.${key}`, value, ["x", "y"]]);
  for (const [key, value] of Object.entries(sprite.shapes ?? {})) named.push([`shapes.${key}`, value, null]);
  for (const [key, value, fields] of named) {
    const path = `sprites.${name}.${key}`;
    if (Array.isArray(value) && value.length !== sprite.cells.length) {
      problems.push(`${path} has ${value.length} positions for ${sprite.cells.length} frames`);
      continue;
    }
    for (const [i, one] of (Array.isArray(value) ? value : [value]).entries()) {
      const isCircle = typeof one === "object" && one !== null && "radius" in one;
      problems.push(...positionProblems(Array.isArray(value) ? `${path}[${i}]` : path, one, fields ?? (isCircle ? ["x", "y", "radius"] : ["x", "y", "w", "h"]), frame));
    }
  }
  if (problems.length) return problems;

  cells.forEach(({ source: id, cell }, i) => {
    const source = sources[id];
    const at = `sprites.${name}, frame ${i} (${id} cell ${cell})`;
    const rect = cellRect(images[id], frame, cell, source.grid);
    const picture = crop(images[id], rect);
    const bounds = visibleBounds(picture);
    if (!bounds) {
      problems.push(`${at} has no visible pixel`);
      return;
    }
    const pivot = inFrame(sprite.pivot ?? manifest.pivot, i);
    const bottom = bounds.y + bounds.h;
    if (sprite.grounded && bottom !== pivot.y) {
      const upsideDown = frame.h - pivot.y === bottom ? ". The pivot looks as if y were counted from the bottom" : "";
      problems.push(`${at}: the feet end at y ${bottom} and the pivot is at y ${pivot.y}${upsideDown}`);
    }
    if (manifest.alpha === "hard") {
      const soft = picture.data.findIndex((value, at) => at % 4 === 3 && value !== 0 && value !== 255);
      if (soft >= 0) {
        const index = (soft - 3) / 4;
        problems.push(`${at}: pixel (${index % frame.w}, ${Math.floor(index / frame.w)}) has alpha ${picture.data[soft]}, and alpha is "hard"`);
      }
    }
    problems.push(...channelProblems(at, picture, CHANNELS.flatMap((channel) => {
      const other = source.channels?.[channel];
      return other ? [[channel, crop(images[other], rect)] as const] : [];
    })));
  });
  return problems;
}

/** The first wrong pixel of each channel of a frame. */
function channelProblems(at: string, picture: Image, channels: readonly (readonly [Channel, Image])[]): string[] {
  return channels.flatMap(([channel, other]) => {
    for (let y = 0; y < picture.height; y++) {
      for (let x = 0; x < picture.width; x++) {
        const visible = pixel(picture, x, y)[3] > 0;
        const [r, g, b, a] = pixel(other, x, y);
        const where = `${at}, ${channel} pixel (${x}, ${y})`;
        if (channel === "emissive" && a > 0 && !visible) return [`${where} gives off light where nothing is visible`];
        if (channel === "normal" && visible) {
          const [nx, ny, nz] = [r, g, b].map((value) => (value - 128) / 127);
          const length = Math.hypot(nx, ny, nz);
          if (a !== 255 || nz < 0 || Math.abs(length - 1) > 0.1) return [`${where} is not a direction toward the viewer: ${r}, ${g}, ${b}, alpha ${a}`];
        }
      }
    }
    return [];
  });
}

/** Give every cell that a sprite shows a place in the sheet. A cell that is shown twice has one place. */
export function layoutCells({ sprites, frame, padding }: AssetManifest): Layout {
  const used = new Map<string, { source: string; cell: number }>();
  for (const cell of Object.values(sprites).flatMap(spriteCells)) used.set(`${cell.source} ${cell.cell}`, cell);
  const columns = Math.ceil(Math.sqrt(used.size));
  const rows = Math.ceil(used.size / columns);
  // Two frames next to each other each keep their own padding.
  const [stepX, stepY] = [frame.w + 2 * padding, frame.h + 2 * padding];
  return {
    width: columns * stepX,
    height: rows * stepY,
    cells: [...used.values()].map((cell, i) => ({
      ...cell, x: (i % columns) * stepX + padding, y: Math.floor(i / columns) * stepY + padding,
    })),
  };
}

/** Put the cells of the sources, or of one of their channels, into a sheet. */
export function compileSheet(manifest: AssetManifest, layout: Layout, images: Images, channel: Channel | null): Image {
  const sheet = createImage(layout.width, layout.height);
  for (const { source: id, cell, x, y } of layout.cells) {
    const source = manifest.sources[id];
    const other = channel ? source.channels?.[channel] : id;
    const rect = cellRect(images[id], manifest.frame, cell, source.grid);
    if (other) {
      paste(sheet, crop(images[other], rect), x, y);
    } else if (channel === "normal") {
      // A source without normals is flat where it is visible.
      const flat = crop(images[id], rect);
      for (let at = 0; at < flat.data.length; at += 4) flat.data.set(flat.data[at + 3] ? [128, 128, 255, 255] : [0, 0, 0, 0], at);
      paste(sheet, flat, x, y);
    }
  }
  return sheet;
}

/** The definition that a game gives to `loadAtlasFromDef`. */
export function describeSheet(manifest: AssetManifest, layout: Layout, files: { color: string; channels: Partial<Record<Channel, string>> }): PackDefinition {
  const { frame } = manifest;
  const sprites: PackDefinition["sprites"] = {};
  for (const [name, sprite] of Object.entries(manifest.sprites)) {
    const each = <T extends object>(values: Readonly<Record<string, T | readonly T[]>>, i: number) =>
      Object.fromEntries(Object.entries(values).map(([key, value]) => [key, inFrame<T>(value, i)]));
    sprites[name] = {
      frames: spriteCells(sprite).map(({ source, cell }, i) => {
        const { x, y } = layout.cells.find((place) => place.source === source && place.cell === cell)!;
        return {
          x, y, w: frame.w, h: frame.h,
          pivot: inFrame(sprite.pivot ?? manifest.pivot, i),
          ...(sprite.points && { points: each(sprite.points, i) }),
          ...(sprite.shapes && { shapes: each<FrameShape>(sprite.shapes, i) }),
        };
      }),
      ...(sprite.fps !== undefined && { fps: sprite.fps }),
      ...(sprite.loop !== undefined && { loop: sprite.loop }),
    };
  }
  return {
    id: manifest.id,
    primarySheet: files.color,
    ...(Object.keys(files.channels).length && { channels: files.channels }),
    sheetWidth: layout.width,
    sheetHeight: layout.height,
    sprites,
  };
}

/**
 * Check a finished sheet against its definition, without knowing how it was made: every frame is inside,
 * and the pixels around it are transparent and belong to no other frame.
 */
export function sheetProblems(def: PackDefinition, sheet: Image, padding: number): string[] {
  if (sheet.width !== def.sheetWidth || sheet.height !== def.sheetHeight) {
    return [`The sheet has ${sheet.width} x ${sheet.height} pixels and the definition says ${def.sheetWidth} x ${def.sheetHeight}`];
  }
  if (Math.max(sheet.width, sheet.height) > LARGEST_SHEET) {
    return [`The sheet has ${sheet.width} x ${sheet.height} pixels. The most is ${LARGEST_SHEET}. Split the sprites over several manifests`];
  }
  const problems: string[] = [];
  const frames = new Map<string, Rect & { name: string }>();
  for (const [name, sprite] of Object.entries(def.sprites)) {
    ("frames" in sprite ? sprite.frames : [sprite]).forEach(({ x, y, w = def.tileSize ?? 16, h = def.tileSize ?? 16 }, i) => {
      frames.set(`${x} ${y} ${w} ${h}`, { x, y, w, h, name: `${name}, frame ${i}` });
    });
  }
  const covers = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  const all = [...frames.values()];
  for (const rect of all) {
    const around = { x: rect.x - padding, y: rect.y - padding, w: rect.w + 2 * padding, h: rect.h + 2 * padding };
    if (around.x < 0 || around.y < 0 || around.x + around.w > sheet.width || around.y + around.h > sheet.height) {
      problems.push(`${rect.name} is closer than ${padding} pixels to the edge of the sheet`);
      continue;
    }
    const problem = (() => {
      for (let y = around.y; y < around.y + around.h; y++) {
        for (let x = around.x; x < around.x + around.w; x++) {
          if (covers(rect, x, y)) continue;
          const other = all.find((one) => covers(one, x, y));
          if (other) return `${rect.name} and ${other.name} are closer than ${padding} pixels in the sheet`;
          if (pixel(sheet, x, y)[3] !== 0) return `${rect.name}: the padding around it has a visible pixel at (${x}, ${y})`;
        }
      }
      return null;
    })();
    if (problem) problems.push(problem);
  }
  return problems;
}
