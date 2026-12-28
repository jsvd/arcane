// Node 24. Cut a painting into layers that bones bend. `arcane cut` runs this in a game.
//
//   node runtime/assets/cut.mjs <fox.cut.json> --out <folder/name> [--look <picture.png>] [--check]
//
// The JSON file says where the bones are and what is cut out. See CutSettings in cutout.ts. --look draws bones and layers
// over the painting. --check writes nothing, and fails if the puppet is not the one that this painting makes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { cutPuppet, drawLook } from "./cutout.ts";
import { AssetError } from "./manifest.ts";
import { decodePng, encodePng } from "./png.mjs";

/** Read the settings and the pictures that they name. */
export function readCut(path) {
  let settings;
  try {
    settings = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new AssetError([existsSync(path) ? `${path} is not valid JSON. ${error.message}` : `There is no file ${path}`]);
  }
  const problems = [];
  const pictures = Object.fromEntries(Object.entries(settings.pictures ?? {}).map(([name, file]) => {
    try {
      return [name, decodePng(readFileSync(join(dirname(path), file)))];
    } catch (error) {
      problems.push(`pictures.${name}: ${file}: ${error.message}`);
      return [name, null];
    }
  }));
  if (problems.length) throw new AssetError(problems);
  return { settings, pictures };
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true, options: { out: { type: "string" }, look: { type: "string" }, check: { type: "boolean" } },
    });
    if (positionals.length !== 1 || !(values.out || values.look)) throw new AssetError(["Usage: arcane cut <fox.cut.json> --out <folder/name>"]);
    const { settings, pictures } = readCut(positionals[0]);
    if (values.look) {
      writeFileSync(values.look, encodePng(drawLook(pictures, settings)));
      console.log(`${values.look}: the bones and layers over the painting`);
    }
    if (values.out) {
      const { file, picture } = cutPuppet(basename(values.out), pictures, settings);
      const [json, png] = [Buffer.from(`${JSON.stringify(file)}\n`), encodePng(picture)];
      if (values.check) {
        // Compressed in another way on another computer, so pixels are compared
        const old = existsSync(`${values.out}.png`) ? decodePng(readFileSync(`${values.out}.png`)) : null;
        const isSame = existsSync(`${values.out}.json`) && readFileSync(`${values.out}.json`).equals(json) && old?.width === picture.width && Buffer.from(old.data).equals(Buffer.from(picture.data));
        if (!isSame) throw new AssetError([`${values.out} is not made from ${positionals[0]}. Run it without --check`]);
      } else {
        mkdirSync(dirname(values.out), { recursive: true });
        writeFileSync(`${values.out}.json`, json);
        writeFileSync(`${values.out}.png`, png);
      }
      const points = file.layers.reduce((sum, { positions }) => sum + positions.length / 2, 0);
      console.log(`${values.out}: ${file.layers.length} layers with ${points} points, ${file.skeleton.bones.length} bones, a texture of ${picture.width} x ${picture.height} (${(picture.width * picture.height * 4 / 2 ** 20).toFixed(1)} MB)`);
    }
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
