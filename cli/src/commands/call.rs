use anyhow::{bail, Result};
use arcane_core::agent::{dispatch, mcp};
use serde_json::Value;

use super::load_headless;

/// Run the `arcane call` command: load a game without a window and send it the requests of MCP tools,
/// in order. Prints one line of JSON per request. Stops at the first one that fails, because the later
/// ones were meant for a game where it worked.
pub fn run(entry: String, requests: Vec<String>) -> Result<()> {
    let requests = parse(&requests)?;
    let mut runtime = load_headless(&entry)?;
    for (tool, arguments) in requests {
        let response = match mcp::tool_request(tool, &arguments) {
            Ok(request) => dispatch::handle_request(&mut runtime, request),
            Err(response) => response,
        };
        // Some tools answer with indented JSON
        match serde_json::from_str::<Value>(&response.body) {
            Ok(body) => println!("{body}"),
            Err(_) => println!("{}", response.body),
        }
        if response.status >= 400 {
            bail!("{tool} failed");
        }
    }
    Ok(())
}

/// For `arcane call --help`.
pub fn tools_help() -> String {
    format!("Tools, with their arguments. `?` marks those that can be left out:\n{}", mcp::describe_tools())
}

/// Pair each tool with the JSON object that follows it, if one does.
fn parse(requests: &[String]) -> Result<Vec<(&str, Value)>> {
    let mut parsed: Vec<(&str, Value)> = Vec::new();
    for word in requests {
        if !word.trim_start().starts_with(['{', '[']) {
            parsed.push((word, Value::Null));
            continue;
        }
        let arguments = match serde_json::from_str(word) {
            Ok(arguments) => arguments,
            Err(error) => bail!("Invalid JSON {word}: {error}"),
        };
        match parsed.last_mut() {
            Some((_, slot)) if slot.is_null() => *slot = arguments,
            _ => bail!("No tool before {word}. Write a tool name, then its arguments"),
        }
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::parse;
    use serde_json::json;

    fn words(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| word.to_string()).collect()
    }

    #[test]
    fn arguments_belong_to_the_tool_before_them() {
        let requests = words(&["list_actions", "execute_action", r#"{"name":"hit"}"#, "observe"]);
        let expected = vec![("list_actions", json!(null)), ("execute_action", json!({"name": "hit"})), ("observe", json!(null))];
        assert_eq!(parse(&requests).unwrap(), expected);
    }

    #[test]
    fn arguments_without_a_tool_or_that_are_not_json_are_errors() {
        for bad in [&["{}"][..], &["observe", "{}", "{}"], &["observe", "{"]] {
            assert!(parse(&words(bad)).is_err(), "{bad:?}");
        }
    }
}
