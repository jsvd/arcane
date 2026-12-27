use std::collections::BTreeSet;
use std::fmt::Write;
use std::sync::OnceLock;

use anyhow::{bail, Result};

use super::docs::similar;
use super::new::TEMPLATE_DIR;

/// Every module of the engine and what is in it. The order is that of the list.
const MODULES: [(&str, &str); 19] = [
    ("rendering", "sprites, camera, tilemap, lighting, materials, masks, audio, animation, text, shaders, effects, parallax"),
    ("game", "createGame, entities, HUD, collision events, color sprites, widget helpers, transforms"),
    ("input", "action mapping, gamepad, touch"),
    ("ui", "buttons, sliders, toggles, text input, layout, focus, shapes, panels, bars"),
    ("state", "random numbers, snapshot codec, diffs, queries"),
    ("sim", "defineGame, createWorld, step: actions, systems, reactions, events"),
    ("physics", "rigid bodies, constraints, queries, boxes that never turn"),
    ("tweening", "tweens, easing, chains (sequence, parallel, stagger)"),
    ("particles", "particle emitters"),
    ("spatial", "height, stacked floors, levels from maps, clearance, line of sight, isometric picking"),
    ("rig", "bones, meshes, clips, poses and sockets"),
    ("pathfinding", "A* on square and hex grids"),
    ("scenes", "scene management, transitions"),
    ("persistence", "save and load, autosave, migrations, storage"),
    ("procgen", "wave function collapse, constraints, validation"),
    ("agent", "registerAgent, agent protocol, MCP tools"),
    ("testing", "test harness, random play, replay, recorded frames"),
    ("net", "games for two over the internet, by link: createOnline, lobbyPanel. On trial"),
    ("host", "how the engine talks to Rust. Games do not need it"),
];

/// Print declarations, outline modules, or list the modules.
pub fn run(names: Vec<String>) -> Result<()> {
    if names.is_empty() {
        print!("{}", list());
        return Ok(());
    }
    let (text, unknown) = look_up(&names);
    print!("{text}");
    if !unknown.is_empty() {
        bail!(unknown.join("\n"));
    }
    Ok(())
}

fn list() -> String {
    let mut text = String::from("Modules of this version, imported from \"@arcane/runtime/<module>\".\n\n");
    for (name, content) in MODULES {
        writeln!(text, "{name:<12} {content}").unwrap();
    }
    text + "\n`arcane api <module>` outlines one. `arcane api <name>...` prints functions and types with their comments.\n\
            Guides: `arcane docs`\n"
}

/// What there is of these names, and a sentence about each one that there is not.
fn look_up(names: &[String]) -> (String, Vec<String>) {
    // As people write them: "@arcane/runtime/ui", "drawRect()"
    let names: Vec<_> = names.iter().map(|name| name.trim_start_matches("@arcane/runtime/").trim_end_matches("()")).collect();
    let module = |name: &str| modules().iter().find(|module| module.name == name);

    // `arcane api rendering drawSprite` looks only there
    let only = names.first().and_then(|name| module(name)).filter(|_| names.len() > 1 && module(names[1]).is_none());
    let (mut parts, mut wrong) = (Vec::new(), Vec::new());
    for name in &names[usize::from(only.is_some())..] {
        if let Some(module) = module(name) {
            parts.push(outline(module));
            continue;
        }
        let homes = homes(name, only);
        if homes.is_empty() {
            wrong.push(unknown(name, only));
            continue;
        }
        for (home, original) in homes {
            // Several of one name are ways to call one function
            let texts: Vec<_> = home.declared(original).map(Declaration::text).collect();
            let mut also = String::new();
            for (module, export) in exports_of(home.name, original) {
                let renamed = if export.name == original { String::new() } else { format!(" as {}", export.name) };
                write!(also, ", also from {}{renamed}", module.name).unwrap();
            }
            parts.push(format!("// @arcane/runtime/{}{also}\n{}\n", home.name, texts.join("\n")));
        }
    }
    let mut text = parts.join("\n");
    let more = mentioned(&text, &names);
    if !more.is_empty() {
        write!(text, "\n// Types in it: arcane api {}\n", more.join(" ")).unwrap();
    }
    (text, wrong)
}

/// The modules that declare a name, and what it is called there.
fn homes<'a>(name: &'a str, only: Option<&Module>) -> Vec<(&'static Module, &'a str)>
where 'static: 'a {
    let mut homes: Vec<(&Module, &str)> = Vec::new();
    for module in modules().iter().filter(|module| only.is_none_or(|only| only.name == module.name)) {
        let found = if module.declared(name).next().is_some() {
            Some((module, name))
        } else {
            let export = module.exports.iter().find(|export| export.name == name);
            export.and_then(|export| Some((modules().iter().find(|module| module.name == export.from)?, export.original.as_str())))
        };
        if let Some(found) = found.filter(|(home, original)| !homes.iter().any(|(other, name)| other.name == home.name && name == original)) {
            homes.push(found);
        }
    }
    homes
}

/// Where else a name can be imported from.
fn exports_of(home: &str, original: &str) -> impl Iterator<Item = (&'static Module, &'static Export)> {
    let all = modules().iter().flat_map(|module| module.exports.iter().map(move |export| (module, export)));
    all.filter(move |(_, export)| export.from == home && export.original == original)
}

fn unknown(name: &str, only: Option<&Module>) -> String {
    let elsewhere: Vec<_> = homes(name, None).into_iter().map(|(home, _)| home.name).collect();
    if let (Some(only), false) = (only, elsewhere.is_empty()) {
        return format!("{name} is not in {}. It is in {}", only.name, elsewhere.join(" and "));
    }
    let known = modules().iter().flat_map(|module| {
        let declared = module.declarations.iter().map(|other| other.name.as_str());
        [module.name].into_iter().chain(declared).chain(module.exports.iter().map(|export| export.name.as_str()))
    });
    let similar = similar(name, known);
    if similar.is_empty() {
        format!("Nothing in the engine is called {name:?}. `arcane api` lists the modules, and `arcane docs {name}` finds guides that have the word")
    } else {
        format!("Nothing in the engine is called {name:?}. Similar: {}", similar.join(", "))
    }
}

/// Types that printed declarations name and that were not asked for, because they are what one looks up next.
fn mentioned(text: &str, asked: &[&str]) -> Vec<String> {
    // An outline is not a declaration, and would name everything
    if asked.iter().all(|name| modules().iter().any(|module| module.name == *name)) {
        return Vec::new();
    }
    let types: BTreeSet<_> = modules().iter().flat_map(|module| &module.declarations).filter(|other| other.is_type()).map(|other| other.name.as_str()).collect();
    let code = without_comments(text);
    let words: BTreeSet<_> = code.split(|c: char| !c.is_alphanumeric() && c != '_' && c != '$').collect();
    words.into_iter().filter(|word| types.contains(word) && !asked.contains(word)).map(String::from).collect()
}

fn outline(module: &Module) -> String {
    let found = &module.declarations;
    let mut text = format!("// @arcane/runtime/{}. `arcane api <name>` prints one with its comment\n\n", module.name);
    let mut seen = BTreeSet::new();
    for declaration in found.iter().filter(|other| other.exported && !other.is_type()) {
        if !seen.insert(&declaration.name) {
            continue;
        }
        let call = if declaration.kind == "function" { "()" } else { "" };
        let summary = declaration.summary();
        let dash = if summary.is_empty() { "" } else { " — " };
        writeln!(text, "{}{call}{dash}{summary}", declaration.name).unwrap();
    }
    let types: BTreeSet<_> = found.iter().filter(|other| other.exported && other.is_type()).map(|other| other.name.as_str()).collect();
    if !types.is_empty() {
        let gap = if seen.is_empty() { "" } else { "\n" };
        writeln!(text, "{gap}Types: {}", types.into_iter().collect::<Vec<_>>().join(", ")).unwrap();
    }
    if !module.exports.is_empty() {
        let names: Vec<_> = module.exports.iter().map(|export| export.name.as_str()).collect();
        writeln!(text, "\nAlso: {}", names.join(", ")).unwrap();
    }
    text
}

struct Module {
    name: &'static str,
    declarations: Vec<Declaration>,
    exports: Vec<Export>,
}

impl Module {
    fn declared<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a Declaration> {
        self.declarations.iter().filter(move |declaration| declaration.name == name)
    }
}

/// `export { original as name } from "@arcane/runtime/from"`
struct Export {
    name: String,
    original: String,
    from: String,
}

fn modules() -> &'static [Module] {
    static ALL: OnceLock<Vec<Module>> = OnceLock::new();
    ALL.get_or_init(|| MODULES.iter().map(|(name, _)| {
        let source = source(name);
        Module { name, declarations: declarations(&source), exports: exports(&source, name) }
    }).collect())
}

/// Names that a module passes on, or gives another name.
fn exports(source: &str, module: &str) -> Vec<Export> {
    let mut found = Vec::new();
    for line in source.lines() {
        let Some(rest) = line.strip_prefix("  export ") else { continue };
        let Some((names, from)) = rest.trim_start_matches("type ").strip_prefix('{').and_then(|rest| rest.split_once('}')) else { continue };
        let from = from.split('"').nth(1).map_or(module, |from| from.trim_start_matches("@arcane/runtime/"));
        for name in names.split(',').map(str::trim).filter(|name| !name.is_empty()) {
            let (original, name) = name.split_once(" as ").unwrap_or((name, name));
            if from != module || original != name {
                found.push(Export { name: name.into(), original: original.into(), from: from.into() });
            }
        }
    }
    found
}

fn source(module: &str) -> String {
    let file = TEMPLATE_DIR.get_file(format!("types/{module}.d.ts")).and_then(|file| file.contents_utf8());
    file.unwrap_or_else(|| panic!("the template has no types/{module}.d.ts")).replace("\r\n", "\n")
}

struct Declaration {
    name: String,
    /// function, const, let, class, interface or type
    kind: String,
    exported: bool,
    comment: String,
    code: String,
}

impl Declaration {
    fn is_type(&self) -> bool {
        ["interface", "type"].contains(&self.kind.as_str())
    }

    fn text(&self) -> String {
        if self.comment.is_empty() { self.code.clone() } else { format!("{}\n{}", self.comment, self.code) }
    }

    /// The first sentence of the comment.
    fn summary(&self) -> String {
        let lines = self.comment.trim_start_matches("/**").trim_end_matches("*/").lines();
        let words: Vec<_> = lines.map(|line| line.trim().trim_start_matches('*').trim())
            .skip_while(|line| line.is_empty()).take_while(|line| !line.is_empty() && !line.starts_with('@')).collect();
        let text = words.join(" ");
        // Not after "e.g." or a number
        let end = text.match_indices(". ").find(|(at, _)| text[at + 2..].starts_with(char::is_uppercase)).map_or(text.len(), |(at, _)| at);
        text[..end].trim_end_matches('.').to_string()
    }
}

/// What a declaration file of scripts/generate-declarations.sh declares. Everything in it is indented by two spaces,
/// and what belongs to a declaration by more.
fn declarations(source: &str) -> Vec<Declaration> {
    const KINDS: [&str; 6] = ["function", "const", "let", "class", "interface", "type"];
    let mut found = Vec::new();
    let mut comment = "";
    let mut at = 0;
    while at < source.len() {
        let rest = &source[at..];
        let line = rest.lines().next().unwrap_or("");
        let mut length = line.len();
        if line.starts_with("  /**") {
            length = rest.find("*/").map_or(rest.len(), |end| end + 2);
            comment = &rest[..length];
        } else {
            let mut words = line.strip_prefix("  ").unwrap_or("").split(' ').peekable();
            let exported = words.next_if_eq(&"export").is_some();
            while words.next_if(|word| ["declare", "abstract"].contains(word)).is_some() {}
            let kind = words.next().unwrap_or("");
            let name = words.next().unwrap_or("").split(|c: char| !c.is_alphanumeric() && c != '_' && c != '$').next().unwrap_or("");
            if KINDS.contains(&kind) && !name.is_empty() {
                length = end_of_declaration(rest, ["class", "interface"].contains(&kind));
                found.push(Declaration {
                    name: name.into(), kind: kind.into(), exported, comment: outdent(comment), code: outdent(&rest[..length]),
                });
            }
            comment = "";
        }
        // To the next line
        at += length + rest[length..].find('\n').map_or(rest.len() - length, |end| end + 1);
    }
    found
}

fn outdent(text: &str) -> String {
    text.lines().map(|line| line.strip_prefix("  ").unwrap_or(line)).collect::<Vec<_>>().join("\n")
}

/// Where the code ends that `text` begins with: after a semicolon outside of all brackets, or after the closing one.
fn end_of_declaration(text: &str, at_bracket: bool) -> usize {
    let mut depth = 0;
    for (at, c) in code_of(text) {
        match c {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => {
                depth -= 1;
                // Not after `<T = {}>`
                if depth == 0 && c == '}' && at_bracket && text[at + 1..].starts_with('\n') {
                    return at + 1;
                }
            }
            ';' if depth == 0 => return at + 1,
            _ => {}
        }
    }
    text.len()
}

fn without_comments(text: &str) -> String {
    code_of(text).map(|(_, c)| c).collect()
}

/// The characters outside of comments and strings, with their places.
fn code_of(text: &str) -> impl Iterator<Item = (usize, char)> + '_ {
    let mut skip_to = 0;
    text.char_indices().filter(move |&(at, c)| {
        if at < skip_to {
            return false;
        }
        let rest = &text[at..];
        let length = if rest.starts_with("/*") {
            rest.find("*/").map(|end| end + 2)
        } else if rest.starts_with("//") {
            rest.find('\n')
        } else if "\"'`".contains(c) {
            let mut escaped = false;
            rest[1..].find(|other| {
                let end = other == c && !escaped;
                escaped = other == '\\' && !escaped;
                end
            }).map(|end| end + 2)
        } else {
            return true;
        };
        skip_to = at + length.unwrap_or(rest.len());
        false
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn api(names: &[&str]) -> Result<String> {
        match look_up(&names.iter().map(|name| name.to_string()).collect::<Vec<_>>()) {
            (text, unknown) if unknown.is_empty() => Ok(text),
            (_, unknown) => Err(anyhow::anyhow!(unknown.join("\n"))),
        }
    }

    #[test]
    fn every_module_is_in_the_list() {
        let files = TEMPLATE_DIR.get_dir("types").unwrap().files();
        let mut files: Vec<_> = files.map(|file| file.path().file_name().unwrap().to_str().unwrap().trim_end_matches(".d.ts")).collect();
        let mut listed = MODULES.map(|(name, _)| name);
        files.sort();
        listed.sort();
        assert_eq!(files, listed);
    }

    /// Finds the names in another way than `declarations` does: each line that exports one.
    #[test]
    fn every_exported_name_is_printed_whole() {
        let mut count = 0;
        for (module, _) in MODULES {
            let source = source(module);
            let lines: Vec<_> = source.lines().collect();
            for (at, line) in lines.iter().enumerate() {
                let Some(code) = line.strip_prefix("  export ") else { continue };
                if code.starts_with('{') || code.starts_with("type {") {
                    for name in code.split(['{', '}']).nth(1).unwrap().split(',').map(str::trim).filter(|name| !name.is_empty()) {
                        let name = name.split(' ').next_back().unwrap();
                        api(&[module, name]).unwrap_or_else(|error| panic!("{module} {name}: {error}"));
                        assert!(api(&[module]).unwrap().contains(name), "{name} is not in the outline of {module}");
                    }
                    continue;
                }
                let name = code.trim_start_matches("declare ").split(' ').nth(1).unwrap();
                let name = name.split(['(', '<', ':', ';']).next().unwrap();
                let text = api(&[module, name]).unwrap_or_else(|error| panic!("{module} {name}: {error}"));
                assert!(text.contains(&format!("\nexport {code}")), "{module} {name}: {text}");
                // It ends before the next one begins, and nothing between them is lost but comments and empty lines
                let next = lines[at + 1..].iter().position(|next| next.starts_with("  export ") || next.starts_with("  type ") || next.starts_with("  interface "));
                let last = lines[at..at + 1 + next.unwrap_or(lines.len() - at - 2)].iter()
                    .rfind(|line| line.starts_with("  ") && line.trim_end().ends_with([';', '}']) && !line.trim_start().starts_with('*'));
                assert!(text.contains(outdent(last.unwrap()).as_str()), "{module} {name} ends too early: {text}");
                assert!(api(&[module]).unwrap().contains(name), "{name} is not in the outline of {module}");
                count += 1;
            }
        }
        assert!(count > 1000, "{count}");
    }

    #[test]
    fn a_function_comes_with_its_comment_and_names_its_types() {
        let text = api(&["drawSprite"]).unwrap();
        assert!(text.starts_with("// @arcane/runtime/rendering\n/**\n * "), "{text}");
        assert!(text.contains("\nexport declare function drawSprite("), "{text}");
        assert!(text.contains("// Types in it: arcane api ") && text.contains("SpriteOptions"), "{text}");
        assert_eq!(text, api(&["drawSprite()"]).unwrap());
    }

    #[test]
    fn a_comment_between_the_parts_of_a_type_does_not_end_it() {
        let source = "declare module \"x\" {\n  /** All. */\n  export type A =\n  /** One; not the end }. */\n  {\n      a: \"}\";\n  }\n   | {\n      b: 1;\n  };\n  type Next = 1;\n}\n";
        let found = declarations(source);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].comment, "/** All. */");
        assert!(found[0].code.ends_with("b: 1;\n};"), "{}", found[0].code);
        assert!(!found[1].exported);
    }

    #[test]
    fn a_name_in_two_modules_is_printed_from_both() {
        let text = api(&["Vec2"]).unwrap();
        assert!(text.contains("// @arcane/runtime/rendering") && text.contains("// @arcane/runtime/state"), "{text}");
        assert!(!api(&["state", "Vec2"]).unwrap().contains("// @arcane/runtime/rendering"));
    }

    #[test]
    fn a_name_that_a_module_passes_on_is_printed_from_its_home() {
        let text = api(&["rendering", "rgb"]).unwrap();
        assert!(text.starts_with("// @arcane/runtime/ui, also from rendering\n"), "{text}");
        assert_eq!(text, api(&["rgb"]).unwrap());
        let text = api(&["SdfVec2"]).unwrap();
        assert!(text.starts_with("// @arcane/runtime/rendering, also from rendering as SdfVec2\n"), "{text}");
    }

    #[test]
    fn a_wrong_name_leads_to_the_right_one() {
        let error = |names: &[&str]| api(names).unwrap_err().to_string();
        assert!(error(&["drawSprit"]).contains("Similar: drawSprite"), "{}", error(&["drawSprit"]));
        assert!(error(&["ui", "drawSprite"]).contains("It is in rendering"), "{}", error(&["ui", "drawSprite"]));
        assert!(error(&["xyzzy"]).contains("arcane docs xyzzy"), "{}", error(&["xyzzy"]));
    }
}
