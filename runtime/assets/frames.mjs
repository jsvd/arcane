// Node 24. Pack the drawings of a figure into a frame sheet. `arcane frames` runs this in a game.
//
//   node runtime/assets/frames.mjs <folder> --out <folder/name> [--scale <0.5>] [--check]
//
// The folder has one PNG for each frame, all of one size, such as walk-00.png and walk-01.png. frames.json next to them
// can give the pivot, the speed of each clip and named places. See FrameSettings in frames.ts. --check writes nothing, and
// fails if the sheet is not the one that these drawings make.
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { packFrames } from "./frames.ts";
import { AssetError } from "./manifest.ts";
import { decodePng, encodeNumbersPng } from "./png.mjs";

/** The drawings of a folder, in the order of clips and frames. */
export function readDrawings(folder) {
  if (!existsSync(folder)) throw new AssetError([`There is no folder ${folder}`]);
  const problems = [];
  const files = globSync("*.png", { cwd: folder }).map((file) => {
    const parts = /^(.+?)[-_ ]?(\d+)\.png$/.exec(file);
    if (!parts) problems.push(`${file}: the name must end in the number of the frame, such as walk-00.png`);
    return { file, clip: parts?.[1], number: Number(parts?.[2]) };
  }).sort((a, b) => (a.clip === b.clip ? a.number - b.number : a.clip < b.clip ? -1 : 1));
  if (!files.length) problems.push(`${folder} has no PNG files`);
  files.forEach(({ clip, number, file }, i) => {
    const last = files[i - 1];
    if (!last || !clip || last.clip !== clip) return;
    if (last.number === number) problems.push(`${last.file} and ${file} are the same frame`);
    else if (last.number !== number - 1) problems.push(`${clip} has no frame between ${last.file} and ${file}`);
  });
  if (problems.length) throw new AssetError(problems);
  // Decoded when the packer asks for it, and not kept
  return files.map(({ file, clip }) => ({
    clip,
    get image() {
      try {
        return decodePng(readFileSync(join(folder, file)));
      } catch (error) {
        throw new AssetError([`${file}: ${error.message}`]);
      }
    },
  }));
}

/** Pictures are compared by their pixels, because another computer can compress them in another way. */
function same(file, one, other) {
  if (one.equals(other) || !file.endsWith(".png")) return one.equals(other);
  try {
    const [a, b] = [decodePng(one), decodePng(other)];
    return a.width === b.width && Buffer.from(a.data).equals(Buffer.from(b.data));
  } catch {
    return false; // The old one is no picture
  }
}

/** Pack a folder. Returns the files of the sheet by name, and what to say about it. */
export function buildFrames(folder, out, scale) {
  const drawings = readDrawings(folder);
  const path = join(folder, "frames.json");
  let settings = {};
  try {
    if (existsSync(path)) settings = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new AssetError([`${path} is not valid JSON. ${error.message}`]);
  }
  const name = basename(out);
  const { file, canvas: { width, height }, pages, error } = packFrames(name, drawings, { ...settings, ...(scale !== undefined && { scale }) });
  const files = new Map(pages.map((page, i) => [file.pages[i].file, encodeNumbersPng(page)]));
  files.set(`${name}.json`, Buffer.from(`${JSON.stringify(file)}\n`));
  const megabytes = (bytes) => `${(bytes / 2 ** 20).toFixed(1)} MB`;
  return {
    files,
    summary: `${drawings.length} frames in ${Object.keys(file.clips).length} clips, ${pages.length} pages. Memory for textures: ` +
      `${megabytes(pages.reduce((sum, page) => sum + page.width * page.height, 0))}, and ${megabytes(drawings.length * Math.ceil(width * file.scale) * Math.ceil(height * file.scale) * 4)} ` +
      `with cells of one size. ${error ? `A color is off by ${error.toFixed(1)} of 255 on average` : "All colors are exact"}`,
  };
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true, options: { out: { type: "string" }, scale: { type: "string" }, check: { type: "boolean" } },
    });
    if (positionals.length !== 1 || !values.out) throw new AssetError(["Usage: arcane frames <folder> --out <folder/name>"]);
    const { files, summary } = buildFrames(positionals[0], values.out, values.scale === undefined ? undefined : Number(values.scale));
    const folder = dirname(values.out);
    // Pages of an older and larger sheet
    const name = basename(values.out);
    const old = existsSync(folder) ? globSync(`${name}-*.png`, { cwd: folder }).filter((file) => /^\d+\.png$/.test(file.slice(name.length + 1)) && !files.has(file)) : [];
    const upToDate = (file, content) => {
      if (!existsSync(join(folder, file))) return false;
      const there = readFileSync(join(folder, file));
      // The same pixels, but a tool that makes files smaller may have saved them as gray, which is 0 here, or 4 with alpha
      return same(file, there, content) && !(file.endsWith(".png") && [0, 4].includes(there[25]));
    };
    const changed = [...files].filter(([file, content]) => !upToDate(file, content));
    if (values.check) {
      if (old.length || changed.length) throw new AssetError([`${values.out} is not made from these drawings: ${[...changed.map(([file]) => file), ...old].join(", ")}`]);
    } else {
      mkdirSync(folder, { recursive: true });
      for (const [file, content] of changed) writeFileSync(join(folder, file), content);
      for (const file of old) rmSync(join(folder, file));
    }
    console.log(`${values.out}: ${summary}`);
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
