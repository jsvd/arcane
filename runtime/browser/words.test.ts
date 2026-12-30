import { assert, describe, it } from "../testing/harness.ts";
import { chooseLanguage, ENGLISH, parseWords } from "./words.ts";

const words = { ...ENGLISH, stopped: "O jogo parou." };

describe("the words of the page around a game", () => {
  it("are those of the first language that there are any for", () => {
    const all = parseWords({ pt: words, "pt-BR": words, "zh-Hant": words });
    const choose = (...wanted: string[]) => chooseLanguage(all, wanted);
    assert.equal(choose("pt-PT", "en"), "pt");
    assert.equal(choose("PT-br"), "pt-BR");
    assert.equal(choose("zh-Hant-TW"), "zh-Hant");
    assert.equal(choose("de-AT", "pt"), "pt");
    // Who reads English first gets it, also with another language after it
    assert.equal(choose("en-GB", "pt"), "en");
    // "zh" alone is not "zh-Hant", which is another way to write
    assert.equal(choose("zh", "de"), "en");
    assert.equal(choose(), "en");
  });

  it("have English in any case, and a game can write its own", () => {
    assert.equal(parseWords({ pt: words }).en.stopped, "The game stopped.");
    assert.equal(parseWords({ en: { ...ENGLISH, stopped: "Oh no." } }).en.stopped, "Oh no.");
  });

  it("are refused with what is missing or unknown", () => {
    const { stopped: _, noAnswer: __, ...some } = words;
    assert.throws(() => parseWords({ pt: some }), /"pt" has no text for noAnswer, stopped\. In English: This browser has not said yet .* The game stopped\.$/);
    assert.throws(() => parseWords({ pt: { ...words, stoped: "x" } }), /"pt" has stoped, which the page never says\. It says noScript, /);
    assert.throws(() => parseWords({ "p!": words }), /"p!" is not a language/);
    assert.throws(() => parseWords([words]), /has to hold an object/);
    assert.throws(() => parseWords({ stopped: "O jogo parou." }), /"stopped" has to be an object with the words/);
  });
});
