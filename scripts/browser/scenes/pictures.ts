// The formats of pictures, for scripts/check-browser.mjs --native. The PNG, a WebP without loss, one with loss and
// transparent parts, and one with loss that covers everything. The first two hold the same pixels.
import { drawSprite, loadTexture, onFrame, setBackgroundColor } from "../../../runtime/rendering/index.ts";

const pictures = ["picture.png", "lossless.webp", "lossy.webp", "opaque.webp"].map((path) => loadTexture(path));

setBackgroundColor({ r: 0.2, g: 0.2, b: 0.2 });
onFrame(() => pictures.forEach((textureId, i) => drawSprite({ textureId, x: 4 + i * 200, y: 200, w: 192, h: 192 })));
