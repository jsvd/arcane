// The two revisions of the garment of #105, as an artist makes them who has the layers: only the cloak is touched.
// node scripts/layers/revise.mjs    writes the two cloaks in courier/revisions again
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng, encodePng } from "../../runtime/assets/png.mjs";
import { courierFolder } from "./build.mjs";

const CLOAK = 3;
const image = (path) => decodePng(readFileSync(join(courierFolder, path)));

/** Paint with the transparency locked: the colors of `paint` where it is solid, and the alpha of `layer`. */
export function paintOver(layer, paint) {
  const data = layer.data.slice();
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 0 && paint.data[at + 3] === 255) data.set(paint.data.subarray(at, at + 3), at);
  return { ...layer, data };
}

/** Put the cloak of a revision into the character in `folder`, a copy of the courier. */
export function revise(folder, revision) {
  const path = join(folder, "courier.assets.json");
  const text = readFileSync(path, "utf8");
  if (!text.includes("fixes/cloak.png")) throw new Error(`There is no corrected cloak in cell ${CLOAK} to replace`);
  writeFileSync(path, text.replace("fixes/cloak.png", `revisions/cloak-${revision}.png`));
}

if (import.meta.main) {
  mkdirSync(join(courierFolder, "revisions"), { recursive: true });
  const write = (name, picture) => writeFileSync(join(courierFolder, `revisions/${name}.png`), encodePng(picture));
  write("cloak-striped", paintOver(image("fixes/cloak.png"), image("hand/cloak-striped.png")));
  write("cloak-cut", image("hand/cloak-cut.png")); // Another outline has to be drawn again, with or without a splitter
}
