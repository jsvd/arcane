// Node 24. Build a layered character: its sheet, by the asset build of the engine, and a mesh for each layer.
// node scripts/layers/build.mjs <folder>    uses only files that are there. It never splits a picture
//
// The folder has <id>.assets.json with one sprite for each layer, from back to front, and rig.json.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openWorkspace } from "../../runtime/assets/build.mjs";
import { buildAssets } from "../../runtime/assets/build.ts";
import { crop } from "../../runtime/assets/image.ts";
import { AssetError } from "../../runtime/assets/manifest.ts";
import { buildMeshes } from "./meshes.ts";

export const courierFolder = join(dirname(fileURLToPath(import.meta.url)), "courier");

/** Returns what the build made, the layers as images, and the meshes. */
export function buildCharacter(folder, id = "courier") {
  const files = openWorkspace(folder);
  const { definition, made, kept, changed } = buildAssets(files, `${id}.assets.json`);
  const sheet = files.image(`built/${definition.primarySheet}`);
  const layers = Object.entries(definition.sprites).map(([name, { frames: [frame] }]) => ({ id: name, image: crop(sheet, frame) }));
  const path = `built/${id}.meshes.json`;
  const last = files.text(path);
  const meshes = buildMeshes(layers, JSON.parse(files.text("rig.json")), files.hash, last === null ? null : JSON.parse(last));
  // One line for each layer, so that a diff shows which mesh changed
  const { layers: byId, ...head } = meshes.file;
  const text = `${JSON.stringify(head).slice(0, -1)},"layers":{\n${Object.entries(byId).map(([name, layer]) => `${JSON.stringify(name)}:${JSON.stringify(layer)}`).join(",\n")}\n}}\n`;
  if (text !== last) files.write(path, text);
  return { definition, sheet, layers, meshes, made, kept, changed: text === last ? changed : [...changed, path] };
}

if (import.meta.main) {
  try {
    const { made, changed, meshes } = buildCharacter(process.argv[2] ?? courierFolder);
    console.log(changed.length ? `Made ${[...made, ...meshes.changed.map((id) => `mesh ${id}`)].join(", ") || "the module"}. Wrote ${changed.join(", ")}` : "Up to date");
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(`Not built, and the last build was kept\n${error.message}`);
    process.exitCode = 1;
  }
}
