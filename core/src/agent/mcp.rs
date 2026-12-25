use std::sync::mpsc;
use std::thread::{self, JoinHandle};

use deno_core::serde_json::{self, Value, json};

use super::{local_http, InspectorRequest, InspectorResponse, RequestSender};

/// MCP tool definition sent to clients in the tools/list response.
#[derive(Debug)]
struct McpTool {
    name: &'static str,
    description: &'static str,
    /// JSON Schema for parameters (as a static string).
    input_schema: &'static str,
}

/// All available MCP tools.
static MCP_TOOLS: &[McpTool] = &[
    McpTool {
        name: "get_state",
        description: "Get the full game state or a specific path within it",
        input_schema: r#"{"type":"object","properties":{"path":{"type":"string","description":"Optional dot-separated path (e.g. 'player.hp')"}}}"#,
    },
    McpTool {
        name: "describe_state",
        description: "Get a human-readable text description of the game state",
        input_schema: r#"{"type":"object","properties":{"verbosity":{"type":"string","enum":["minimal","normal","detailed"],"description":"Detail level"}}}"#,
    },
    McpTool {
        name: "list_actions",
        description: "List the game's actions with their arguments, whether each can run now, and why not",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "execute_action",
        description: "Execute an action, by the rules that a player's input follows. Returns committed or rejected, the tick, events and changes",
        input_schema: r#"{"type":"object","properties":{"name":{"type":"string","description":"Action name"},"args":{"type":"object","description":"Optional action arguments"},"tick":{"type":"integer","description":"Reject the request as stale if the game is not at this tick"},"world":{"type":"string","description":"The same for the world that observe returned"},"paths":{"type":"array","items":{"type":"string"},"description":"Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes"}},"required":["name"]}"#,
    },
    McpTool {
        name: "inspect_scene",
        description: "Query a specific value in the game state by dot-path",
        input_schema: r#"{"type":"object","properties":{"path":{"type":"string","description":"Dot-separated state path (e.g. 'player.inventory')"}},"required":["path"]}"#,
    },
    McpTool {
        name: "capture_snapshot",
        description: "Capture a snapshot of the current game state",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "hot_reload",
        description: "Load the game's changed code now and wait for the result. The game goes on at the same tick, or the old code goes on if the new code fails. Returns reloaded, unchanged or refused, with the revision and the reason",
        input_schema: r#"{"type":"object","properties":{"revision":{"type":"integer","description":"Reject the request as stale if the game runs another revision of the code"},"state":{"type":"string","enum":["keep","reset"],"description":"reset starts a new game, also if the code did not change. Default: keep"}}}"#,
    },
    McpTool {
        name: "pause",
        description: "Stop the game's frames, in any game. The window shows the last one. Actions and play_frames still work and show their result",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "resume",
        description: "Let the game's frames run again after pause. No time is made up",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "run_tests",
        description: "Run the game's test suite and return results",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "rewind",
        description: "Reset game state to initial state (captured at registerAgent time)",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "simulate_action",
        description: "Preview an action without changing the game. Returns simulated or rejected, events and changes",
        input_schema: r#"{"type":"object","properties":{"name":{"type":"string","description":"Action name"},"args":{"type":"object","description":"Optional action arguments"},"tick":{"type":"integer","description":"Reject the request as stale if the game is not at this tick"},"world":{"type":"string","description":"The same for the world that observe returned"},"paths":{"type":"array","items":{"type":"string"},"description":"Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes"}},"required":["name"]}"#,
    },
    McpTool {
        name: "observe",
        description: "Look at the last frame: its tick, input, last held keys and probes, and the parts of the state you name",
        input_schema: r#"{"type":"object","properties":{"paths":{"type":"array","items":{"type":"string"},"description":"Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes"},"probes":{"type":"array","items":{"type":"string"},"description":"Names of the probes to read. Default: all"}}}"#,
    },
    McpTool {
        name: "play_frames",
        description: "Run frames now with the given keys and mouse, at 60 per second of game time. Returns every frame with its tick, input, changes and probes, and optionally a picture of the last one",
        input_schema: r#"{"type":"object","properties":{"steps":{"type":"array","description":"Played in order, at most 3600 frames in all","items":{"type":"object","properties":{"frames":{"type":"integer","minimum":1},"keys":{"type":"array","items":{"type":"string"},"description":"Keys held during these frames"},"mouse":{"type":"object","properties":{"x":{"type":"number"},"y":{"type":"number"},"buttons":{"type":"array","items":{"type":"integer"},"description":"0 left, 1 right, 2 middle"}},"required":["x","y"]}},"required":["frames"]}},"capture":{"type":"boolean","description":"Also return a PNG of the last frame. Needs a window"},"scale":{"type":"number","description":"Scale of the PNG (0.1-1.0)"},"tick":{"type":"integer","description":"Reject the request as stale if the game is not at this tick"},"world":{"type":"string","description":"The same for the world that observe returned"},"paths":{"type":"array","items":{"type":"string"},"description":"Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes"},"probes":{"type":"array","items":{"type":"string"},"description":"Names of the probes to read. Default: all"}},"required":["steps"]}"#,
    },
    McpTool {
        name: "understand",
        description: "Get an overview of the game's rules: actions, systems, events, invariants and who uses each field, with source lines and what is unknown",
        input_schema: r#"{"type":"object","properties":{"paths":{"type":"array","items":{"type":"string"},"description":"Only rules seen to use these fields, e.g. ['player.hp']"},"limit":{"type":"integer","minimum":1,"description":"Entries per list. Default 20. `more` counts the rest"},"text":{"type":"boolean","description":"Answer with short text instead of JSON"}}}"#,
    },
    McpTool {
        name: "explain",
        description: "Say which rules changed a field in a tick, in order, with causes, what they read, source lines and the frames of that tick. Or list the field's known writers",
        input_schema: r#"{"type":"object","properties":{"field":{"type":"string","description":"Path of one field, e.g. 'player.hp' or 'enemies.goblin.hp'"},"tick":{"type":"integer","description":"Default: the latest tick that changed it"},"run":{"type":"string","description":"Name of a recorded run instead of the live game"},"writers":{"type":"boolean","description":"List the rules that were seen to write it in the recorded runs"},"paths":{"type":"array","items":{"type":"string"},"description":"Only list reads of these fields"},"limit":{"type":"integer","minimum":1,"description":"Entries per list. Default 20. `more` counts the rest"},"text":{"type":"boolean","description":"Answer with short text instead of JSON"}},"required":["field"]}"#,
    },
    McpTool {
        name: "impact",
        description: "Say what a change of a field, rule or event can reach: rules, events, fields and invariants, nearest first, and which tests to run first. The choice of tests is approximate",
        input_schema: r#"{"type":"object","properties":{"target":{"type":"string","description":"A field, or a rule or event such as 'system:enemies' or 'event:damage'"},"paths":{"type":"array","items":{"type":"string"},"description":"Only follow changes of these fields"},"limit":{"type":"integer","minimum":1,"description":"Entries per list. Default 20. `more` counts the rest"},"text":{"type":"boolean","description":"Answer with short text instead of JSON"}},"required":["target"]}"#,
    },
    McpTool {
        name: "compare_branches",
        description: "Play two sets of rules from the same tick of the live game, on the side. Returns the first tick and fields that differ, why, changed actions, refused inputs, how each ended and the results of the invariants. The live game does not change",
        input_schema: r#"{"type":"object","properties":{"branches":{"type":"array","minItems":2,"maxItems":2,"items":{"oneOf":[{"type":"string"},{"type":"object","properties":{"rules":{"type":"string"},"options":{"type":"object"},"name":{"type":"string"}},"required":["rules"]}]},"description":"Two names of rules, e.g. ['unchanged', {rules: 'retreat', options: {retreatBelow: 4}}]"},"tick":{"type":"integer","description":"Where both start. Default: the live tick"},"inputs":{"type":"array","items":{"type":"array","items":{"type":"object"}},"description":"The actions of each tick, the same for both. Default: what the live game did after that tick"},"refused":{"type":"string","description":"What to do when a branch refuses an input: 'stop' (default), 'skip', or the name of a policy that plays on"},"policy":{"type":"string","description":"Let this policy play both branches and react to each, instead of fixed inputs"},"field":{"type":"string","description":"The field to explain at the first difference. Default: the first one that differs"},"manifests":{"type":"boolean","description":"Also return a manifest of each branch, to replay in another process"},"limit":{"type":"integer","minimum":1,"description":"Entries per list. Default 20. `more` counts the rest"},"text":{"type":"boolean","description":"Answer with short text instead of JSON"}},"required":["branches"]}"#,
    },
    McpTool {
        name: "resume_branch",
        description: "Make a branch of the last comparison the live game, so that a person or an agent plays on with its rules. The parent game waits unchanged, and saving is refused",
        input_schema: r#"{"type":"object","properties":{"branch":{"type":"string","description":"Name of the branch"},"tick":{"type":"integer","description":"Default: the first tick that differs, or the last one"}},"required":["branch"]}"#,
    },
    McpTool {
        name: "discard_branches",
        description: "Drop both branches and go on with the parent game, where it was",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "get_frame_stats",
        description: "Say what the last frame cost: milliseconds in the game script, draw calls and render passes. Each change of a mask needs a pass. Also the textures on the GPU. In a window also FPS, milliseconds between frames, the revision of the code and whether the game is paused. In arcane call put play_frames before it: the time is then the average of its frames",
        input_schema: r#"{"type":"object","properties":{}}"#,
    },
    McpTool {
        name: "capture_frame",
        description: "Capture the next rendered frame as a PNG image, with the tick, input and probes it belongs to",
        input_schema: r#"{"type":"object","properties":{"scale":{"type":"number","description":"Scale factor (0.1-1.0). Default 1.0. Use 0.5 to reduce file size to ~25%.","default":1},"regionX":{"type":"integer","description":"Region crop X coordinate (optional)"},"regionY":{"type":"integer","description":"Region crop Y coordinate (optional)"},"regionWidth":{"type":"integer","description":"Region crop width (optional)"},"regionHeight":{"type":"integer","description":"Region crop height (optional)"}}}"#,
    },
];

/// What only `arcane dev` can answer.
const NEEDS_WINDOW: &[&str] = &["hot_reload", "pause", "resume", "run_tests", "capture_frame"];

/// The tools that work without a window as text: name, parameters and what each does.
pub fn describe_tools() -> String {
    let lines = MCP_TOOLS.iter().filter(|tool| !NEEDS_WINDOW.contains(&tool.name)).map(|tool| {
        let schema: Value = serde_json::from_str(tool.input_schema).unwrap_or_default();
        let required = schema["required"].as_array().cloned().unwrap_or_default();
        let parameters: Vec<String> = schema["properties"].as_object().into_iter().flatten().map(|(name, _)| {
            format!("{name}{}", if required.contains(&json!(name)) { "" } else { "?" })
        }).collect();
        let parameters = if parameters.is_empty() { String::new() } else { format!(" {{{}}}", parameters.join(", ")) };
        format!("  {}{parameters}\n      {}\n", tool.name, tool.description)
    });
    format!("{}  Only in arcane dev: {}\n", lines.collect::<String>(), NEEDS_WINDOW.join(", "))
}

fn unknown_tool(name: &str) -> String {
    let names: Vec<_> = MCP_TOOLS.iter().map(|tool| tool.name).collect();
    format!("Unknown tool: {name}. Use {}", names.join(", "))
}

/// Start the MCP server on a background thread.
/// The MCP server uses JSON-RPC 2.0 over HTTP (Streamable HTTP transport).
/// Returns a join handle and the actual port the server bound to (useful when port=0).
pub fn start_mcp_server(
    port: u16,
    request_tx: RequestSender,
) -> (JoinHandle<()>, mpsc::Receiver<u16>) {
    let (port_tx, port_rx) = mpsc::channel();
    let handle = thread::spawn(move || {
        let (server, actual_port) = match local_http::bind(port) {
            Ok(bound) => bound,
            Err(e) => {
                eprintln!("[mcp] Failed to start on port {port}: {e}");
                return;
            }
        };
        let _ = port_tx.send(actual_port);

        eprintln!("[mcp] MCP server listening on http://localhost:{actual_port}");

        for mut request in local_http::requests(&server) {
            let method = request.method().as_str().to_uppercase();

            if method != "POST" {
                let resp = build_json_response(
                    405,
                    r#"{"jsonrpc":"2.0","error":{"code":-32600,"message":"Method not allowed. Use POST."},"id":null}"#,
                );
                let _ = request.respond(resp);
                continue;
            }

            // Read the request body
            let mut body = String::new();
            if request.as_reader().read_to_string(&mut body).is_err() {
                let resp = build_json_response(
                    400,
                    r#"{"jsonrpc":"2.0","error":{"code":-32700,"message":"Parse error"},"id":null}"#,
                );
                let _ = request.respond(resp);
                continue;
            }

            let response_body = handle_jsonrpc(&body, &request_tx);
            let resp = build_json_response(200, &response_body);
            let _ = request.respond(resp);
        }
    });
    (handle, port_rx)
}

/// Handle a JSON-RPC 2.0 request and return the response body.
fn handle_jsonrpc(body: &str, request_tx: &RequestSender) -> String {
    let request: Value = match serde_json::from_str(body) {
        Ok(request) => request,
        Err(e) => return rpc_error(&Value::Null, -32700, &format!("Parse error: {e}")),
    };
    let id = &request["id"];
    let params = &request["params"];
    let method = request["method"].as_str().unwrap_or_default();

    let result = match method {
        "initialize" => {
            // Negotiate protocol version: use client's version if provided, else default
            let client_version = params["protocolVersion"].as_str().unwrap_or("2024-11-05");
            json!({
                "protocolVersion": client_version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "arcane-mcp", "version": env!("CARGO_PKG_VERSION") },
            })
        }
        // Client acknowledgment. It arrives as an HTTP POST, so it gets an empty result.
        "notifications/initialized" => Value::Null,
        "tools/list" => {
            return format!(
                r#"{{"jsonrpc":"2.0","result":{{"tools":{}}},"id":{id}}}"#,
                build_tools_list()
            );
        }
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or_default();
            if !MCP_TOOLS.iter().any(|tool| tool.name == name) {
                return rpc_error(id, -32602, &unknown_tool(name));
            }
            let response = call_tool(name, &params["arguments"], request_tx);
            tool_result(response)
        }
        "ping" => json!({}),
        _ => return rpc_error(id, -32601, &format!("Method not found: {method}")),
    };
    json!({ "jsonrpc": "2.0", "result": result, "id": id }).to_string()
}

fn rpc_error(id: &Value, code: i32, message: &str) -> String {
    json!({ "jsonrpc": "2.0", "error": { "code": code, "message": message }, "id": id }).to_string()
}

/// An MCP tool result. A failed tool is a result with `isError`, not a JSON-RPC error.
fn tool_result(response: InspectorResponse) -> Value {
    let is_error = response.status >= 400;
    let mut content = Vec::new();
    if let Some(image) = response.image {
        content.push(json!({ "type": "image", "data": image, "mimeType": "image/png" }));
    }
    content.push(json!({ "type": "text", "text": response.body }));
    json!({ "content": content, "isError": is_error })
}

/// The request that a tool makes to the game. `arcane call` uses the same tools without a window.
pub fn tool_request(name: &str, arguments: &Value) -> Result<InspectorRequest, InspectorResponse> {
    let string = |key: &str| arguments[key].as_str().map(str::to_string);
    let agent = |method| {
        let params = if arguments.is_null() { "{}".into() } else { arguments.to_string() };
        InspectorRequest::Agent { method, params }
    };
    Ok(match name {
        "get_state" => InspectorRequest::GetState { path: string("path") },
        "describe_state" => InspectorRequest::Describe { verbosity: string("verbosity") },
        "list_actions" => agent("list_actions"),
        "execute_action" => agent("execute_action"),
        "simulate_action" => agent("simulate_action"),
        "observe" => agent("observe"),
        "understand" => agent("understand"),
        "explain" => agent("explain"),
        "impact" => agent("impact"),
        "compare_branches" => agent("compare_branches"),
        "resume_branch" => agent("resume_branch"),
        "discard_branches" => agent("discard_branches"),
        "play_frames" => super::parse_play(arguments.clone())?,
        "inspect_scene" => match string("path") {
            Some(path) => InspectorRequest::GetState { path: Some(path) },
            None => return Err(InspectorResponse::bad_request("\"path\" must be a string")),
        },
        "capture_snapshot" => InspectorRequest::CaptureSnapshot,
        "rewind" => InspectorRequest::Rewind,
        "get_frame_stats" => InspectorRequest::GetFrameStats,
        "capture_frame" => {
            let number = |key: &str| arguments[key].as_f64();
            let scale = (number("scale").unwrap_or(1.0) as f32).clamp(0.1, 1.0);
            let region = match (
                number("regionX"),
                number("regionY"),
                number("regionWidth"),
                number("regionHeight"),
            ) {
                (Some(x), Some(y), Some(w), Some(h)) if w >= 1.0 && h >= 1.0 => {
                    Some((x as u32, y as u32, w as u32, h as u32))
                }
                _ => None,
            };
            InspectorRequest::CaptureFrame { options: super::CaptureFrameOptions { scale, region } }
        }
        "hot_reload" => InspectorRequest::HotReload { params: arguments.to_string() },
        "pause" => InspectorRequest::Pause(true),
        "resume" => InspectorRequest::Pause(false),
        "run_tests" => return Err(InspectorResponse::error(501, "run_tests needs a running arcane dev".into())),
        _ => return Err(InspectorResponse::error(404, unknown_tool(name))),
    })
}

/// Call an MCP tool by dispatching to the game loop via the inspector channel.
fn call_tool(
    name: &str,
    arguments: &Value,
    request_tx: &RequestSender,
) -> InspectorResponse {
    let inspector_req = match name {
        // A subprocess, so it works without anything registered in the game.
        "run_tests" => return run_tests(),
        _ => match tool_request(name, arguments) {
            Ok(request) => request,
            Err(response) => return response,
        },
    };
    let timeout = inspector_req.timeout();

    // Send request to game loop and wait for response
    let (resp_tx, resp_rx) = mpsc::channel();

    if request_tx.send((inspector_req, resp_tx)).is_err() {
        return InspectorResponse::error(503, "Game window is not running. Start it with: arcane dev src/visual.ts".into());
    }

    resp_rx
        .recv_timeout(timeout)
        .unwrap_or_else(|_| InspectorResponse::error(504, "Game loop timeout".into()))
}

/// Run `arcane test` and return its output.
fn run_tests() -> InspectorResponse {
    let exe = std::env::current_exe().unwrap_or_else(|_| "arcane".into());
    match std::process::Command::new(&exe).arg("test").output() {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let combined = if stderr.is_empty() {
                stdout.to_string()
            } else {
                format!("{stdout}\n{stderr}")
            };
            if output.status.success() {
                InspectorResponse::text(format!("Tests passed.\n\n{combined}"))
            } else {
                let mut response = InspectorResponse::text(format!("Tests failed.\n\n{combined}"));
                response.status = 500;
                response
            }
        }
        Err(e) => InspectorResponse::error(500, format!("Failed to run arcane test: {e}")),
    }
}

/// Build the JSON array of tool definitions.
fn build_tools_list() -> String {
    let tools: Vec<String> = MCP_TOOLS
        .iter()
        .map(|t| {
            format!(
                r#"{{"name":"{}","description":"{}","inputSchema":{}}}"#,
                t.name, t.description, t.input_schema
            )
        })
        .collect();
    format!("[{}]", tools.join(","))
}

/// Encode bytes as base64 (standard alphabet, with padding).
pub fn base64_encode(data: &[u8]) -> String {
    const ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(ALPHABET[((triple >> 18) & 0x3F) as usize] as char);
        out.push(ALPHABET[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Build an HTTP response with JSON-RPC content type.
fn build_json_response(
    status: u16,
    body: &str,
) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    let data = body.as_bytes().to_vec();
    let data_len = data.len();

    let status = tiny_http::StatusCode(status);
    let content_type =
        tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..]).unwrap();

    tiny_http::Response::new(
        status,
        vec![content_type],
        std::io::Cursor::new(data),
        Some(data_len),
        None,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_tools_list_is_valid_json_array() {
        let list = build_tools_list();
        assert!(list.starts_with('['));
        assert!(list.ends_with(']'));
        assert!(list.contains("get_state"));
        assert!(list.contains("execute_action"));
        assert!(list.contains("describe_state"));
    }

    #[test]
    fn all_tools_have_required_fields() {
        for tool in MCP_TOOLS {
            assert!(!tool.name.is_empty());
            assert!(!tool.description.is_empty());
            assert!(tool.input_schema.starts_with('{'));
        }
    }

    #[test]
    fn handle_initialize() {
        let (tx, _rx) = mpsc::channel();
        let body = r#"{"jsonrpc":"2.0","method":"initialize","id":1}"#;
        let resp = handle_jsonrpc(body, &tx);
        assert!(resp.contains("protocolVersion"));
        assert!(resp.contains("arcane-mcp"));
        assert!(resp.contains(r#""id":1"#));
    }

    #[test]
    fn handle_tools_list() {
        let (tx, _rx) = mpsc::channel();
        let body = r#"{"jsonrpc":"2.0","method":"tools/list","id":2}"#;
        let resp = handle_jsonrpc(body, &tx);
        assert!(resp.contains("get_state"));
        assert!(resp.contains("execute_action"));
        assert!(resp.contains(r#""id":2"#));
    }

    #[test]
    fn handle_ping() {
        let (tx, _rx) = mpsc::channel();
        let body = r#"{"jsonrpc":"2.0","method":"ping","id":3}"#;
        let resp = handle_jsonrpc(body, &tx);
        assert!(resp.contains(r#""result":{}"#));
        assert!(resp.contains(r#""id":3"#));
    }

    #[test]
    fn handle_unknown_method() {
        let (tx, _rx) = mpsc::channel();
        let body = r#"{"jsonrpc":"2.0","method":"foo/bar","id":4}"#;
        let resp = handle_jsonrpc(body, &tx);
        assert!(resp.contains("error"));
        assert!(resp.contains("-32601"));
        assert!(resp.contains("foo/bar"));
    }

    #[test]
    fn an_unknown_tool_is_answered_with_the_known_ones() {
        let (tx, _rx) = mpsc::channel();
        let call = r#"{"jsonrpc":"2.0","method":"tools/call","id":5,"params":{"name":"list_tools"}}"#;
        let outside = tool_request("list_tools", &Value::Null).unwrap_err().body;
        for answer in [handle_jsonrpc(call, &tx), outside] {
            assert!(answer.contains("Unknown tool: list_tools"), "{answer}");
            assert!(answer.contains("get_state") && answer.contains("play_frames"), "{answer}");
        }
    }

    #[test]
    fn the_description_has_every_tool_with_its_parameters() {
        let text = describe_tools();
        assert!(text.contains("  execute_action {name, args?, "), "{text}");
        assert!(text.contains("\n  rewind\n      Reset game state"), "{text}");
        // Each has a line that begins with its name, or it is in the last line
        let (lines, last) = text.split_once("Only in arcane dev: ").unwrap();
        for tool in MCP_TOOLS {
            let own = lines.lines().filter(|line| line.split(' ').nth(2) == Some(tool.name)).count();
            let named = last.trim().split(", ").filter(|name| *name == tool.name).count();
            assert_eq!((own, named), if NEEDS_WINDOW.contains(&tool.name) { (0, 1) } else { (1, 0) }, "{}", tool.name);
        }
    }

    #[test]
    fn tool_count() {
        assert_eq!(MCP_TOOLS.len(), 22);
    }

    #[test]
    fn base64_encode_basic() {
        assert_eq!(base64_encode(b"Hello"), "SGVsbG8=");
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
    }
}
