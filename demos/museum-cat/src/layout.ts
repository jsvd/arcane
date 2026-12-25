/** Where things are on the glass, for every size of window, upright and sideways. Drawing, mouse and fingers all ask here. */
import type { Box } from "./pen.ts";

export type Size = Readonly<{ width: number; height: number }>;
export type Disc = Readonly<{ x: number; y: number; r: number }>;

/** Everything on the glass grows with a large window. On a phone, 1 is a pixel as web pages count them: a finger needs 44. */
export const unitOf = ({ width, height }: Size): number => Math.max(1, Math.min(width / 800, height / 600));
const isUpright = ({ width, height }: Size): boolean => height > width;

// --- While playing ---

export type TouchLayout = Readonly<{ stick: Disc; buttons: Readonly<Record<"jump" | "paw" | "meow", Disc>>; pause: Disc }>;

/** Height of the strip that belongs to the thumbs if the phone is upright. Sideways they get the corners, where no room is. */
const STRIP = 196;
/** Height of the line at the top with the vases and the button for a pause. */
const TOP = 48;

/** The stick stands left and the buttons right, each where a thumb comes to by itself, and none over the room. */
export function touchLayout({ width: w, height: h }: Size): TouchLayout {
  const upright = isUpright({ width: w, height: h });
  // On a tablet, thumbs are at the edges and not in the middle.
  return {
    stick: upright ? { x: Math.min(98, w * 0.25), y: h - 92, r: 56 } : { x: 74, y: h - 74, r: 56 },
    buttons: upright
      ? { paw: { x: w - 132, y: h - 62, r: 39 }, jump: { x: w - 52, y: h - 104, r: 39 }, meow: { x: w - 142, y: h - 148, r: 29 } }
      : { paw: { x: w - 128, y: h - 48, r: 37 }, jump: { x: w - 48, y: h - 84, r: 37 }, meow: { x: w - 44, y: h - 164, r: 28 } },
    pause: pauseButton({ width: w, height: h }),
  };
}

export const pauseButton = (size: Size): Disc => { const u = unitOf(size); return { x: size.width - 26 * u, y: 26 * u, r: 20 * u }; };

/** The part of the window that belongs to the room while it is played. */
export function roomArea(size: Size, touch: boolean): Box {
  const { width: w, height: h } = size;
  return touch && isUpright(size) ? { x: 0, y: TOP, w, h: h - TOP - STRIP } : { x: 0, y: 0, w, h };
}

// --- Menus ---

export type Page = "title" | "rooms" | "options" | "pause" | "won" | "end";
/** `head` is for the title and the picture, `items` for what can be chosen, in their order. `panel` is the paper behind both, after a win. */
export type MenuLayout = Readonly<{ head: Box; items: readonly Box[]; panel: Box | null }>;

/** Columns and rows for so many cards, so that each is as large as it can be. */
function gridOf(count: number, { w, h }: Box, gap: number): { columns: number; cardW: number; cardH: number } {
  let best = { columns: 1, cardW: 0, cardH: 0, good: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const cardW = (w - gap * (columns - 1)) / columns, cardH = Math.min((h - gap * (rows - 1)) / rows, cardW * 0.95);
    // How large its picture can be: beside the words on a flat card, above them on a high one.
    const good = Math.max(Math.min(cardH * 1.5, cardW * 0.42), Math.min((cardH - 66) * 1.5, cardW));
    if (good > best.good) best = { columns, cardW, cardH, good };
  }
  return best;
}

export function menuLayout(page: Page, count: number, size: Size): MenuLayout {
  const { width: w, height: h } = size;
  const u = unitOf(size), margin = 16 * u, upright = isUpright(size);

  if (page === "rooms") {
    // The last item leads back. It stands in the corner, beside the title.
    const top = 58 * u, gap = 10 * u, cards = count - 1;
    const area: Box = { x: margin, y: top, w: Math.min(w - 2 * margin, 1100 * u), h: h - top - margin };
    const { columns, cardW, cardH } = gridOf(cards, area, gap);
    const rows = Math.ceil(cards / columns);
    const left = (w - columns * cardW - (columns - 1) * gap) / 2, high = area.y + (area.h - rows * cardH - (rows - 1) * gap) / 2;
    const items = Array.from({ length: cards }, (_, i): Box => {
      const row = Math.floor(i / columns);
      // A last row that is not full stands in the middle.
      const missing = row === rows - 1 ? rows * columns - cards : 0;
      return { x: left + ((i % columns) + missing / 2) * (cardW + gap), y: high + row * (cardH + gap), w: cardW, h: cardH };
    });
    return { head: { x: 70 * u, y: 0, w: w - 140 * u, h: top }, items: [...items, { x: 8 * u, y: 6 * u, w: 52 * u, h: 46 * u }], panel: null };
  }

  if (page === "won") {
    // On a phone sideways it stands beside the room, everywhere else below it. The room gets what is left, see `roomBeside`.
    const beside = !upright && h < 480;
    const wide = beside ? Math.min(340, w * 0.46) : Math.min(w - 2 * margin, 640 * u), high = (upright || beside ? 216 : 158) * u;
    const panel: Box = beside ? { x: w - wide - margin, y: (h - high) / 2, w: wide, h: high } : { x: (w - wide) / 2, y: h - high - margin, w: wide, h: high };
    const pad = 14 * u, gap = 8 * u, each = (panel.w - 2 * pad - (count - 1) * gap) / count;
    const items = Array.from({ length: count }, (_, i): Box => ({ x: panel.x + pad + i * (each + gap), y: panel.y + panel.h - pad - 48 * u, w: each, h: 48 * u }));
    return { head: { x: panel.x + pad, y: panel.y + pad, w: panel.w - 2 * pad, h: panel.h - 3 * pad - 48 * u }, items, panel };
  }

  const gap = 10 * u;
  // Sideways, the choices stand beside the title. Upright they are at the bottom, near the thumb.
  const side: Box = upright ? { x: 0, y: 0, w, h } : { x: w * 0.58, y: 0, w: w * 0.42, h };
  const wide = Math.min(320 * u, side.w - 2 * margin);
  const high = Math.min(54 * u, (h - 2 * margin - (count - 1) * gap) / count);
  const total = count * high + (count - 1) * gap;
  const top = upright ? h - total - Math.max(24, h * 0.07) : (h - total) / 2;
  const items = Array.from({ length: count }, (_, i): Box => ({ x: side.x + (side.w - wide) / 2, y: top + i * (high + gap), w: wide, h: high }));
  const head: Box = upright ? { x: margin, y: margin, w: w - 2 * margin, h: top - 2 * margin } : { x: margin, y: margin, w: w * 0.58 - margin, h: h - 2 * margin };
  return { head, items, panel: null };
}

/** What the paper after a win leaves free for the room. */
export function roomBeside({ width: w, height: h }: Size, panel: Box): Box {
  return panel.y > h / 2 || panel.x < w * 0.3 ? { x: 0, y: 0, w, h: panel.y } : { x: 0, y: 0, w: panel.x, h };
}

/** The item that an arrow leads to: the nearest one on that side, or around the edge to the other end. */
export function neighbour(items: readonly Box[], from: number, dx: number, dy: number): number {
  const middle = ({ x, y, w, h }: Box): readonly [number, number] => [x + w / 2, y + h / 2];
  const [fx, fy] = middle(items[from]);
  const ways = items.map((item, i) => {
    const [x, y] = middle(item);
    return { i, ahead: (x - fx) * dx + (y - fy) * dy, aside: Math.abs((x - fx) * dy) + Math.abs((y - fy) * dx) };
  }).filter(({ i }) => i !== from);
  const before = ways.filter(({ ahead }) => ahead > 2).sort((a, b) => a.ahead + 2.5 * a.aside - b.ahead - 2.5 * b.aside)[0];
  if (before) return before.i;
  const around = ways.filter(({ ahead }) => ahead < -2).sort((a, b) => a.ahead + 2.5 * a.aside - b.ahead - 2.5 * b.aside)[0];
  return around && around.aside < items[from].w ? around.i : from;
}

/** The part of a scale that can be touched: the right half of its plate. */
export const scaleBar = ({ x, y, w, h }: Box): Box => ({ x: x + w * 0.42, y: y + h * 0.2, w: w * 0.52, h: h * 0.6 });
/** Which value a finger at this place means, from 0 to `most`. Left of the bar is nothing at all. */
export function scaleValue(box: Box, x: number, most: number): number {
  const bar = scaleBar(box);
  return Math.min(most, Math.max(0, Math.ceil(((x - bar.x) / bar.w) * most)));
}
