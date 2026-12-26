import { assert, describe, it } from "../testing/harness.ts";
import type { Image } from "./image.ts";
import { exceptionOf, lookOf, parseStyle, styleProblems } from "./style.ts";
import type { Style } from "./style.ts";

const RED = [200, 40, 40], LINE = [28, 26, 43], OTHER = [90, 160, 90];
/** A disc of 40 pixels with a line around it. */
function disc({ soft = false, line = LINE, fill = RED, part = 1 }: { soft?: boolean; line?: number[]; fill?: number[]; part?: number } = {}): Image {
  const size = 40, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = Math.hypot(x - 19.5, y - 19.5), a = soft ? Math.min(1, Math.max(0, 18.5 - from)) : from < 18 ? 1 : 0;
    // `part` of the way around has the line
    const lined = from > 15.5 && (Math.atan2(y - 19.5, x - 19.5) + Math.PI) / (2 * Math.PI) < part;
    data.set([...(lined ? line : fill), Math.round(a * 255)], (y * size + x) * 4);
  }
  return { width: size, height: size, data };
}
const problems = (style: Style, picture: Image) => styleProblems(style, lookOf(picture)).join("; ");
const PIXEL: Style = { edges: "hard", outline: { color: "#1c1a2b" }, palette: ["#1c1a2b", "#c82828"] };

describe("the style of a game", () => {
  it("fits a picture that was made in it", () => {
    assert.equal(problems(PIXEL, disc()), "");
    assert.equal(problems({ edges: "smooth", outline: { color: "#1c1a2b" } }, disc({ soft: true })), "");
  });

  it("names smooth edges in pixel art, and hard ones elsewhere", () => {
    assert.match(problems({ edges: "hard" }, disc({ soft: true })), /^its edges are smooth: \d+ half transparent pixels for 100 of the edge$/);
    assert.equal(problems({ edges: "smooth" }, disc()), "its edges are hard, like those of pixel art");
  });

  it("names an outline that is missing, and forgives one that is broken here and there or has another shade", () => {
    const style: Style = { outline: { color: "#1c1a2b" } };
    assert.match(problems(style, disc({ line: RED })), /^only 0% of its edge has the outline #1c1a2b$/);
    assert.equal(problems(style, disc({ part: 0.8 })), "");
    assert.match(problems(style, disc({ part: 0.3 })), /^only \d\d% of its edge/);
    assert.equal(problems(style, disc({ line: [38, 22, 34] })), "");
  });

  it("names colors that are not in the palette, the most frequent first", () => {
    assert.equal(problems(PIXEL, disc({ fill: OTHER })), "it has 1 color that is not in the palette: #5aa05a");
    const wild = disc();
    for (let i = 0; i < 5; i++) wild.data.set([i * 20, 255, 0, 255], (20 * 40 + 10 + i) * 4);
    assert.match(problems(PIXEL, wild), /^it has 5 colors that are not in the palette: #\w{6}, #\w{6}, #\w{6} and more$/);
  });

  it("asks nothing about the edge of a picture that has none", () => {
    const floor: Image = { width: 30, height: 30, data: new Uint8Array(3600).fill(255) };
    for (const edges of ["hard", "smooth"] as const) assert.equal(problems({ edges, outline: { color: "#1c1a2b" } }, floor), "");
  });

  it("knows exceptions by the end of a path", () => {
    const style: Style = { exceptions: { "shadow.png": "Soft on purpose", "built/fog.png": "Fog" } };
    assert.equal(exceptionOf(style, "src/assets/shadow.png"), "Soft on purpose");
    assert.equal(exceptionOf(style, "src/assets/built/fog.png"), "Fog");
    assert.equal(exceptionOf(style, "src/assets/overshadow.png"), undefined);
  });

  it("names every mistake in the file", () => {
    assert.deepEqual(parseStyle('{ "edges": "hard", "palette": ["#1c1a2b"] }'), { edges: "hard", palette: ["#1c1a2b"] });
    assert.throws(() => parseStyle("{"), /style\.json: /);
    const text = JSON.stringify({ edge: "hard", outline: "#123", palette: ["red"], exceptions: { "a.png": "" } });
    for (const said of [/unknown field "edge"/, /outline must be like/, /palette must be a list/, /a palette needs "edges": "hard"/, /exceptions must give a reason/]) assert.throws(() => parseStyle(text), said);
  });
});
