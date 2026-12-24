/** Asks for something that only a newer engine may have. */
import { addPostProcessEffect, drawText, onFrame } from "../../runtime/rendering/index.ts";

for (let i = 0; i < 2; i++) addPostProcessEffect("glitter" as "blur");
onFrame(() => drawText("Without glitter", 20, 20, { scale: 2 }));
