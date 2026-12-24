// The prototype as a tool outside the engine. A build never runs it, only this does:
// node runtime/assets/build.mjs --generate swing --adapter scripts/inbetween/adapter.mjs scripts/inbetween/smith/smith.assets.json
//
// inputs: the two keyframes. params.span: ticks from the first to the second. params.times: ticks to make.
import { createImage, paste } from "../../runtime/assets/image.ts";
import { inbetween } from "./gated-flow.ts";

export default {
  name: "gated-flow",
  version: "1",
  generate([from, to], { span, times, pixels }, frame) {
    const cells = times.map((time) => inbetween(from.image, to.image, time / span, { pixels }));
    const strip = createImage(cells.length * frame.w, frame.h);
    cells.forEach((cell, i) => paste(strip, cell, i * frame.w, 0));
    return strip;
  },
};
