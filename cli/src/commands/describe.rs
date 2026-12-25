use anyhow::Result;

use super::load_headless;
use super::start::StartOptions;

/// Run the `arcane describe` command: load a game entry file headless and
/// call its agent describe function.
pub fn run(entry: String, options: &StartOptions, verbosity: Option<String>) -> Result<()> {
    let mut runtime = load_headless(&entry, options)?;

    let verbosity_arg = verbosity
        .map(|v| serde_json::Value::from(v).to_string())
        .unwrap_or_else(|| "undefined".to_string());

    let eval_source = format!(
        "globalThis.__arcaneAgent?.describe({{ verbosity: {verbosity_arg} }}) ?? 'No agent registered.'"
    );

    let result = runtime.eval_to_string(&eval_source)?;
    println!("{result}");

    Ok(())
}
