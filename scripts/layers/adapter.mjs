// The splitter of #105 as a tool outside the engine. A build never runs it, only this does:
// node runtime/assets/build.mjs --generate layers --adapter scripts/layers/adapter.mjs scripts/layers/courier/courier.assets.json
//
// inputs: the flattened picture and the marks of a person. The cells of the result are the layers from back to front.
import { createImage, paste } from "../../runtime/assets/image.ts";
import { splitLayers } from "./split.ts";

export default {
  name: "plain-layers",
  version: "1",
  generate([flat, marks], _params, frame) {
    const layers = splitLayers(flat.image, JSON.parse(marks.text));
    const strip = createImage(layers.length * frame.w, frame.h);
    layers.forEach((layer, i) => paste(strip, layer, i * frame.w, 0));
    return strip;
  },
};
