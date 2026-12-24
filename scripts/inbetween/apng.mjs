// Write an animated PNG, which browsers play. Every frame is a whole picture of the same size.
import { crc32 } from "node:zlib";
import { encodePng } from "../../runtime/assets/png.mjs";

function chunk(type, content) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), content]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(content.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), body.length + 4);
  return result;
}

/** The content of the first chunk of a type in a PNG. */
function read(png, type) {
  for (let at = 8; ; at += png.readUInt32BE(at) + 12) {
    if (png.toString("latin1", at + 4, at + 8) === type) return png.subarray(at + 8, at + 8 + png.readUInt32BE(at));
  }
}

/** `frames` are `{ image, seconds }`. The animation repeats without end. */
export function encodeAnimation(frames) {
  const pngs = frames.map(({ image }) => encodePng(image));
  const count = Buffer.alloc(8);
  count.writeUInt32BE(frames.length, 0);
  let order = 0;
  const parts = frames.flatMap(({ image, seconds }, i) => {
    const control = Buffer.alloc(26);
    [order++, image.width, image.height, 0, 0].forEach((value, at) => control.writeUInt32BE(value, at * 4));
    control.writeUInt16BE(Math.round(seconds * 1000), 20);
    control.writeUInt16BE(1000, 22);
    const data = read(pngs[i], "IDAT");
    // The first frame is also the still picture. Later ones carry a number in front of their data.
    if (i === 0) return [chunk("fcTL", control), chunk("IDAT", data)];
    const number = Buffer.alloc(4);
    number.writeUInt32BE(order++, 0);
    return [chunk("fcTL", control), chunk("fdAT", Buffer.concat([number, data]))];
  });
  return Buffer.concat([pngs[0].subarray(0, 8), chunk("IHDR", read(pngs[0], "IHDR")), chunk("acTL", count), ...parts, chunk("IEND", Buffer.alloc(0))]);
}
