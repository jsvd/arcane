/**
 * From a level as somebody wrote it to a level that can be played: fills in what is usual, and says in plain words what
 * cannot work and what to write instead. It needs no engine, so the tools can ask it too.
 */
import type { LevelData, LevelSource, Look, Thing, Tile } from "./types.ts";

/** Columns, rows and height of each look, if a level does not say otherwise. */
export const USUAL: Readonly<Record<Look, Readonly<{ size: readonly [number, number]; height: number }>>> = {
  stand: { size: [0.625, 0.625], height: 44 },
  stone: { size: [0.75, 2], height: 100 },
  bench: { size: [1.5, 0.5], height: 24 },
  plant: { size: [0.625, 0.625], height: 96 },
  stool: { size: [0.625, 0.625], height: 24 },
  case: { size: [1.25, 0.75], height: 72 },
  shelf: { size: [2.5, 0.75], height: 120 },
  lamp: { size: [0.375, 0.375], height: 96 },
};
/** Nobody sits on these, and no vase stands on them. */
export const NOT_FLAT: readonly Look[] = ["plant", "lamp"];
/** The most columns and rows together that a window of 800 by 600 shows without scrolling. */
const LARGEST = 25;

const place = ([column, row]: Tile): string => `column ${column}, row ${row}`;

/** Letters to change, add or leave out to get from one word to the other. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}
/** "Did you mean this one? There are: all of them." */
function instead(wrong: string, known: readonly string[]): string {
  if (known.length === 0) return "There are none.";
  const [nearest] = [...known].sort((a, b) => apart(wrong, a) - apart(wrong, b));
  return `${apart(wrong, nearest) <= Math.max(2, wrong.length / 3) ? `Did you mean "${nearest}"? ` : ""}There are: ${known.join(", ")}.`;
}

function completeThing({ tile, ...thing }: LevelSource["things"][number]): Thing {
  const usual = USUAL[thing.look] ?? { size: [1, 1], height: 44 };
  const size = thing.size ?? usual.size;
  const at: Tile = thing.at ?? (tile ? [tile[0] + (1 - size[0]) / 2, tile[1] + (1 - size[1]) / 2] : [Number.NaN, Number.NaN]);
  return { id: thing.id, look: thing.look, at, size, height: thing.height ?? usual.height };
}

/** Everything that is wrong with a level, each in one sentence for somebody who does not know the code. */
export function problemsIn(source: LevelSource): readonly string[] {
  const problems: string[] = [];
  const { map, vases, guards, cushion, door, pictures, lights = [], dogs = [] } = source;
  const things = source.things.map(completeThing);
  const rows = map.length, columns = map[0]?.length ?? 0;
  const say = (text: string): void => { problems.push(text); };

  map.forEach((row, y) => {
    if (row.length !== columns) say(`Row ${y} of the map has ${row.length} letters, and row 0 has ${columns}. All rows need the same.`);
    const odd = /[^#.]/.exec(row);
    if (odd) say(`Row ${y} of the map has "${odd[0]}" in column ${odd.index}. Only # for wall and . for floor are known. Things go into the list "things".`);
    const open = y === 0 || y === rows - 1 ? row.indexOf(".") : row[0] === "." ? 0 : row[columns - 1] === "." ? columns - 1 : -1;
    if (open >= 0) say(`The map is open at ${place([open, y])}. Close its edge with #.`);
  });
  if (columns + rows > LARGEST) say(`The map has ${columns} columns and ${rows} rows. Together they may be ${LARGEST} at most, or the room does not fit into the window.`);
  if (problems.length > 0) return problems;
  const isFloor = (x: number, y: number): boolean => map[y]?.[x] === ".";

  const seen = new Map<string, string>();
  for (const [kind, list] of [["thing", things], ["vase", vases], ["guard", guards], ["light", lights], ["dog", dogs]] as const) for (const { id } of list) {
    if (seen.has(id)) say(`The ID "${id}" is there twice: a ${seen.get(id)} and a ${kind}. Every ID may be there once.`);
    seen.set(id, kind);
  }

  // Which thing is on which tile, for the messages about places.
  const over = ({ at: [x, y], size: [w, d] }: Thing, x0: number, y0: number, x1: number, y1: number): boolean => x < x1 && x + w > x0 && y < y1 && y + d > y0;
  const onTile = (x: number, y: number): Thing | undefined => things.find((thing) => over(thing, x, y, x + 1, y + 1));
  const isFree = (x: number, y: number): boolean => isFloor(x, y) && !onTile(x, y);
  things.forEach((thing, i) => {
    const { id, look, at: [x, y], size: [w, d] } = thing;
    if (!USUAL[look]) return say(`"${id}" has the look "${look}", which nobody can draw. ${instead(look, Object.keys(USUAL))}`);
    if (Number.isNaN(x)) return say(`"${id}" has no place. Give it a "tile", such as [3, 4], or its corner "at", such as [3, 4.5].`);
    for (let ty = Math.floor(y); ty < y + d; ty++) for (let tx = Math.floor(x); tx < x + w; tx++) {
      if (!isFloor(tx, ty)) return say(`"${id}" stands in the wall at ${place([tx, ty])}. It covers columns ${x} to ${x + w} and rows ${y} to ${y + d}.`);
    }
    const other = things.slice(0, i).find((one) => over(one, x, y, x + w, y + d));
    if (other) say(`"${id}" and "${other.id}" stand in each other, near ${place([Math.floor(Math.max(x, other.at[0])), Math.floor(Math.max(y, other.at[1]))])}. Move one of them.`);
  });

  const mustBeFree = (who: string, [x, y]: Tile): void => {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return say(`${who} is at ${place([x, y])}. That has to be a whole tile, without a fraction.`);
    if (isFree(x, y)) return;
    const near: Tile[] = [];
    for (let far = 1; far <= 3 && near.length === 0; far++) for (let ty = y - far; ty <= y + far; ty++) for (let tx = x - far; tx <= x + far; tx++) if (isFree(tx, ty)) near.push([tx, ty]);
    const free = near.slice(0, 4).map(([c, r]) => `[${c}, ${r}]`).join(", ");
    say(`${who} is at ${place([x, y])}, but ${isFloor(x, y) ? `"${onTile(x, y)!.id}" stands there` : "there is a wall"}. ${free ? `Free tiles beside it: ${free}.` : ""}`);
  };
  mustBeFree("The cushion", cushion);
  mustBeFree("The door", door);
  for (const { id, at } of dogs) mustBeFree(`The dog "${id}"`, at);
  for (const { id, round } of guards) {
    if (round.length === 0) say(`The guard "${id}" has an empty round. One stop makes it a post, more make it a round.`);
    round.forEach(({ at, look = [] }, i) => {
      mustBeFree(`Stop ${i + 1} of the guard "${id}"`, at);
      for (const way of look) if (!["north", "east", "south", "west"].includes(way)) say(`Stop ${i + 1} of the guard "${id}" looks to the "${way}". ${instead(way, ["north", "east", "south", "west"])}`);
    });
  }

  if (nameOf(source).length > 16) say(`The name "${nameOf(source)}" is longer than 16 letters, and does not fit on its card.`);
  if ((source.tip ?? "").length > 90) say(`The tip has ${source.tip!.length} letters. At most 90 fit on the screen of a phone.`);
  if (vases.length === 0) say("There is no vase. A level needs at least one, or it is won at once.");
  for (const { id, on } of vases) {
    const under = things.find((thing) => thing.id === on);
    if (!under) say(`The vase "${id}" stands on "${on}", which does not exist. ${instead(on, things.filter(({ look }) => !NOT_FLAT.includes(look)).map((thing) => thing.id))}`);
    else if (NOT_FLAT.includes(under.look)) say(`The vase "${id}" stands on "${on}", and a ${under.look} is not flat. Take a stand or a case.`);
  }
  for (const { id, at: [x, y], size: [w, d], lamp } of lights) {
    if (x < 0 || y < 0 || x + w > columns || y + d > rows) say(`The light "${id}" covers columns ${x} to ${x + w} and rows ${y} to ${y + d}, and the map ends at ${columns} and ${rows}.`);
    if (lamp === undefined) continue;
    const lamps = things.filter(({ look }) => look === "lamp").map((thing) => thing.id);
    if (!lamps.includes(lamp)) say(`The light "${id}" is switched by "${lamp}", and that is not a thing with the look "lamp". ${instead(lamp, lamps)}`);
  }
  for (const { at: [x, y], wall, what } of pictures) {
    if (isFloor(x, y) && !(wall === "north" ? isFloor(x, y - 1) : isFloor(x - 1, y))) continue;
    say(`The ${what} at ${place([x, y])} hangs in the air: there is no wall to the ${wall} of a floor tile there.`);
  }
  return problems;
}

/** Its name, or its ID as one: `long-hall` is "Long Hall". */
export const nameOf = ({ id, name }: LevelSource): string => name ?? id.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

/** Fills in what is usual. Throws a message with everything that is wrong. */
export function complete(source: LevelSource): LevelData {
  const problems = problemsIn(source);
  if (problems.length > 0) throw new Error(`The level "${source.id}" (src/levels/${source.id}.ts) cannot be played:\n${problems.map((text) => `- ${text}`).join("\n")}`);
  return { ...source, name: nameOf(source), tip: source.tip ?? "", things: source.things.map(completeThing), lights: source.lights ?? [], dogs: source.dogs ?? [] };
}
