/**
 * What the page around a game says by itself: before the game runs, and when it cannot go on. In English, or in the
 * languages of `arcane web --words <file.json>`.
 */
export const ENGLISH = {
  noScript: "This game needs JavaScript.",
  notSecure: "This game needs WebGPU, which browsers only offer on https pages.",
  noWebGPU: "This game needs WebGPU, which this browser does not have. Chrome and Edge have it, and Safari from macOS 26 and iOS 26.",
  noAnswer: "This browser has not said yet whether it has a graphics device, which this game needs. It may have none.",
  noDevice: "This game needs WebGPU, and this browser found no graphics device for it.",
  deviceLost: "The graphics device was lost. Reload the page to go on.",
  stopped: "The game stopped.",
  controls: "Controls",
};
export type Words = Readonly<Record<keyof typeof ENGLISH, string>>;
/** By language, such as "pt" or "pt-BR". */
export type AllWords = Readonly<Record<string, Words>>;

/** Check the words of a game, and give them back with English, which is there in any case. */
export function parseWords(json: unknown): AllWords {
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  const keys = Object.keys(ENGLISH);
  if (!isObject(json)) throw new Error(`It has to hold an object with the words by language, such as { "pt": { "stopped": "…" } }`);
  for (const [language, words] of Object.entries(json)) {
    try {
      Intl.getCanonicalLocales(language);
    } catch {
      throw new Error(`"${language}" is not a language. Write one like "pt" or "pt-BR"`);
    }
    if (!isObject(words)) throw new Error(`"${language}" has to be an object with the words`);
    const missing = keys.filter((key) => typeof words[key] !== "string" || !words[key]);
    if (missing.length) throw new Error(`"${language}" has no text for ${missing.join(", ")}. In English: ${missing.map((key) => ENGLISH[key as keyof Words]).join(" ")}`);
    const unknown = Object.keys(words).filter((key) => !keys.includes(key));
    if (unknown.length) throw new Error(`"${language}" has ${unknown.join(", ")}, which the page never says. It says ${keys.join(", ")}`);
  }
  return { en: ENGLISH, ...json as AllWords };
}

/** The first language that there are words for, of those that somebody reads. "pt-BR" takes "pt" if that is all there is. */
export function chooseLanguage(words: AllWords, wanted: readonly string[]): string {
  const known = new Map(Object.keys(words).map((language) => [language.toLowerCase(), language]));
  for (const language of wanted) {
    const parts = language.toLowerCase().split("-");
    for (; parts.length; parts.pop()) {
      const found = known.get(parts.join("-"));
      if (found) return found;
    }
  }
  return "en";
}
