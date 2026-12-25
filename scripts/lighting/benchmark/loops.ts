/**
 * Other ways to write the loop over boxes in space_light.wgsl, to compare them in one run on one device, for
 * docs/audits/lighting-elevation.md. All draw the same pictures, which check-skips.mjs --loops compares byte for byte.
 *
 *   node runtime/browser/build.mjs scripts/lighting/benchmark/loops-page.ts --out dist/loops --title "Light loops"
 */
import type { Light } from "./scene.ts";

/** Changes the text of the shader. Throws if the shader does not have what it changes. */
export type Loop = { name: string; what: string; change(code: string): string };

type Change = readonly [from: string, to: string];
const replaced = (code: string, changes: readonly Change[]): string => changes.reduce((code, [from, to]) => {
  if (code.split(from).length !== 2) throw new Error(`The shader has to have this once: ${from}`);
  return code.replace(from, () => to);
}, code);

const COUNT_ALL = `for (var box = 0u; box < space.counts.y; box = box + 1u) {
            if stops(box, at, along, upright) {
                return true;
            }
        }
        return false;`;

/** Before #170: each pixel tests every box for every lamp, and the corners of a sprite work out nothing. */
const BEFORE: readonly Change[] = [
  ["    @location(8) @interpolate(flat) casters_0: vec4<u32>,\n    @location(9) @interpolate(flat) casters_1: vec4<u32>,\n    @location(10) @interpolate(flat) casters_2: vec4<u32>,\n    @location(11) @interpolate(flat) casters_3: vec4<u32>,\n", ""],
  ["    let casters = casters_of(place.low.xyz, place.high.xyz, place.low.w == 1.0);\n", ""],
  ["vec4<f32>(place.high.xyz, f32(casters.lamps)), spans,\n        casters.boxes[0], casters.boxes[1], casters.boxes[2], casters.boxes[3],", "place.high, spans,"],
  ["    var casters = Casters(u32(in.high.w), array<vec4<u32>, WORDS / 4u>(in.casters_0, in.casters_1, in.casters_2, in.casters_3));\n", ""],
  ["        if ((casters.lamps >> i) & 1u) == 0u {\n            continue;\n        }\n", ""],
  [", upright, &casters, i)", ", upright)"],
  [", upright: bool, casters: ptr<function, Casters>, lamp: u32) -> bool {", ", upright: bool) -> bool {"],
  [`    let first = first_word(lamp);
    for (var word = 0u; word < words_of_lamp(); word = word + 1u) {
        let at_word = first + word;
        for (var bits = (*casters).boxes[at_word / 4u][at_word % 4u]; bits != 0u; bits = bits & (bits - 1u)) {
            if stops(word * 32u + firstTrailingBit(bits), at, along, upright) {
                return true;
            }
        }
    }
    return false;
`, `    ${COUNT_ALL.replaceAll("\n    ", "\n")}\n`],
];

/** Counts through a word in which all bits are set, and looks for the next bit in others. */
const FULL_WORDS: readonly Change[] = [
  ["        for (var bits = (*casters)", `        let word_bits = (*casters).boxes[at_word / 4u][at_word % 4u];
        let last = min(space.counts.y - word * 32u, 32u);
        if countOneBits(word_bits) == last {
            for (var bit = 0u; bit < last; bit = bit + 1u) {
                if stops(word * 32u + bit, at, along, upright) {
                    return true;
                }
            }
            continue;
        }
        for (var bits = (*casters)`],
];

/** Reads the words where the corners left them, and by comparing. So nothing is copied, and no index is worked out. */
const NO_COPY: readonly Change[] = [
  ["fn blocked(", `fn word_at(in: ptr<function, SpaceVertex>, at: u32) -> u32 {
    let low = select((*in).casters_0, (*in).casters_1, (at & 4u) != 0u);
    let high = select((*in).casters_2, (*in).casters_3, (at & 4u) != 0u);
    let found = select(vec4<u32>(0u), select(low, high, (at & 8u) != 0u), vec4<u32>(at & 3u) == vec4<u32>(0u, 1u, 2u, 3u));
    return found.x | found.y | found.z | found.w;
}

fn blocked(`],
  ["casters: ptr<function, Casters>, lamp", "casters: ptr<function, SpaceVertex>, lamp"],
  ["for (var bits = (*casters).boxes[at_word / 4u][at_word % 4u];", "for (var bits = word_at(casters, at_word);"],
  ["fn shade_space(in: SpaceVertex) -> vec4<f32> {", "fn shade_space(given: SpaceVertex) -> vec4<f32> {\n    var in = given;"],
  ["    var casters = Casters(u32(in.high.w), array<vec4<u32>, WORDS / 4u>(in.casters_0, in.casters_1, in.casters_2, in.casters_3));\n", "    let lamps = u32(in.high.w);\n"],
  ["(casters.lamps >> i)", "(lamps >> i)"],
  [", upright, &casters, i)", ", upright, &in, i)"],
];

/** The corners also say for each lamp whether every box can stand before it. Then a pixel counts and reads no bits. */
const wholeLamps = (lamps: string): readonly Change[] => [
  ["        let first = first_word(i);\n        for (var b", "        let first = first_word(i);\n        var every = true;\n        for (var b"],
  ["                found.boxes[3] |= in_vector(3u, word, bit);\n            }\n        }\n", `                found.boxes[3] |= in_vector(3u, word, bit);
            } else {
                every = false;
            }
        }
        found.lamps |= select(0u, 256u << i, every);
`],
  ["    let first = first_word(lamp);\n    for (var word", `    if ((${lamps} >> (lamp + 8u)) & 1u) == 1u {\n        ${COUNT_ALL}\n    }\n    let first = first_word(lamp);\n    for (var word`],
];
const WHOLE = wholeLamps("(*casters).lamps");
const WHOLE_NO_COPY = [...wholeLamps("u32((*casters).high.w)"), ...NO_COPY];

const loop = (name: string, what: string, changes: readonly Change[]): Loop => ({ name, what, change: (code) => replaced(code, changes) });
const ALL: readonly Loop[] = [
  loop("now", "the engine as it is", []),
  loop("before", "every box for every lamp, as before #170", BEFORE),
  loop("full", "counts where all bits of a word are set", FULL_WORDS),
  loop("read", "reads the bits without a copy", NO_COPY),
  loop("whole", "counts where a lamp has every box", WHOLE),
  loop("both", "whole and read", WHOLE_NO_COPY),
];

/** "full" and "read" alone gave nothing on an iPhone. So the page leaves them out, and the others get more rounds. */
export const LOOPS: readonly Loop[] = ALL.filter(({ name }) => name !== "full" && name !== "read");
/** For check-skips.mjs. */
export const ALL_LOOPS = ALL;

/**
 * Ground that is one sprite, where nothing can be left out, and levels, where most can. More lamps or boxes on such ground
 * keep the chip so busy that it gets hot and slow.
 */
export const LOOP_LIGHTS: readonly Light[] = [
  { kind: "rays", lamps: 4, boxes: 16 }, { kind: "rays", lamps: 1, boxes: 16 }, { kind: "floors", lamps: 4, boxes: 16 },
  { kind: "level", lamps: 4, boxes: 16 }, { kind: "level", lamps: 4, boxes: 64 },
];
