//! `--set level=3`: with what a game starts. The game asks with `startOptions()` in runtime/game/start.ts.

use anyhow::{bail, Result};
use arcane_core::scripting::ArcaneRuntime;
use serde_json::{json, Map, Value};

/// The names and values that a command was given, in their order.
pub type StartOptions = [(String, String)];

/// Read one `NAME=VALUE`. The value may hold more `=`.
pub fn parse(text: &str) -> Result<(String, String), String> {
    match text.split_once('=') {
        Some((name, value)) if !name.is_empty() => Ok((name.to_string(), value.to_string())),
        _ => Err("write NAME=VALUE, such as level=3".to_string()),
    }
}

/// Before the game is loaded.
pub fn give(runtime: &mut ArcaneRuntime, options: &StartOptions) -> Result<()> {
    let given: Map<String, Value> = options.iter().map(|(name, value)| (name.clone(), value.clone().into())).collect();
    let start = json!({ "given": given, "known": [] });
    // JSON.parse, because an object literal would treat `__proto__` in another way
    runtime.execute_script_string("<start>", format!("globalThis.__arcaneStart = JSON.parse({})", Value::from(start.to_string())))
}

/// After it was loaded: a name that the game did not ask for is a mistake.
pub fn check(runtime: &mut ArcaneRuntime, options: &StartOptions) -> Result<()> {
    if options.is_empty() {
        return Ok(());
    }
    let known: Vec<String> = serde_json::from_str(&runtime.eval_to_string("JSON.stringify(globalThis.__arcaneStart.known)")?)?;
    match options.iter().find(|(name, _)| !known.contains(name)) {
        None => Ok(()),
        Some(_) if known.is_empty() => bail!(
            "This game has no start options, so --set does nothing. It can ask for them while it loads: \
             const {{ level }} = startOptions({{ level: 1 }}), from @arcane/runtime/game"
        ),
        Some((name, _)) => bail!("The game has no start option \"{name}\". It has {}", known.join(", ")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_what_follows_the_first_equals_sign() {
        let pair = |name: &str, value: &str| Ok((name.to_string(), value.to_string()));
        assert_eq!(parse("level=3"), pair("level", "3"));
        assert_eq!(parse("text=a=b"), pair("text", "a=b"));
        assert_eq!(parse("text="), pair("text", ""));
        assert!(parse("level").is_err() && parse("=3").is_err());
    }

    fn start(code: &str, options: &[(&str, &str)]) -> Result<String> {
        let options: Vec<_> = options.iter().map(|(name, value)| (name.to_string(), value.to_string())).collect();
        let mut runtime = ArcaneRuntime::new();
        give(&mut runtime, &options)?;
        runtime.execute_script_string("<game>", code)?;
        check(&mut runtime, &options)?;
        runtime.eval_to_string("JSON.stringify(__arcaneStart.given)")
    }

    #[test]
    fn the_game_gets_them_as_they_were_written() {
        let asks = "__arcaneStart.known.push('level', 'say')";
        assert_eq!(start(asks, &[("level", "3"), ("say", "\"'\\`${1}")]).unwrap(), r#"{"level":"3","say":"\"'\\`${1}"}"#);
        assert_eq!(start(asks, &[("level", "3"), ("level", "4")]).unwrap(), r#"{"level":"4"}"#);
        assert_eq!(start("", &[]).unwrap(), "{}");
    }

    #[test]
    fn a_name_that_the_game_does_not_ask_for_is_refused() {
        let wrong = start("__arcaneStart.known.push('level', 'seed')", &[("levle", "3")]).unwrap_err().to_string();
        assert_eq!(wrong, "The game has no start option \"levle\". It has level, seed");
        assert!(start("", &[("level", "3")]).unwrap_err().to_string().contains("This game has no start options"));
    }
}
