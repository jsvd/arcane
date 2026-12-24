use arcane_core::scripting::ArcaneRuntime;

#[test]
fn eval_to_string_basic() {
    let mut rt = ArcaneRuntime::new();
    let result = rt.eval_to_string("1 + 2").unwrap();
    assert_eq!(result, "3");
}

#[test]
fn eval_to_string_returns_string_value() {
    let mut rt = ArcaneRuntime::new();
    let result = rt.eval_to_string("'hello' + ' ' + 'world'").unwrap();
    assert_eq!(result, "hello world");
}

#[test]
fn eval_to_string_returns_undefined_for_missing_global() {
    let mut rt = ArcaneRuntime::new();
    let result = rt
        .eval_to_string("globalThis.__arcaneAgent?.describe() ?? 'No agent registered.'")
        .unwrap();
    assert_eq!(result, "No agent registered.");
}

#[test]
fn eval_to_string_error_on_syntax_error() {
    let mut rt = ArcaneRuntime::new();
    let result = rt.eval_to_string("function {{{");
    assert!(result.is_err());
}

#[test]
fn eval_to_string_json_stringify() {
    let mut rt = ArcaneRuntime::new();
    let result = rt
        .eval_to_string("JSON.stringify({a: 1, b: 'two'}, null, 2)")
        .unwrap();
    assert!(result.contains("\"a\": 1"));
    assert!(result.contains("\"b\": \"two\""));
}

/// Games are type-checked against `runtime/env.d.ts`, so everything it declares
/// has to exist here too.
#[test]
fn declared_globals_exist() {
    let declarations = include_str!("../../runtime/env.d.ts");
    let name = |line: &str| line.split(|c: char| !c.is_alphanumeric()).next().unwrap().to_string();
    let (mut object, mut checked) = (None, 0);
    let mut runtime = ArcaneRuntime::new();
    for line in declarations.lines() {
        let function = if let Some(rest) = line.strip_prefix("declare var ") {
            object = Some(name(rest));
            continue;
        } else if let Some(rest) = line.strip_prefix("declare function ") {
            name(rest)
        } else if let (Some(object), Some(rest)) = (&object, line.strip_prefix("  ")) {
            format!("{object}.{}", name(rest))
        } else {
            object = None;
            continue;
        };
        checked += 1;
        assert_eq!(
            runtime.eval_to_string(&format!("typeof globalThis.{function}")).unwrap(),
            "function",
            "{function}"
        );
    }
    assert!(checked >= 6, "found only {checked} declarations");
}
