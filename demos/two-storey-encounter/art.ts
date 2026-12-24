/** The figures of the encounter, drawn here as text. One letter is a dot of 2 by 2 pixels. */
import { drawSprite, uploadRgbaTexture } from "../../runtime/rendering/index.ts";
import type { SpriteOptions, TextureId } from "../../runtime/rendering/index.ts";

const PALETTE: Record<string, readonly [number, number, number]> = {
  k: [24, 26, 38], t: [44, 150, 150], T: [102, 222, 209], s: [238, 196, 160], h: [96, 60, 44], b: [92, 66, 50],
  r: [168, 52, 56], R: [226, 92, 84], g: [120, 128, 142], G: [186, 194, 206], y: [255, 205, 60], Y: [196, 140, 30], w: [246, 248, 252],
  p: [84, 64, 128], P: [150, 120, 214],
};

const ART = {
  hero: [
    "....hhhh....",
    "...hhhhhh...",
    "...hssssh...",
    "...skssks...",
    "...ssssss...",
    "....ssss....",
    "...tTTTTt...",
    "..tTTTTTTt..",
    ".tTTTTTTTTt.",
    ".tTtTTTTtTt.",
    ".tTtTTTTtTt.",
    ".sstTTTTtss.",
    "...bbyybb...",
    "...tTTTTt...",
    "..tTTTTTTt..",
    "..tTTttTTt..",
    "...bb..bb...",
    "...bb..bb...",
    "...bb..bb...",
    "...bb..bb...",
    "..kkk..kkk..",
  ],
  guard: [
    ".....RR.....",
    "....RRRR....",
    "...gGGGGg...",
    "..gGGGGGGg..",
    "..gGkkkkGg..",
    "..gGykkyGg..",
    "..gGGkkGGg..",
    "...gGGGGg...",
    "..grRRRRrg..",
    ".gGrRRRRrGg.",
    "gGGrRRRRrGGg",
    "gGrrRRRRrrGg",
    "gGrrRyyRrrGg",
    "gGrrRyyRrrGg",
    ".ssrRRRRrss.",
    "...bbyybb...",
    "..rRRRRRRr..",
    "..rRRrrRRr..",
    "..rRRrrRRr..",
    "...gg..gg...",
    "...gG..gG...",
    "...gG..gG...",
    "...gg..gg...",
    "..kkk..kkk..",
  ],
  bat: [
    "p..............p",
    "pp....p..p....pp",
    "pPp...pppp...pPp",
    "pPPpppPyyPpppPPp",
    "pPPPPPPPPPPPPPPp",
    ".pPpPPPwwPPPpPp.",
    "..p..pPPPPp..p..",
    "......pppp......",
  ],
  fallen: [
    "................",
    "..RR....rRRr....",
    ".gGGgsrrRRRRrgg.",
    "gGkGGrRRyyRRrGgk",
    "gGkGGrRRyyRRrGgk",
    ".gGGgsrrRRRRrgg.",
  ],
  key: [
    ".yyy......",
    "yY.Yy.....",
    "y...yyyyyy",
    "yY.YyYYyYy",
    ".yyy...y.y",
  ],
  sword: [
    "...w",
    "..wG",
    "..wG",
    "..wG",
    "..wG",
    "..wG",
    "..wG",
    ".yyy",
    "..b.",
  ],
  shield: [
    "GGGGGG",
    "GTTTTG",
    "GTyyTG",
    "GTyyTG",
    "GTTTTG",
    ".GTTG.",
    "..GG..",
  ],
  stars: [
    ".y......y.",
    "yyy.y..yyy",
    ".y.yyy..y.",
    "....y.....",
  ],
} satisfies Record<string, readonly string[]>;
export type Figure = keyof typeof ART;

const DOT = 2;
const textures = new Map<Figure, TextureId>();

function textureOf(name: Figure): TextureId {
  const rows: readonly string[] = ART[name];
  if (!textures.has(name)) {
    const pixels = rows.flatMap((row) => [...row].flatMap((dot) => [...PALETTE[dot] ?? [0, 0, 0], dot === "." ? 0 : 255]));
    textures.set(name, uploadRgbaTexture(`gatehouse ${name}`, rows[0].length, rows.length, new Uint8Array(pixels)));
  }
  return textures.get(name)!;
}

/** Draw a figure with the middle of its lower edge at a pixel. */
export function drawFigure(name: Figure, x: number, y: number, look: Pick<SpriteOptions, "layer" | "depth" | "opacity" | "screenSpace" | "inSpace">): void {
  const [w, h] = [ART[name][0].length * DOT, ART[name].length * DOT];
  drawSprite({ textureId: textureOf(name), x: Math.round(x - w / 2), y: Math.round(y - h), w, h, ...look });
}
