/**
 * The music of the night, as data: a slow waltz for a music box that somebody has left open, and the clock over the door.
 * `music.ts` plays it. Written for this game. A guard hums its first bars (`hum` in tools/recipes.ts).
 */

/** Ticks for half a beat. Three beats are a bar. The clock over the door goes with the beat. */
export const EIGHTH = 26;
export const BAR = 6;

/** Which of the two sounds plays it, how much faster than it was made, and how loud, from 0 to 1. */
export type Note = Readonly<{ sound: "high" | "low"; pitch: number; loud: number }>;

const STEPS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Half tones above C5, for names such as `G#4`. */
const height = (name: string): number => STEPS[name[0]] + (name[1] === "#" ? 1 : 0) + (Number(name.at(-1)) - 5) * 12;
const high = (name: string, loud: number): Note => ({ sound: "high", pitch: 2 ** (height(name) / 12), loud });
/** The low sound was made at C3. */
const low = (name: string, loud: number): Note => ({ sound: "low", pitch: 2 ** ((height(name) + 24) / 12), loud });

/** A low note at the start of a bar, and two that answer it, on the second and the third beat. */
const CHORDS: Readonly<Record<string, readonly [string, string, string]>> = {
  Am: ["A2", "E4", "C4"], E: ["G#2", "E4", "B3"], F: ["F2", "C4", "A3"], C: ["G2", "E4", "C4"], Dm: ["D3", "A3", "F4"], E7: ["E2", "D4", "B3"],
};
/** Bars of six half beats, a point for each in which nothing new sounds. */
type Part = Readonly<{ chords: string; melody: readonly string[] }>;
const PARTS: Readonly<Record<"evening" | "moon" | "paws" | "rest", Part>> = {
  evening: {
    chords: "Am E Am C F Dm E7 Am",
    melody: ["E5 . . . C5 .", "D5 . . . B4 .", "C5 . B4 . A4 .", "E4 . . . . .", "A4 . C5 . E5 .", "F5 . . . D5 .", "E5 . D5 . B4 .", "A4 . . . . ."],
  },
  moon: {
    chords: "F C Dm Am Dm E E7 Am",
    melody: ["A5 . . . G5 .", "E5 . . . C5 .", "F5 . E5 . D5 .", "E5 . . . . .", "D5 . F5 . A5 .", "G#5 . . . E5 .", "C5 . B4 . G#4 .", "A4 . . . . ."],
  },
  // Somebody on tiptoe.
  paws: {
    chords: "Am Am E E Am Am E7 Am",
    melody: ["E5 D#5 E5 . . .", ". . C5 . A4 .", "D5 C#5 D5 . . .", ". . B4 . G#4 .", "C5 B4 C5 . E5 .", "A5 . . . . .", ". . G#4 . B4 .", "A4 . . . . ."],
  },
  rest: { chords: "Am F Dm E7", melody: [". . . . . .", ". . . . . .", ". . . . . .", ". . . . . ."] },
};
const FORM: readonly (keyof typeof PARTS)[] = ["evening", "evening", "moon", "evening", "rest", "paws", "moon", "evening", "rest", "rest"];

/** All notes, by half beats. The first beat of a bar is a little louder than the others. */
const NOTES: readonly (readonly Note[])[] = FORM.flatMap((name) => {
  const { chords, melody } = PARTS[name];
  return chords.split(" ").flatMap((chord, bar) => melody[bar].split(" ").map((tone, i): Note[] => {
    const [root, second, third] = CHORDS[chord];
    return [
      ...(tone === "." ? [] : [high(tone, i === 0 ? 1 : 0.82)]),
      ...(i === 0 ? [low(root, 0.8)] : i === 2 ? [high(second, 0.3)] : i === 4 ? [high(third, 0.26)] : []),
    ];
  }));
});

/** Half beats until it begins again: about two and a half minutes. */
export const LENGTH = NOTES.length;
export const notesAt = (eighth: number): readonly Note[] => NOTES[((eighth % LENGTH) + LENGTH) % LENGTH];
