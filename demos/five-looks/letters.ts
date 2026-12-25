/**
 * Letters as lines, in a field 4 wide and 6 high with y down. The tube draws them with its beam, the ink with a brush,
 * and the clay ones are rolled along them. Each part is a line through its points.
 */
export type Point = readonly [x: number, y: number];
export type Line = readonly Point[];

const GLYPHS: Readonly<Record<string, string>> = {
  A: "0,6 2,0 4,6|.7,4 3.3,4", B: "0,0 0,6 2.8,6 4,5.2 4,3.8 2.8,3 0,3|2.8,3 3.7,2.3 3.7,.8 2.6,0 0,0", C: "4,1 2.9,0 1.1,0 0,1.4 0,4.6 1.1,6 2.9,6 4,5",
  D: "0,0 0,6 2.3,6 4,4.3 4,1.7 2.3,0 0,0", E: "4,0 0,0 0,6 4,6|0,3 3,3", F: "4,0 0,0 0,6|0,3 3,3", G: "4,1 2.9,0 1.1,0 0,1.4 0,4.6 1.1,6 2.9,6 4,4.8 4,3.2 2.4,3.2",
  H: "0,0 0,6|4,0 4,6|0,3 4,3", I: "1,0 1,6", J: "3,0 3,4.6 2,6 1,6 0,4.8", K: "0,0 0,6|4,0 0,3.4|1.4,2.4 4,6", L: "0,0 0,6 3.6,6", M: "0,6 0,0 2.2,3.4 4.4,0 4.4,6",
  N: "0,6 0,0 4,6 4,0", O: "1.2,0 2.8,0 4,1.4 4,4.6 2.8,6 1.2,6 0,4.6 0,1.4 1.2,0", P: "0,6 0,0 2.8,0 4,1 4,2.4 2.8,3.3 0,3.3", Q: "1.2,0 2.8,0 4,1.4 4,4.6 2.8,6 1.2,6 0,4.6 0,1.4 1.2,0|2.4,4.2 4.2,6.4",
  R: "0,6 0,0 2.8,0 4,1 4,2.2 2.8,3.1 0,3.1|2,3.1 4,6", S: "3.9,.9 2.8,0 1.2,0 0,1 .2,2.2 1.4,2.9 2.8,3.2 4,4.1 3.9,5.2 2.8,6 1.2,6 0,5.1", T: "0,0 4,0|2,0 2,6",
  U: "0,0 0,4.6 1.2,6 2.8,6 4,4.6 4,0", V: "0,0 2,6 4,0", W: "0,0 1.2,6 2.5,1.8 3.8,6 5,0", X: "0,0 4,6|4,0 0,6", Y: "0,0 2,3 4,0|2,3 2,6", Z: "0,0 4,0 0,6 4,6",
  0: "1.2,0 2.8,0 4,1.4 4,4.6 2.8,6 1.2,6 0,4.6 0,1.4 1.2,0|1,4.6 3,1.4", 1: "0,1.3 1.4,0 1.4,6", 2: "0,1.2 1.2,0 2.8,0 4,1.2 3.7,2.6 0,6 4,6", 3: "0,.6 1.2,0 2.8,0 3.8,.9 3.6,2.2 2.4,2.9 1.4,2.9|2.4,2.9 4,3.9 4,5 2.8,6 1.2,6 0,5.3",
  4: "3,6 3,0 0,4 4,4", 5: "3.8,0 .4,0 .2,2.7 2.6,2.4 4,3.6 4,4.9 2.8,6 1.2,6 0,5.3", 6: "3.6,.4 2.4,0 1.1,.6 0,2.6 0,4.6 1.2,6 2.8,6 4,4.8 4,3.8 2.8,2.8 1.2,2.8 0,3.8", 7: "0,0 4,0 1.4,6",
  8: "1.3,2.9 .2,2 .2,.9 1.3,0 2.7,0 3.8,.9 3.8,2 2.7,2.9 1.3,2.9 0,3.9 0,5 1.2,6 2.8,6 4,5 4,3.9 2.7,2.9", 9: "4,2.2 2.8,3.2 1.2,3.2 0,2.2 0,1.2 1.2,0 2.8,0 4,1.4 4,3.4 2.9,5.4 1.6,6 .4,5.6",
  "-": ".4,3 3,3", ".": "0,5.7 .3,6", ",": ".5,5.4 0,6.8", "!": ".5,0 .5,4|.5,5.6 .5,6", "?": "0,1 1.2,0 2.8,0 4,1 3.8,2.2 2,3.4 2,4.2|2,5.6 2,6", "'": ".5,0 .2,1.6", "+": "0,3 4,3|2,1 2,5", ":": ".5,1.6 .5,2|.5,4.4 .5,4.8", "/": "0,6 3,0",
};
const lines = new Map(Object.entries(GLYPHS).map(([char, text]) => [char, text.split("|").map((part): Line => part.split(" ").map((pair) => { const [x, y] = pair.split(",").map(Number); return [x, y]; }))]));
const wide = new Map([...lines].map(([char, parts]) => [char, Math.max(...parts.flat().map(([x]) => x))]));
const GAP = 1.7, SPACE = 2.4;

export const linesOf = (char: string): readonly Line[] => lines.get(char) ?? [];
/** How wide a text is, if letters are 6 high. */
export const widthOf = (text: string): number => [...text.toUpperCase()].reduce((sum, char) => sum + (wide.get(char) ?? SPACE) + GAP, -GAP);

/** Calls `draw` for each line of a text whose letters are `size` high. `align` is how much of its width lies left of x. */
export function write(text: string, x: number, y: number, size: number, align: number, draw: (line: Line, letter: number) => void): void {
  const scale = size / 6;
  let at = x - widthOf(text) * scale * align;
  [...text.toUpperCase()].forEach((char, i) => {
    for (const line of linesOf(char)) draw(line.map(([px, py]): Point => [at + px * scale, y + py * scale]), i);
    at += ((wide.get(char) ?? SPACE) + GAP) * scale;
  });
}
