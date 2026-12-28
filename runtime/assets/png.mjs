// Read and write PNG files with Node's zlib. Only the build uses this. The engine decodes images in Rust.
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Values per pixel by color type: gray, RGB, palette, gray with alpha, RGBA. */
const VALUES = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Undo the filter of each row. `size` is the number of bytes from one pixel to the next. */
function unfilter(data, rowBytes, height, size) {
  const rows = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (rowBytes + 1)];
    if (filter > 4) throw new Error(`unknown filter ${filter}`);
    if (filter === 0) {
      data.copy(rows, y * rowBytes, y * (rowBytes + 1) + 1, (y + 1) * (rowBytes + 1));
      continue;
    }
    for (let x = 0; x < rowBytes; x++) {
      const at = y * rowBytes + x;
      const left = x >= size ? rows[at - size] : 0;
      const up = y > 0 ? rows[at - rowBytes] : 0;
      const corner = x >= size && y > 0 ? rows[at - rowBytes - size] : 0;
      const guess = left + up - corner;
      const [dLeft, dUp, dCorner] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = dLeft <= dUp && dLeft <= dCorner ? left : dUp <= dCorner ? up : corner;
      const add = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : paeth;
      rows[at] = data[y * (rowBytes + 1) + 1 + x] + add;
    }
  }
  return rows;
}

/** Read a PNG as `{ width, height, data }` with 8-bit RGBA. Color profiles are ignored. */
export function decodePng(bytes) {
  const file = Buffer.from(bytes);
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  const parts = {};
  for (let at = 8; at < file.length;) {
    if (at + 12 > file.length) throw new Error("the file is cut off");
    const length = file.readUInt32BE(at);
    if (at + 12 + length > file.length) throw new Error("the file is cut off");
    const type = file.toString("latin1", at + 4, at + 8);
    if (crc32(file.subarray(at + 4, at + 8 + length)) !== file.readUInt32BE(at + 8 + length)) throw new Error(`damaged ${type} data`);
    (parts[type] ??= []).push(file.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  if (!parts.IHDR || !parts.IDAT || !parts.IEND) throw new Error("the file is cut off");
  const header = parts.IHDR[0];
  const [width, height, depth, type, interlaced] = [header.readUInt32BE(0), header.readUInt32BE(4), header[8], header[9], header[12]];
  if (interlaced) throw new Error("interlaced PNGs are not supported. Save it without interlacing");
  if (!(type in VALUES) || (depth !== 8 && type !== 3)) throw new Error(`${depth} bits per value are not supported. Save it with 8`);
  const bits = VALUES[type] * depth;
  const rowBytes = Math.ceil((width * bits) / 8);
  const raw = inflateSync(Buffer.concat(parts.IDAT));
  if (raw.length !== (rowBytes + 1) * height) throw new Error("wrong amount of pixel data");
  const rows = unfilter(raw, rowBytes, height, Math.ceil(bits / 8));

  const [palette, transparent] = [parts.PLTE?.[0], parts.tRNS?.[0]];
  if (type === 3 && !palette) throw new Error("the palette is missing");
  // For gray and RGB, tRNS names one color that is transparent, with 16 bits per value.
  const isClear = (...values) => transparent !== undefined && values.every((value, i) => transparent.readUInt16BE(i * 2) === value);
  if (type === 6) return { width, height, data: new Uint8Array(rows.buffer, rows.byteOffset, rows.length) };
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * rowBytes + x * VALUES[type];
      const [a, b, c] = rows.subarray(at, at + VALUES[type]);
      let rgba;
      if (type === 0) rgba = [a, a, a, isClear(a) ? 0 : 255];
      else if (type === 2) rgba = [a, b, c, isClear(a, b, c) ? 0 : 255];
      else if (type === 4) rgba = [a, a, a, b];
      else {
        const packed = rows[y * rowBytes + Math.floor((x * depth) / 8)];
        const index = (packed >> (8 - depth - ((x * depth) % 8))) & ((1 << depth) - 1);
        if (index * 3 + 2 >= palette.length) throw new Error(`color ${index} is not in the palette`);
        rgba = [...palette.subarray(index * 3, index * 3 + 3), transparent?.[index] ?? 255];
      }
      data.set(rgba, (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function chunk(type, content) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), content]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(content.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), body.length + 4);
  return result;
}

/** Write an image as an 8-bit RGBA PNG. */
export const encodePng = (image) => encode(image, 6);

/**
 * Write an image with one byte for each pixel, whose values are numbers and no colors. Its palette gives each number the
 * gray with that value. A gray PNG would do, but WebKit converts those: on an iPhone, 27 became 25.
 */
export const encodeNumbersPng = (image) =>
  encode(image, 3, chunk("PLTE", Buffer.from(Array.from({ length: 256 }, (_, number) => [number, number, number]).flat())));

function encode({ width, height, data }, type, palette = Buffer.alloc(0)) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, type, 0, 0, 0], 8);
  const rowBytes = width * VALUES[type];
  const rows = Buffer.alloc((rowBytes + 1) * height);
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), palette, chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
