// Copies the engine's physics sources, so that they can be measured without changing them:
//   engine  as they are, with two ways to keep a world outside added: a snapshot, and plain numbers
//   exact   in 64 bits, with four changes, each of which must be found. TypeScript is compared with this one
use std::{env, fs, path::Path};

const FILES: [&str; 7] = ["types", "integrate", "broadphase", "narrowphase", "resolve", "constraints", "sleep"];

fn main() {
    let out = env::var("OUT_DIR").unwrap();
    let here = env::var("CARGO_MANIFEST_DIR").unwrap();
    let from = format!("{here}/../../../core/src/physics");
    println!("cargo::rerun-if-changed={from}");
    let added = ["snapshot", "plain"].map(|name| {
        println!("cargo::rerun-if-changed=src/{name}.rs");
        format!("\npub mod {name} {{\n{}\n}}\n", fs::read_to_string(format!("src/{name}.rs")).unwrap())
    });
    for name in FILES.into_iter().chain(["world"]) {
        let mut source = fs::read_to_string(format!("{from}/{name}.rs")).unwrap();
        // They read private fields, so they have to be children of the world
        if name == "world" {
            source += &added.concat();
        }
        write(&out, "engine", name, &source);

        // 1. 64 bits, as numbers in JavaScript have. `mut total_vn = 0.0` and others follow from their use
        let mut source = source.replace("f32", "f64");
        // 2. The sine and cosine of runtime/sim, because those of the system's library differ between hosts
        source = source.replace(".sin()", ".exact_sin()").replace(".cos()", ".exact_cos()");
        source = format!("#[allow(unused_imports)] use crate::exact::Exact;\n{source}");
        let mut change = |of: &str, old: &str, new: &str, times: usize| {
            if of == name {
                assert_eq!(source.matches(old).count(), times, "{old} in {name}.rs");
                source = source.replace(old, new);
            }
        };
        // 3. An ID is never given to a second body
        change("world", "self.free_ids.pop()", "None::<BodyId>", 1);
        // 4. A joint applies its impulse, not the difference between two sums that grow for as long as it exists
        change("constraints", "let j = *accumulated - old_accumulated;", "let j = lambda;", 1);
        change("constraints", "let applied_jx = accumulated.0 - old_x;", "let applied_jx = jx;", 1);
        change("constraints", "let applied_jy = accumulated.1 - old_y;", "let applied_jy = jy;", 1);
        write(&out, "exact", name, &source);
    }
}

fn write(out: &str, variant: &str, name: &str, source: &str) {
    let dir = Path::new(out).join(variant);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(format!("{name}.rs")), source).unwrap();
}
