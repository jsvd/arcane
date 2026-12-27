//! Joins the modules of a browser build into one script, for hosts that take only a few files.
//!
//! Each module becomes a generator function. Its first step gives an object with a getter for each export, and its
//! second one runs it. So everything is as with real modules: an import always has the current value, functions of a
//! module can be used before it runs, which modules that import each other need, and each module runs once, after those
//! that it imports. One thing differs: a function that was imported and uses `this` gets an object there, not undefined.
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write;
use std::ops::Range;

use deno_ast::swc::ast::*;
use deno_ast::swc::ecma_visit::{Visit, VisitWith};
use deno_ast::swc::common::Spanned;
use deno_ast::{MediaType, ModuleSpecifier, ParseParams, ParsedSource, SourceRangedForSpanned, StartSourcePos};

/// `modules`: JavaScript by path, such as `game/visual.js`. The entry can use `import.meta`, which then is that of the
/// whole script. The result is a module itself.
pub fn one_script(entry: &str, modules: &BTreeMap<String, String>) -> Result<String, String> {
    let mut prefix = "$m".to_string();
    while modules.values().any(|code| code.contains(&prefix)) {
        prefix.push('_');
    }
    let numbers: HashMap<&str, usize> = modules.keys().enumerate().map(|(i, path)| (path.as_str(), i)).collect();
    let main = *numbers.get(entry).ok_or_else(|| format!("There is no module {entry}"))?;
    let read = modules.iter().map(|(path, code)| read(path, code, &numbers)).collect::<Result<Vec<_>, _>>()?;
    let paths: Vec<_> = modules.keys().collect();

    let mut exports = Vec::new();
    for i in 0..read.len() {
        exports.push(all_exports(&read, i, &mut BTreeSet::new()));
    }
    let object = |module: usize| format!("{prefix}{module}");
    let member = |module: usize, name: &str| {
        if is_name(name) { format!("{prefix}{module}.{name}") } else { format!("{prefix}{module}[{name:?}]") }
    };

    let mut script = String::new();
    writeln!(script, "let {};", (0..read.len()).map(object).collect::<Vec<_>>().join(", ")).unwrap();
    writeln!(script, "const {prefix} = [").unwrap();
    for (i, (path, module)) in modules.keys().zip(&read).enumerate() {
        let mut names = HashMap::new();
        for (id, (from, name)) in &module.imports {
            if let Some(name) = name {
                if !exports[*from].contains_key(name) {
                    return Err(format!("{path} imports {name} from {}, which has no such export", paths[*from]));
                }
            }
            names.insert(id.clone(), name.as_ref().map_or_else(|| object(*from), |name| member(*from, name)));
        }
        let mut uses = Uses { path, main: i == main, numbers: &numbers, names: &names, prefix: &prefix, edits: module.edits.clone(), source: &module.source, waits: false, inside: 0, error: None };
        uses.visit_module_items();
        if let Some(error) = uses.error {
            return Err(error);
        }
        writeln!(script, "// {path}\n{}function* () {{ yield {{", if uses.waits { "async " } else { "" }).unwrap();
        for (name, from) in &exports[i] {
            let key = if is_name(name) { name.clone() } else { format!("{name:?}") };
            let value = match from {
                Export::Own(local) => names.get(local).cloned().unwrap_or_else(|| local.0.to_string()),
                Export::Default => format!("{prefix}default"),
                Export::Of(module, name) => member(*module, name),
                Export::All(module) => object(*module),
            };
            writeln!(script, "  get {key}() {{ return {value}; }},").unwrap();
        }
        writeln!(script, "}};\n{}\n}},", replace(module.source.text(), uses.edits, &prefix)).unwrap();
    }
    writeln!(script, "].map((make) => make());").unwrap();
    for i in 0..read.len() {
        writeln!(script, "{} = (await {prefix}[{i}].next()).value;", object(i)).unwrap();
    }
    write!(script, "\
const {prefix}ran = [];
/** Run modules that did not run yet, in this order. The last one is the one that was asked for. */
const {prefix}run = async (order) => {{ for (const i of order) await ({prefix}ran[i] ??= {prefix}[i].next()); }};
const {prefix}import = async (order, get) => {{ await {prefix}run(order); return get(); }};
await {prefix}run({:?});
", order(&read, main)).unwrap();
    // Where a module is imported while the game runs, the order is known already
    for i in 0..read.len() {
        script = script.replace(&format!("{prefix}order{i}\u{0}"), &format!("{:?}", order(&read, i)));
    }
    Ok(script)
}

enum Export {
    /// A variable of the module, which can also be one that it imported.
    Own(Id),
    Default,
    Of(usize, String),
    All(usize),
}

struct Read {
    source: ParsedSource,
    /// By variable: the module, and the name there. Without a name, it is the whole module.
    imports: HashMap<Id, (usize, Option<String>)>,
    exports: Vec<(String, Export)>,
    /// `export * from`
    stars: Vec<usize>,
    /// The modules that run before this one.
    before: Vec<usize>,
    edits: Vec<(Range<usize>, String)>,
}

fn read(path: &str, code: &str, numbers: &HashMap<&str, usize>) -> Result<Read, String> {
    let source = deno_ast::parse_module(ParseParams {
        specifier: ModuleSpecifier::parse(&format!("file:///{path}")).map_err(|error| error.to_string())?,
        text: code.into(), media_type: MediaType::JavaScript, capture_tokens: false, scope_analysis: true, maybe_syntax: None,
    }).map_err(|error| error.to_string())?;
    let mut read = Read { imports: HashMap::new(), exports: Vec::new(), stars: Vec::new(), before: Vec::new(), edits: Vec::new(), source: source.clone() };
    let start = source.text_info_lazy().range().start;
    let place = |node: &dyn Placed| node.place(start);
    let find = |from: &Str| numbers.get(resolve(path, &text(from)).as_str()).copied()
        .ok_or_else(|| format!("{path} imports {}, which is no module of the build", text(from)));

    let program = source.program();
    let Program::Module(module) = &*program else { return Err(format!("{path} is not a module")) };
    if let Some(shebang) = &module.shebang {
        read.edits.push((0..shebang.len() + 2, String::new()));
    }
    for item in &module.body {
        let ModuleItem::ModuleDecl(decl) = item else { continue };
        let whole = place(item);
        match decl {
            ModuleDecl::Import(import) => {
                let from = find(&import.src)?;
                read.before.push(from);
                for one in &import.specifiers {
                    let (local, name) = match one {
                        ImportSpecifier::Named(one) => (&one.local, Some(one.imported.as_ref().map_or(one.local.sym.to_string(), export_name))),
                        ImportSpecifier::Default(one) => (&one.local, Some("default".into())),
                        ImportSpecifier::Namespace(one) => (&one.local, None),
                    };
                    read.imports.insert(local.to_id(), (from, name));
                }
                read.edits.push((whole, String::new()));
            }
            ModuleDecl::ExportDecl(export) => {
                let names: Vec<Id> = match &export.decl {
                    Decl::Class(class) => vec![class.ident.to_id()],
                    Decl::Fn(function) => vec![function.ident.to_id()],
                    Decl::Var(variables) => {
                        let mut names = Names(Vec::new());
                        for one in &variables.decls {
                            one.name.visit_with(&mut names);
                        }
                        names.0
                    }
                    _ => return Err(format!("{path} exports something that is no JavaScript")),
                };
                read.exports.extend(names.into_iter().map(|id| (id.0.to_string(), Export::Own(id))));
                read.edits.push((whole.start..place(&export.decl).start, String::new()));
            }
            ModuleDecl::ExportNamed(export) => {
                let from = export.src.as_ref().map(|from| find(from)).transpose()?;
                read.before.extend(from);
                for one in &export.specifiers {
                    read.exports.push(match (one, from) {
                        (ExportSpecifier::Namespace(one), Some(from)) => (export_name(&one.name), Export::All(from)),
                        (ExportSpecifier::Named(one), _) => {
                            let name = export_name(one.exported.as_ref().unwrap_or(&one.orig));
                            match (from, &one.orig) {
                                (Some(from), orig) => (name, Export::Of(from, export_name(orig))),
                                (None, ModuleExportName::Ident(local)) => (name, Export::Own(local.to_id())),
                                (None, ModuleExportName::Str(_)) => return Err(format!("{path} exports a text as a variable")),
                            }
                        }
                        _ => return Err(format!("{path} has an export that no browser knows")),
                    });
                }
                read.edits.push((whole, String::new()));
            }
            ModuleDecl::ExportAll(export) => {
                let from = find(&export.src)?;
                read.before.push(from);
                read.stars.push(from);
                read.edits.push((whole, String::new()));
            }
            ModuleDecl::ExportDefaultDecl(export) => {
                let (name, start) = match &export.decl {
                    DefaultDecl::Class(class) => (class.ident.as_ref(), place(&class.class).start),
                    DefaultDecl::Fn(function) => (function.ident.as_ref(), place(&function.function).start),
                    DefaultDecl::TsInterfaceDecl(_) => return Err(format!("{path} exports something that is no JavaScript")),
                };
                read.exports.push(("default".into(), name.map_or(Export::Default, |name| Export::Own(name.to_id()))));
                read.edits.push((whole.start..start, if name.is_some() { String::new() } else { DEFAULT.into() }));
            }
            ModuleDecl::ExportDefaultExpr(export) => {
                read.exports.push(("default".into(), Export::Default));
                read.edits.push((whole.start..place(&*export.expr).start, DEFAULT.into()));
            }
            _ => return Err(format!("{path} has an import that no browser knows")),
        }
    }
    Ok(read)
}

/// Stands for the beginning of `const <a name that is free> =`.
const DEFAULT: &str = "\u{0}default";

/// The exports of a module with those that it passes on. Its own come first, and those of `export *` have no default.
fn all_exports(read: &[Read], module: usize, seen: &mut BTreeSet<usize>) -> BTreeMap<String, Export> {
    let mut all = BTreeMap::new();
    if !seen.insert(module) {
        return all;
    }
    for (name, export) in &read[module].exports {
        all.insert(name.clone(), match export {
            Export::Own(id) => Export::Own(id.clone()),
            Export::Default => Export::Default,
            Export::Of(from, name) => Export::Of(*from, name.clone()),
            Export::All(from) => Export::All(*from),
        });
    }
    for &star in &read[module].stars {
        for name in all_exports(read, star, seen).into_keys().filter(|name| name != "default") {
            all.entry(name.clone()).or_insert(Export::Of(star, name));
        }
    }
    all
}

/// The modules that run when this one is imported, in their order.
fn order(read: &[Read], module: usize) -> Vec<usize> {
    fn visit(read: &[Read], module: usize, seen: &mut BTreeSet<usize>, order: &mut Vec<usize>) {
        if seen.insert(module) {
            for &before in &read[module].before {
                visit(read, before, seen, order);
            }
            order.push(module);
        }
    }
    let mut order = Vec::new();
    visit(read, module, &mut BTreeSet::new(), &mut order);
    order
}

/// Finds every place where a module uses what it imported.
struct Uses<'a> {
    path: &'a str,
    main: bool,
    numbers: &'a HashMap<&'a str, usize>,
    names: &'a HashMap<Id, String>,
    prefix: &'a str,
    source: &'a ParsedSource,
    edits: Vec<(Range<usize>, String)>,
    /// It has an `await` outside of functions.
    waits: bool,
    /// How many functions are around.
    inside: usize,
    error: Option<String>,
}

impl Uses<'_> {
    fn visit_module_items(&mut self) {
        let program = self.source.program();
        let Program::Module(module) = &*program else { return };
        for item in &module.body {
            match item {
                ModuleItem::Stmt(statement) => statement.visit_with(self),
                ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => export.decl.visit_with(self),
                ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultDecl(export)) => export.decl.visit_with(self),
                ModuleItem::ModuleDecl(ModuleDecl::ExportDefaultExpr(export)) => export.expr.visit_with(self),
                ModuleItem::ModuleDecl(_) => {} // Gone as a whole
            }
        }
    }

    fn place(&self, node: &dyn Placed) -> Range<usize> {
        node.place(self.source.text_info_lazy().range().start)
    }

    fn within(&mut self, visit: impl FnOnce(&mut Self)) {
        self.inside += 1;
        visit(self);
        self.inside -= 1;
    }
}

impl Visit for Uses<'_> {
    fn visit_ident(&mut self, ident: &Ident) {
        if let Some(name) = self.names.get(&ident.to_id()) {
            self.edits.push((self.place(ident), name.clone()));
        }
    }

    fn visit_prop(&mut self, prop: &Prop) {
        match prop {
            Prop::Shorthand(ident) => {
                if let Some(name) = self.names.get(&ident.to_id()) {
                    self.edits.push((self.place(ident), format!("{}: {name}", ident.sym)));
                }
            }
            _ => prop.visit_children_with(self),
        }
    }

    fn visit_call_expr(&mut self, call: &CallExpr) {
        if let Callee::Import(import) = &call.callee {
            // Any other name is only known while the game runs, or is none of a file, such as `node:test`
            if let Some(Expr::Lit(Lit::Str(to))) = call.args.first().map(|arg| &*arg.expr) {
                let to_text = text(to);
                if let Some(module) = self.numbers.get(resolve(self.path, &to_text).as_str()) {
                    let prefix = self.prefix;
                    self.edits.push((self.place(import), format!("{prefix}import")));
                    self.edits.push((self.place(to), format!("{prefix}order{module}\u{0}, () => {prefix}{module}")));
                } else if to_text.starts_with('.') {
                    self.error = Some(format!("{} imports {to_text}, which is no module of the build", self.path));
                }
            }
            call.args.visit_children_with(self);
            return;
        }
        call.visit_children_with(self);
    }

    fn visit_meta_prop_expr(&mut self, meta: &MetaPropExpr) {
        if meta.kind == MetaPropKind::ImportMeta && !self.main {
            self.error = Some(format!("{} uses import.meta, which is another one in one script", self.path));
        }
    }

    fn visit_await_expr(&mut self, wait: &AwaitExpr) {
        self.waits |= self.inside == 0;
        wait.visit_children_with(self);
    }

    fn visit_for_of_stmt(&mut self, each: &ForOfStmt) {
        self.waits |= self.inside == 0 && each.is_await;
        each.visit_children_with(self);
    }

    fn visit_function(&mut self, function: &Function) {
        self.within(|all| function.visit_children_with(all));
    }

    fn visit_arrow_expr(&mut self, arrow: &ArrowExpr) {
        self.within(|all| arrow.visit_children_with(all));
    }

    fn visit_class_member(&mut self, member: &ClassMember) {
        self.within(|all| member.visit_children_with(all));
    }
}

/// The variables that a pattern makes.
struct Names(Vec<Id>);

impl Visit for Names {
    fn visit_binding_ident(&mut self, ident: &BindingIdent) {
        self.0.push(ident.id.to_id());
    }

    fn visit_assign_pat_prop(&mut self, prop: &AssignPatProp) {
        self.0.push(prop.key.id.to_id());
    }

    fn visit_expr(&mut self, _: &Expr) {}
}

/// Where something is in the text, in bytes.
trait Placed {
    fn place(&self, start: StartSourcePos) -> Range<usize>;
}

impl<T: Spanned> Placed for T {
    fn place(&self, start: StartSourcePos) -> Range<usize> {
        self.start().as_byte_index(start)..self.end().as_byte_index(start)
    }
}

fn replace(code: &str, mut edits: Vec<(Range<usize>, String)>, prefix: &str) -> String {
    edits.sort_by_key(|(place, _)| place.start);
    let (mut result, mut at) = (String::new(), 0);
    for (place, new) in edits {
        result.push_str(&code[at..place.start]);
        result.push_str(&new.replace(DEFAULT, &format!("const {prefix}default = ")));
        at = place.end;
    }
    result.push_str(&code[at..]);
    result
}

fn text(string: &Str) -> String {
    string.value.to_string_lossy().into_owned()
}

fn export_name(name: &ModuleExportName) -> String {
    match name {
        ModuleExportName::Ident(ident) => ident.sym.to_string(),
        ModuleExportName::Str(string) => text(string),
    }
}

/// Whether something can stand after a dot.
fn is_name(name: &str) -> bool {
    let mut letters = name.chars();
    letters.next().is_some_and(|first| first.is_alphabetic() || first == '_' || first == '$')
        && letters.all(|letter| letter.is_alphanumeric() || letter == '_' || letter == '$')
}

/// The module that `./b.js` means in `a/c.js`.
fn resolve(from: &str, to: &str) -> String {
    let mut path: Vec<&str> = from.split('/').collect();
    path.pop();
    for part in to.split('/') {
        match part {
            "." => {}
            ".." => { path.pop(); }
            part => path.push(part),
        }
    }
    path.join("/")
}

#[cfg(test)]
mod tests {
    use super::*;
    use deno_core::{JsRuntime, PollEventLoopOptions, RuntimeOptions};

    /// Run the script, and give back what the modules wrote into `said`.
    fn play(modules: &[(&str, &str)]) -> Vec<String> {
        let modules = modules.iter().map(|(path, code)| (path.to_string(), code.to_string())).collect();
        let script = one_script("main.js", &modules).unwrap();
        let mut runtime = JsRuntime::new(RuntimeOptions::default());
        runtime.execute_script("said", "globalThis.said = []").unwrap();
        tokio::runtime::Builder::new_current_thread().build().unwrap().block_on(async {
            let specifier = ModuleSpecifier::parse("file:///script.js").unwrap();
            let id = runtime.load_main_es_module_from_code(&specifier, script.clone()).await.unwrap_or_else(|error| panic!("{error}\n{script}"));
            let done = runtime.mod_evaluate(id);
            runtime.run_event_loop(PollEventLoopOptions::default()).await.unwrap_or_else(|error| panic!("{error}\n{script}"));
            done.await.unwrap_or_else(|error| panic!("{error}\n{script}"));
        });
        let said = runtime.execute_script("read", "said.join('\\n')").unwrap();
        deno_core::scope!(scope, runtime);
        let said = deno_core::v8::Local::new(scope, said).to_rust_string_lossy(scope);
        said.lines().map(str::to_string).collect()
    }

    fn refused(modules: &[(&str, &str)]) -> String {
        one_script("main.js", &modules.iter().map(|(path, code)| (path.to_string(), code.to_string())).collect()).unwrap_err()
    }

    #[test]
    fn every_kind_of_import_and_export_works() {
        assert_eq!(play(&[
            ("lib/a.js", "export const one = 1, { two, deep: [three = 3] } = { two: 2, deep: [] };\nexport function f() { return 'f'; }\nexport class C { name = 'C' }\nexport default class { is = 'default' }\nconst x = 'x';\nexport { x as y, x as 'two words' };"),
            ("lib/b.js", "export * from './a.js';\nexport * as all from './a.js';\nexport { f as g, default as D } from './a.js';\nexport const one = 'nearer';\nexport default () => 'arrow'"),
            ("main.js", "import arrow, { one, two, three, f, C, y, all, g, D, 'two words' as words } from './lib/b.js';\nimport * as b from \"./lib/b.js\"\nsaid.push(one, `${two}${three}`, f(), new C().name, y, all.one + '', g(), new D().is, words, arrow(), Object.keys(b).sort().join())"),
        ]), ["nearer", "23", "f", "C", "x", "1", "f", "default", "x", "arrow", "C,D,all,default,f,g,one,three,two,two words,y"]);
    }

    #[test]
    fn an_import_has_the_value_of_now() {
        assert_eq!(play(&[
            ("score.js", "export let score = 0;\nexport const add = (n) => { score += n; };\nexport { score as points };"),
            ("main.js", "import { score, add, points } from './score.js';\nadd(2); add(3);\nsaid.push(`${score}`, JSON.stringify({ score, points }));"),
        ]), ["5", r#"{"score":5,"points":5}"#]);
    }

    #[test]
    fn a_variable_with_the_same_name_stays_what_it_is() {
        assert_eq!(play(&[
            ("a.js", "export const x = 'imported', size = 9;"),
            ("main.js", "import { x, size } from './a.js';\nconst inner = (x) => x, o = { x: 'field', size() { return 'method'; } };\n{ let size = 'block'; said.push(size); }\nfor (const x of ['loop']) said.push(x);\nclass K { x = x; size = 1 }\nx: for (;;) break x;\nsaid.push(inner('argument'), o.x, o.size(), new K().x, x, ({ size }).size + '', (({ x }) => x)({ x: 'pattern' }));"),
        ]), ["block", "loop", "argument", "field", "method", "imported", "imported", "9", "pattern"]);
    }

    #[test]
    fn modules_that_import_each_other_run_once_and_in_order() {
        assert_eq!(play(&[
            ("a.js", "import { b, late } from './b.js';\nsaid.push('a runs after ' + b);\nexport function early() { return 'early'; }\nexport const a = 'a';\nsaid.push(late());"),
            ("b.js", "import { a, early } from './a.js';\nsaid.push('b runs, ' + early());\nlet too = 'ready'; try { a; } catch (error) { too = error.name; }\nsaid.push(too);\nexport const b = 'b', late = () => a;"),
            ("main.js", "import './a.js'; import './b.js'; import './a.js';\nsaid.push('main');"),
        ]), ["b runs, early", "ReferenceError", "a runs after b", "a", "main"]);
    }

    #[test]
    fn modules_can_wait_and_be_imported_later() {
        assert_eq!(play(&[
            ("later.js", "import { base } from './base.js';\nsaid.push('later runs');\nexport const value = base + 1;"),
            ("base.js", "export const base = await new Promise((done) => done(41));\nsaid.push('base runs');"),
            ("main.js", "const load = () => import('./later.js');\nsaid.push('main');\nsaid.push(`${(await load()).value}`);\nconst same = await load() === await load();\nsaid.push(`${same}`, import.meta.url);"),
        ]), ["main", "base runs", "later runs", "42", "true", "file:///script.js"]);
    }

    #[test]
    fn what_cannot_work_is_named() {
        assert_eq!(refused(&[("a.js", ""), ("main.js", "import { gone } from './a.js';")]), "main.js imports gone from a.js, which has no such export");
        assert_eq!(refused(&[("main.js", "import './b.js';")]), "main.js imports ./b.js, which is no module of the build");
        assert_eq!(refused(&[("a.js", "import.meta.url"), ("main.js", "import './a.js';")]), "a.js uses import.meta, which is another one in one script");
        assert_eq!(refused(&[("main.js", "import('./b.js');")]), "main.js imports ./b.js, which is no module of the build");
    }

    #[test]
    fn text_that_looks_like_code_stays_as_it_is() {
        assert_eq!(play(&[
            ("a.js", "export const a = 1; const name = 'node:test'; if (a > 1) await import(name);"),
            ("main.js", "import { a } from './a.js';\nsaid.push('é import { a } from', /a/.source, `a ${a}`); // export default a"),
        ]), ["é import { a } from", "a", "a 1"]);
    }
}
