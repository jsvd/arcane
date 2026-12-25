use std::io::{self, ErrorKind, Write};

use anyhow::{anyhow, bail, Result};
use arcane_core::agent::{dispatch, mcp};
use clap::Args;
use serde_json::{json, Map, Value};

use super::load_headless;

/// Flags that `understand`, `explain` and `impact` share.
#[derive(Args)]
pub struct AskOptions {
    /// Path to the TypeScript entry file
    #[arg(long, default_value = "src/visual.ts")]
    entry: String,
    /// Only this field and what is in it (e.g. "player.hp"). Repeat it for more
    #[arg(long = "path", value_name = "PATH")]
    paths: Vec<String>,
    /// Entries per list. The answer counts what was left out
    #[arg(long)]
    limit: Option<u32>,
    /// Print versioned JSON instead of text
    #[arg(long)]
    json: bool,
}

/// Load a game without a window and send it one question, as the MCP tool of the same name would.
/// `arguments` are the parameters that only this tool has. Those that are null were not given.
pub fn run(tool: &str, mut arguments: Value, options: AskOptions) -> Result<()> {
    let AskOptions { entry, paths, limit, json } = options;
    if let Some(given) = arguments.as_object_mut() {
        add_options(given, paths, limit, json);
    }
    let mut runtime = load_headless(&entry, &[])?;
    let request = mcp::tool_request(tool, &arguments).map_err(|response| anyhow!(response.body))?;
    let response = dispatch::handle_request(&mut runtime, request);
    if response.status >= 400 {
        let body: Value = serde_json::from_str(&response.body).unwrap_or_default();
        bail!("{}", body["error"].as_str().unwrap_or(&response.body));
    }
    let body: Value = serde_json::from_str(&response.body)?;
    let answer = if json { &response.body } else { body["text"].as_str().unwrap_or(&response.body) };
    match writeln!(io::stdout(), "{answer}") {
        // The reader has seen enough, as in `arcane understand | head`
        Err(error) if error.kind() == ErrorKind::BrokenPipe => Ok(()),
        written => Ok(written?),
    }
}

fn add_options(given: &mut Map<String, Value>, paths: Vec<String>, limit: Option<u32>, json: bool) {
    given.retain(|_, value| !value.is_null());
    if !paths.is_empty() {
        given.insert("paths".into(), json!(paths));
    }
    if let Some(limit) = limit {
        given.insert("limit".into(), json!(limit));
    }
    given.insert("text".into(), json!(!json));
}
