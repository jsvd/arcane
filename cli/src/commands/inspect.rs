use anyhow::Result;

use super::load_headless;

/// Run the `arcane inspect` command: load a game entry file headless and
/// inspect the game state at a given path.
pub fn run(entry: String, path: String) -> Result<()> {
    let mut runtime = load_headless(&entry)?;

    let eval_source = format!(
        "JSON.stringify(globalThis.__arcaneAgent?.inspect({}), null, 2) ?? 'null'",
        serde_json::Value::from(path)
    );

    let result = runtime.eval_to_string(&eval_source)?;
    println!("{result}");

    Ok(())
}
