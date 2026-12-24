//! Answers agent protocol requests by evaluating them in the game's V8 runtime.
//! Requests that need the window (frame stats, capture, reload) belong to the host.
//!
//! A response status of 400 or more means the request failed.

use deno_core::serde_json::Value;

use super::{InspectorRequest, InspectorResponse};
use crate::scripting::ArcaneRuntime;

pub fn handle_request(runtime: &mut ArcaneRuntime, req: InspectorRequest) -> InspectorResponse {
    let response = match req {
        InspectorRequest::Health => Ok(InspectorResponse::json(r#"{"status":"ok"}"#.into())),
        InspectorRequest::GetState { path: None } => {
            eval(runtime, "JSON.stringify(agent.getState(), null, 2)").map(InspectorResponse::json)
        }
        InspectorRequest::GetState { path: Some(path) } => eval(
            runtime,
            &format!(
                "JSON.stringify(agent.inspect({}), null, 2) ?? 'null'",
                js_string(&path)
            ),
        )
        .map(InspectorResponse::json),
        InspectorRequest::Describe { verbosity } => {
            let verbosity = verbosity.map_or_else(|| "undefined".to_string(), |v| js_string(&v));
            eval(
                runtime,
                &format!("agent.describe({{ verbosity: {verbosity} }})"),
            )
            .map(InspectorResponse::text)
        }
        InspectorRequest::ListActions => {
            eval(runtime, "JSON.stringify(agent.listActions())").map(InspectorResponse::json)
        }
        InspectorRequest::ExecuteAction { name, args } => {
            run_action(runtime, "executeAction", &name, &args)
        }
        InspectorRequest::SimulateAction { name, args } => {
            run_action(runtime, "simulateAction", &name, &args)
        }
        InspectorRequest::Rewind => {
            eval(runtime, "JSON.stringify(agent.rewind())").map(InspectorResponse::json)
        }
        InspectorRequest::CaptureSnapshot => {
            eval(runtime, "JSON.stringify(agent.captureSnapshot())").map(InspectorResponse::json)
        }
        InspectorRequest::HotReload
        | InspectorRequest::GetFrameStats
        | InspectorRequest::CaptureFrame { .. } => Err(InspectorResponse::error(
            500,
            "Request must be handled by the window host".into(),
        )),
    };
    response.unwrap_or_else(|error| error)
}

/// Run an action. A result with `ok: false` keeps its body and gets status 422.
fn run_action(
    runtime: &mut ArcaneRuntime,
    method: &str,
    name: &str,
    args: &str,
) -> Result<InspectorResponse, InspectorResponse> {
    // The leading flag avoids parsing the whole result here to find `ok`.
    let out = eval(
        runtime,
        &format!(
            "(r => (r.ok ? '+' : '-') + JSON.stringify(r))(agent.{method}({}, {}))",
            js_string(name),
            js_string(args)
        ),
    )?;
    let (flag, body) = out.split_at(1);
    let mut response = InspectorResponse::json(body.to_string());
    if flag == "-" {
        response.status = 422;
    }
    Ok(response)
}

/// Evaluate `expression` with `agent` bound to the registered agent.
fn eval(runtime: &mut ArcaneRuntime, expression: &str) -> Result<String, InspectorResponse> {
    let script = format!(
        "(agent => agent ? '=' + ({expression}) : '')(globalThis.__arcaneAgent)"
    );
    // `{:#}` includes the thrown error, not only the outermost context.
    let out = runtime
        .eval_to_string(&script)
        .map_err(|e| InspectorResponse::error(500, format!("{e:#}")))?;
    out.strip_prefix('=').map(str::to_string).ok_or_else(|| {
        InspectorResponse::error(
            404,
            "No agent registered. Call registerAgent() in the game.".into(),
        )
    })
}

/// A JavaScript string literal for `s`. Every JSON string is one.
fn js_string(s: &str) -> String {
    Value::from(s).to_string()
}
