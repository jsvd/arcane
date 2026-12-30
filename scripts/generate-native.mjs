// Node 24. Copy the shaders and the font of the native renderer into runtime/browser/native.ts, because a
// project made with `arcane new` has the runtime and not the Rust code. scripts/build-browser.test.mjs says when it is old.
// node scripts/generate-native.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const renderer = join(root, "core/src/renderer");
const target = join(root, "runtime/browser/native.ts");
const read = (path) => readFileSync(join(renderer, path), "utf8").replaceAll("\r\n", "\n");

/** What a pattern finds in a file of Rust code. It is an error if the code no longer looks like that. */
function find(path, what, pattern) {
  const found = pattern.exec(read(path))?.[1];
  if (found === undefined) throw new Error(`${path} has no ${what} where generate-native.mjs looks for it`);
  return found;
}
/** A `const` that holds WGSL. */
const constant = (path, name) => find(path, name, new RegExp(`const ${name}: &str = r#"([\\s\\S]*?)"#;`));

const wgsl = (name) => read(`shaders/${name}.wgsl`);

/** The glyphs of the built-in font, 8 bytes each, as hexadecimal digits. */
function glyphs() {
  // Comments hold brackets and other characters of the font
  const table = find("font.rs", "font", /const FONT_DATA: \[u8; 768\] = \[([\s\S]*?)\n\];/).replace(/\/\/.*/g, "");
  const bytes = table.match(/0x[0-9A-Fa-f]{2}/g) ?? [];
  if (bytes.length !== 768) throw new Error(`font.rs has ${bytes.length} bytes of glyphs where 768 were expected`);
  return bytes.map((byte) => byte.slice(2)).join("").toLowerCase();
}

/** The WGSL of each post-processing effect, and the parameters that it starts with. */
function effects() {
  const start = constant("postprocess.rs", "EFFECT_PREAMBLE");
  const defaults = find("postprocess.rs", "defaults", /fn defaults\(&self\)[^{]*\{([\s\S]*?)\n {4}\}/);
  const names = [...read("postprocess.rs").matchAll(/"(\w+)" => Some\(EffectType::(\w+)\)/g)];
  if (names.length === 0) throw new Error("postprocess.rs has no effects where generate-native.mjs looks for them");
  return Object.fromEntries(names.map(([, name, type]) => {
    const params = Array(16).fill(0);
    const block = new RegExp(`EffectType::${type} => \\{([^}]*)\\}`).exec(defaults)?.[1];
    if (!block) throw new Error(`postprocess.rs has no defaults for ${type}`);
    // The first four numbers are the resolution
    for (const [, slot, value] of block.matchAll(/d\[(\d+)\] = ([\d.]+);/g)) params[slot - 4] = Number(value);
    return [name, { wgsl: `${start}\n${constant("postprocess.rs", `${type.toUpperCase()}_FRAGMENT`)}`, params }];
  }));
}

/** The WGSL around an SDF expression. `{sdf_expr}`, `{fill_code}` and each `{:.6}` stand for what a shape says. */
function sdf() {
  const fills = {
    solid: "Solid", outline: "Outline", solid_outline: "SolidWithOutline", gradient: "Gradient", glow: "Glow",
    cosine_palette: "CosinePalette",
  };
  const template = (what, before) => find("sdf.rs", what, new RegExp(`${before}\\s*format!\\(\\s*r#"([\\s\\S]*?)"#`));
  return {
    primitives: constant("sdf.rs", "SDF_PRIMITIVES_WGSL"),
    // Rust writes a brace twice
    shader: template("shader", "let fill_code = generate_fill_wgsl\\(fill\\);").replaceAll("{{", "{").replaceAll("}}", "}")
      .replace("{COLOR_WGSL}", wgsl("color")),
    fills: Object.fromEntries(Object.entries(fills).map(([name, type]) => [name, template(type, `SdfFill::${type} \\{[^}]*\\} => \\{`)])),
  };
}

/** A value as source text. WGSL keeps its lines. */
function source(value, indent = "") {
  if (typeof value === "string" && value.includes("\n")) return `\`${value.trim().replace(/[\\`]|\$\{/g, "\\$&")}\n\``;
  if (typeof value !== "object" || Array.isArray(value)) return JSON.stringify(value);
  const lines = Object.entries(value).map(([name, entry]) => `${indent}  ${name}: ${source(entry, `${indent}  `)},\n`);
  return `{\n${lines.join("")}${indent}}`;
}

/** The module as it should be. */
export function generate() {
  return `// Written by scripts/generate-native.mjs from core/src/renderer. Do not edit it.

/** The built-in font as hexadecimal digits, 8 bytes for each glyph. */
export const glyphs = ${source(glyphs())};

export const shaders = ${source({
    // As `wgsl!` in mod.rs puts it first
    ...Object.fromEntries(["sprite", "geom"].map((name) => [name, wgsl("color") + wgsl(name)])),
    ...Object.fromEntries(["material", "mist", "mist_air", "msdf", "radiance", "random", "sheet", "space_light"].map((name) => [name, wgsl(name)])),
    compose: constant("radiance.rs", "COMPOSE_WGSL"),
  })};

/** Post-processing effects with the parameters that they start with. */
export const effects = ${source(effects())};

/** The parts of the shader of an SDF shape. */
export const sdf = ${source(sdf())};
`;
}

if (import.meta.main) {
  writeFileSync(target, generate());
  console.log(`Wrote ${target}`);
}
