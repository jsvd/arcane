/**
 * The pictures of the look "Pixel", one letter for each pixel: 0 to 9 and a to f are the 16 colors, and a dot is nothing.
 * A picture with rows of 8 letters is only the left half, and the right one is its mirror image.
 */
export const PALETTE = [
  "0d0b14", "211e3d", "3b3663", "625d90", "9a97bd", "f0ecf4", "1c4a55", "2f8f86",
  "7ed267", "f6e05e", "f39a3a", "dc4a3c", "7c2445", "ec8ea6", "8f5c3c", "3f7cdc",
] as const;
/** What each color becomes in the shade. */
export const SHADE = [0, 0, 1, 2, 3, 4, 1, 6, 7, 10, 14, 12, 1, 12, 12, 2] as const;

const rows = (text: string): string[] => text.trim().split("\n").map((row) => row.trim());
const mirrored = (text: string): string[] => rows(text).map((row) => (row.length === 8 ? row + [...row].reverse().join("") : row));
const swap = (lines: readonly string[], from: string, to: string, first = 0, last = 99): string[] =>
  lines.map((row, y) => (y < first || y > last ? row : [...row].map((char) => (from.includes(char) ? to[from.indexOf(char)] : char)).join("")));
/** The four steps of a walk: up on one foot, down, up on the other, down. */
const walk = (body: readonly string[], legs: readonly (readonly string[])[]): string[][] => legs.map((feet, i) => {
  const all = i % 2 ? body.slice() : [...body.slice(1), body.at(-1)!];
  return [...all, ...feet];
});
const EMPTY = "................";

const heroFront = mirrored(`
........
......bb
....0bbb
...044bb
..044555
..044544
..040000
..0400a0
..040000
...03444
..0ff099
.0ff0445
.0ff0344
..0f0333`);
const heroBack = mirrored(`
........
......bb
....0bbb
...044bb
..0445bb
..04444b
..044444
..034444
..003333
...0ffff
..0fffff
.0ffffff
.0fffff2
..0ffff2`);
const heroSide = rows(`
................
...bbbb.........
..bbbbbb0.......
.bb.0444440.....
.b.044555540....
...044444440....
...044400000....
...04440a0a0....
...034400000....
....0344440.....
...0ff0990......
..0fff04450.....
..0fff03440.....
...0ff03330.....`);
const heroLegs = [
  ["....0330000.....", "....000........."], ["....03300330....", "....00000000...."], [".....0000330....", ".........000...."], ["....03300330....", "....00000000...."],
];

const ogreFront = mirrored(`
.50.....
.550....
..500000
..078888
.0788888
.0780088
.078bb08
.0788888
.0780000
..075005
..077888
.0077777
07807788
0780eeee
.00eaeee`);
const ogreSide = rows(`
................
....55..........
....0550000.....
...07755888.....
..0777888880....
..0777880080....
..077888bb00....
..0777888880....
..0777850000....
...077755000....
..00777888......
.0777077880.....
.0778007780.....
..0eeeeeee0.....
...eaeeaee0.....`);
const ogreBack = swap(ogreFront, "b05", "887", 4, 9);
const ogreLegs = [["...0770..00....."], ["...0770..0770..."], [".....00..0770..."], ["...0770..0770..."]];
/** Both arms up, and a club over the head. */
const ogreReady = rows(`
..0eee0.........
.0eaaee0........
.0eeaae0.....50.
..0eee05000005..
...0e0788888800.
..0880788888870.
..0880780088008.
...0807bb088bb0.
....00788888880.
.....0780000008.
.....0750000570.
.....00778888770
......0777777080
......0eeeeee00.
......0eaeeae0..
......0770770...`);

const bonesFront = mirrored(`
........
....0000
...05555
..055555
..055005
..0500b0
..045005
...04550
...04545
....0444
...05054
..050500
..050555
...00500`);
const bonesSide = rows(`
................
....000000......
...05555550.....
..0555555550....
..0555550050....
..04555500b0....
..0445555550....
...044554500....
....04454450....
.....044440.....
....05500.......
....05055550....
....0505000.....
.....005550.....`);
const bonesBack = swap(bonesFront, "b0", "55", 4, 8);
const bonesLegs = [["....0500000.....", "....0550........"], ["....0500050.....", "....05500550...."], [".....00.050.....", "........0550...."], ["....0500050.....", "....05500550...."]];

const chest = mirrored(`
................
................
................
..000000
.0eeeeee
0eaaaaaa
0ea9eeee
0eeeeeee
00000000
099eee99
0e9eee90
0eeeee99
0ccc9ccc
0cccccc9
.0000000
................`);
const chestOpen = mirrored(`
..000000
.0eeeeee
0eaaaaaa
0eeeeeee
0cccc9cc
00000000
01111111
0e111111
0eeeeeee
09eeeeee
0e9eeeee
0eeeeeee
0ccc9ccc
0cccccc9
.0000000
................`);
const flames = [
  mirrored("........\n.......9\n......99\n......a9\n.....a99\n.....a95\n......a9"), rows(".........9......\n......9.99......\n......9999a.....\n.....a9999a.....\n.....a95599.....\n.....aa959a.....\n......a99a......"),
  mirrored("........\n......9.\n......99\n.....a99\n.....a95\n.....a95\n......a9"), rows("......9.........\n......99.9......\n.....a9999......\n.....a9999a.....\n.....99559a.....\n.....a959aa.....\n......a99a......"),
];
const bowl = mirrored(`
...03a99
...00333
....0344
.....034
......03
......03
.....034
....0344
....0000`);

export const ART: Readonly<Record<string, readonly string[]>> = {
  ...Object.fromEntries([
    ["hero.down", heroFront, heroLegs], ["hero.up", heroBack, heroLegs], ["hero.right", heroSide, heroLegs],
    ["hunter.down", ogreFront, ogreLegs], ["hunter.up", ogreBack, ogreLegs], ["hunter.right", ogreSide, ogreLegs],
    ["shooter.down", bonesFront, bonesLegs], ["shooter.up", bonesBack, bonesLegs], ["shooter.right", bonesSide, bonesLegs],
  ].flatMap(([name, body, legs]) => walk(body as string[], legs as string[][]).map((frame, i) => [`${name}.${i}`, frame]))),
  "ready.0": ogreReady, "ready.1": [EMPTY, ...ogreReady.slice(0, 15)],
  chest, "chest.open": chestOpen,
  ...Object.fromEntries(flames.map((flame, i) => [`lamp.${i}`, [...flame, ...bowl]])),
  "lamp.out": [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, ...swap(bowl, "a9", "11")],
  potion: mirrored("........\n........\n........\n.....0ee\n.....0ee\n......04\n......04\n.....045\n....0444\n...04bbb\n...0bbb5\n...0bbdb\n...0bbbb\n....0bbb\n.....000"),
  sword: rows("................\n............000.\n...........0550.\n..........05540.\n.........05540..\n........05540...\n...0...05540....\n..090.05540.....\n..0990554 0.....\n...0999 0.......\n....0990........\n...0e0990.......\n..0e0.090.......\n.0a0...0........\n..0............."
    .replaceAll(" ", "0")),
  key: rows(".00000..\n0999990.\n0900090.\n0900090.\n0999990.\n.00900..\n..090...\n..0999..\n..090...\n..0999..\n..0000.."),
  stairs: rows("0000000000000000\n0444444444444440\n0333333333333330\n0111111111111110\n0133333333333310\n0122222222222210\n0111111111111110\n0112222222222110\n0111111111111110\n0111222222221110\n0111000000001110\n0111100000011110\n0111100000011110\n0111110000111110\n0000000000000000\n1111111111111111"),
  gate: rows("0000000000000000\n0aa0aa0aa0aa0aa0\n0ee0ee0ee0ee0ee0\n0ee0ee0ee0ee0ee0\n0444444444444440\n0ee0ee0000ee0ee0\n0ee0ee0990ee0ee0\n0ee0e099990e0ee0\n0ee0e090090e0ee0\n0ee0e099990e0ee0\n0444440000444440\n0ee0ee0ee0ee0ee0\n0ee0ee0ee0ee0ee0\n0cc0cc0cc0cc0cc0\n0000000000000000\n1111111111111111"),
  heart: rows(".00.00..\n0bb0bb0.\n0b5bbb0.\n0bbbbb0.\n0cbbbc0.\n.0cbc0..\n..0c0...\n...0...."),
  "heart.gone": rows(".00.00..\n0110110.\n0111110.\n0111110.\n0111110.\n.01110..\n..010...\n...0...."),
  arrow: rows("e.........5.\n4e444444455.\ne.........5."),
  bow: rows("ee.....\n0eee...\n40.ee..\n4..0e0.\n4...ea.\n4...ea.\n4...ea.\n4..0e0.\n40.ee..\n0eee...\nee....."),
  alert: rows(".000.\n0bbb0\n0bbb0\n0bbb0\n.0b0.\n.000.\n.0b0.\n.000."),
  corner: rows("bbbb\nb...\nb...\nb..."),
  chevron: rows("bb..\n.bb.\n..bb\n.bb.\nbb.."),
  "puff.0": rows("................\n................\n................\n................\n................\n.......55.......\n.....555555.....\n.....555555.....\n....55555555....\n.....555555.....\n......5555......"),
  "puff.1": rows("................\n................\n.......44.......\n....55.44.55....\n...5555..5555...\n...5555.55554...\n....55..555.....\n..44..55..555...\n..44.5555.5555..\n.....5555..55...\n......55........\n...55......44...\n...55......44..."),
  "puff.2": rows("................\n.......4........\n...44......4....\n...44...........\n............44..\n.4..........44..\n................\n.....4..........\n................\n..44.......4....\n..44............\n.........44.....\n....4....44....."),
};

/** What each color becomes close to the lamp. */
export const LIT = [0, 2, 3, 4, 4, 5, 7, 7, 8, 9, 10, 11, 11, 13, 10, 15] as const;

/** Three wide and five high: each row is a number whose bits are its pixels. */
const FONT: Readonly<Record<string, string>> = {
  A: "25755", B: "65656", C: "34443", D: "65556", E: "74647", F: "74644", G: "34553", H: "55755", I: "72227", J: "11152", K: "55655", L: "44447", M: "57755", N: "65555", O: "25552", P: "65644", Q: "25563", R: "65655",
  S: "34216", T: "72222", U: "55557", V: "55552", W: "55775", X: "55255", Y: "55222", Z: "71247", 0: "75557", 1: "26227", 2: "61247", 3: "61216", 4: "55711", 5: "74616", 6: "34657", 7: "71122", 8: "75757", 9: "75316", "-": "00700", "!": "22202", "'": "22000", "+": "02720",
};
export const glyphOf = (char: string): readonly string[] | null => {
  const glyph = FONT[char];
  return glyph ? [...glyph].map((row) => [4, 2, 1].map((bit) => (Number(row) & bit ? "5" : ".")).join("")) : null;
};
export const LETTERS = Object.keys(FONT);
