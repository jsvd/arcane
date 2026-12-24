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
        InspectorRequest::Agent { method, params } => ask_agent(runtime, method, &params),
        InspectorRequest::PlayFrames { params, capture: None } => {
            ask_agent(runtime, "play_frames", &params)
        }
        // Refuse before any frame runs, so that the client can try again without the capture.
        InspectorRequest::PlayFrames { capture: Some(_), .. }
        | InspectorRequest::CaptureFrame { .. } => Err(InspectorResponse::no_picture()),
        InspectorRequest::Rewind => {
            eval(runtime, "JSON.stringify(agent.rewind())").map(InspectorResponse::json)
        }
        InspectorRequest::CaptureSnapshot => {
            eval(runtime, "JSON.stringify(agent.captureSnapshot())").map(InspectorResponse::json)
        }
        InspectorRequest::HotReload { .. } | InspectorRequest::Pause(_) | InspectorRequest::GetFrameStats => Err(InspectorResponse::error(
            501,
            "This needs a window. Use arcane dev".into(),
        )),
    };
    response.unwrap_or_else(|error| error)
}

/// Pass a request on to the game. The answer starts with three digits of status.
fn ask_agent(
    runtime: &mut ArcaneRuntime,
    method: &str,
    params: &str,
) -> Result<InspectorResponse, InspectorResponse> {
    let out = eval(
        runtime,
        &format!("agent.request({}, {})", js_string(method), js_string(params)),
    )?;
    let (status, body) = out.split_at_checked(3).unwrap_or(("", &out));
    let status = status.parse().map_err(|_| {
        InspectorResponse::error(500, format!("The agent gave no status: {out}"))
    })?;
    Ok(InspectorResponse { status, ..InspectorResponse::json(body.to_string()) })
}

/// Which frame was drawn last, with its tick, input and probes. Empty without an agent.
pub fn describe_frame(runtime: &mut ArcaneRuntime) -> InspectorResponse {
    ask_agent(runtime, "observe", "{}")
        .unwrap_or_else(|_| InspectorResponse::json("{}".into()))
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
