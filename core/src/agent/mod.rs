pub mod dispatch;
pub mod inspector;
pub mod local_http;
pub mod mcp;

use std::sync::mpsc;
use std::time::Duration;

use deno_core::serde_json::{Value, json};

/// Which part of a frame a picture shows, and how large.
#[derive(Debug, Clone, PartialEq)]
pub struct CaptureFrameOptions {
    /// Below 1 for a smaller file, and up to 8 to see small things. Default: 1.0.
    pub scale: f32,
    /// Region to capture in pixels: (x, y, width, height). If None, captures full frame.
    pub region: Option<(u32, u32, u32, u32)>,
}

impl Default for CaptureFrameOptions {
    fn default() -> Self {
        Self {
            scale: 1.0,
            region: None,
        }
    }
}

impl CaptureFrameOptions {
    pub const SCALES: std::ops::RangeInclusive<f64> = 0.1..=8.0;

    /// Read `scale` and `region` of a tool. The error is for whoever called it.
    fn parse(scale: &Value, region: &Value) -> Result<Self, InspectorResponse> {
        let bad = |message| Err(InspectorResponse::bad_request(message));
        let scale = if scale.is_null() { Some(1.0) } else { scale.as_f64().filter(|scale| Self::SCALES.contains(scale)) };
        let Some(scale) = scale else { return bad("\"scale\" must be a number from 0.1 to 8") };
        if region.is_null() {
            return Ok(Self { scale: scale as f32, region: None });
        }
        let [x, y, w, h] = ["x", "y", "w", "h"].map(|key| region[key].as_u64().and_then(|n| u32::try_from(n).ok()));
        match (x, y, w, h) {
            (Some(x), Some(y), Some(w @ 1..), Some(h @ 1..)) => Ok(Self { scale: scale as f32, region: Some((x, y, w, h)) }),
            _ => bad("\"region\" must be {x, y, w, h} in whole pixels of the picture"),
        }
    }

    /// Estimate PNG size in bytes (rough heuristic: 1-2 bytes per pixel after compression).
    pub fn estimate_size(&self, base_width: u32, base_height: u32) -> usize {
        let (w, h) = if let Some((_, _, rw, rh)) = self.region {
            (rw, rh)
        } else {
            (base_width, base_height)
        };
        let scaled_w = (w as f32 * self.scale).ceil() as usize;
        let scaled_h = (h as f32 * self.scale).ceil() as usize;
        // Rough estimate: 4 bytes per pixel before compression, ~1-2 bytes after
        (scaled_w * scaled_h * 2) + 1024 // +1KB for headers
    }
}

/// Requests the inspector HTTP server can send to the game loop.
#[derive(Debug)]
pub enum InspectorRequest {
    Health,
    GetState { path: Option<String> },
    Describe { verbosity: Option<String> },
    /// Answered by `request` of the game's agent, which also checks the parameters. `method` is one of
    /// `list_actions`, `execute_action`, `simulate_action`, `observe`, `understand`, `explain` and `impact`.
    /// `params` is JSON text.
    Agent { method: &'static str, params: String },
    /// `play_frames` of the game's agent, and a picture of the last frame if `capture` is set.
    PlayFrames { params: String, capture: Option<CaptureFrameOptions> },
    Rewind,
    CaptureSnapshot,
    /// Load the game's code again. `params` is JSON text for [`ReloadParams`].
    HotReload { params: String },
    /// Stop or go on calling the game's frames.
    Pause(bool),
    GetFrameStats,
    CaptureFrame { options: CaptureFrameOptions },
}

impl InspectorRequest {
    /// How long a server waits for the game loop.
    pub fn timeout(&self) -> Duration {
        match self {
            // Up to a minute of game time, and the first frame can be slow. So can the type check of a reload.
            Self::PlayFrames { .. } | Self::HotReload { .. } => Duration::from_secs(60),
            _ => Duration::from_secs(10),
        }
    }
}

/// Response from the game loop back to the inspector HTTP server.
#[derive(Debug)]
pub struct InspectorResponse {
    pub status: u16,
    pub content_type: String,
    pub body: String,
    /// A PNG in base64. The body then says which frame it shows.
    pub image: Option<String>,
}

impl InspectorResponse {
    pub fn json(body: String) -> Self {
        Self {
            status: 200,
            content_type: "application/json".into(),
            body,
            image: None,
        }
    }

    pub fn text(body: String) -> Self {
        Self {
            status: 200,
            content_type: "text/plain".into(),
            body,
            image: None,
        }
    }

    /// The request makes no sense for any game.
    pub fn bad_request(message: &str) -> Self {
        Self { status: 400, ..Self::json(json!({ "code": "bad-request", "error": message }).to_string()) }
    }

    /// There is no window or GPU to take a picture of.
    pub fn no_picture() -> Self {
        let error = "Cannot capture a picture: this game runs without a window. Nothing was done. Use arcane dev, or name \
                     a file in arcane call: play_frames '{\"steps\":[{\"keys\":[\"d\"],\"frames\":60}],\"capture\":\"walk.png\"}'";
        Self { status: 501, ..Self::json(json!({ "code": "unsupported", "error": error }).to_string()) }
    }

    pub fn error(status: u16, message: String) -> Self {
        Self {
            status,
            content_type: "application/json".into(),
            body: json!({ "error": message }).to_string(),
            image: None,
        }
    }
}

/// What a reload was asked to do.
#[derive(Debug, Default, PartialEq)]
pub struct ReloadParams {
    /// The live revision that the request was made for.
    pub revision: Option<u64>,
    /// Start a new game, also if the code did not change.
    pub reset: bool,
}

impl ReloadParams {
    pub fn parse(json: &str) -> Result<Self, InspectorResponse> {
        let bad = |message: &str| Err(InspectorResponse::bad_request(message));
        let mut params = Self::default();
        let value = match json.trim() {
            "" | "null" => return Ok(params),
            json => deno_core::serde_json::from_str::<Value>(json).unwrap_or_default(),
        };
        let Some(fields) = value.as_object() else { return bad("Expected a JSON object") };
        for (name, value) in fields {
            match (name.as_str(), value) {
                ("revision", value) if value.is_u64() => params.revision = value.as_u64(),
                ("revision", _) => return bad("\"revision\" must be a whole number from 0"),
                ("state", Value::String(state)) if state == "keep" => params.reset = false,
                ("state", Value::String(state)) if state == "reset" => params.reset = true,
                ("state", _) => return bad("\"state\" must be \"keep\" or \"reset\""),
                (name, _) => return bad(&format!("Unknown field {name:?}. Expected revision, state")),
            }
        }
        Ok(params)
    }
}

/// A picture that the window has to take after the next frame is drawn.
pub struct PendingCapture {
    pub sender: ResponseSender,
    /// What to answer once there is a picture. Without it, the answer is an observation of the frame.
    pub response: Option<InspectorResponse>,
}

/// Read `play_frames` parameters. `capture`, `scale` and `region` are for the window, the rest is for the game.
fn parse_play(mut params: Value) -> Result<InspectorRequest, InspectorResponse> {
    let bad = |message: &str| Err(InspectorResponse::bad_request(message));
    let mut capture = None;
    if let Some(object) = params.as_object_mut() {
        let [scale, region] = ["scale", "region"].map(|key| object.remove(key).unwrap_or_default());
        match object.remove("capture") {
            None | Some(Value::Bool(false)) if !scale.is_null() || !region.is_null() => {
                return bad("\"scale\" and \"region\" need \"capture\": true")
            }
            None | Some(Value::Bool(false)) => {}
            Some(Value::Bool(true)) => capture = Some(CaptureFrameOptions::parse(&scale, &region)?),
            Some(_) => return bad("\"capture\" must be true or false"),
        }
    }
    Ok(InspectorRequest::PlayFrames { params: params.to_string(), capture })
}

/// Sender half: used by the game loop to respond to inspector requests.
pub type ResponseSender = mpsc::Sender<InspectorResponse>;

/// A request bundled with a channel to send the response back.
pub type InspectorMessage = (InspectorRequest, ResponseSender);

/// Sender half: used by the inspector HTTP server to send requests to the game loop.
pub type RequestSender = mpsc::Sender<InspectorMessage>;

/// Receiver half: used by the game loop to receive requests from the inspector.
pub type RequestReceiver = mpsc::Receiver<InspectorMessage>;

/// Create a new inspector channel pair.
pub fn inspector_channel() -> (RequestSender, RequestReceiver) {
    mpsc::channel()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspector_channel_round_trip() {
        let (tx, rx) = inspector_channel();

        // Simulate inspector sending a request
        let (resp_tx, resp_rx) = mpsc::channel();
        tx.send((InspectorRequest::Health, resp_tx)).unwrap();

        // Simulate game loop receiving and responding
        let (req, sender) = rx.recv().unwrap();
        assert!(matches!(req, InspectorRequest::Health));
        sender
            .send(InspectorResponse::json("{\"status\":\"ok\"}".into()))
            .unwrap();

        // Verify inspector gets the response
        let response = resp_rx.recv().unwrap();
        assert_eq!(response.status, 200);
        assert_eq!(response.content_type, "application/json");
        assert!(response.body.contains("ok"));
    }

    #[test]
    fn inspector_response_constructors() {
        let json = InspectorResponse::json("{\"key\":1}".into());
        assert_eq!(json.status, 200);
        assert_eq!(json.content_type, "application/json");

        let text = InspectorResponse::text("hello".into());
        assert_eq!(text.status, 200);
        assert_eq!(text.content_type, "text/plain");

        let err = InspectorResponse::error(404, "not found".into());
        assert_eq!(err.status, 404);
        assert!(err.body.contains("not found"));
    }

    #[test]
    fn inspector_request_variants() {
        // Ensure all variants construct correctly
        let requests = vec![
            InspectorRequest::Health,
            InspectorRequest::GetState { path: None },
            InspectorRequest::GetState {
                path: Some("player.hp".into()),
            },
            InspectorRequest::Describe {
                verbosity: Some("full".into()),
            },
            InspectorRequest::Agent { method: "list_actions", params: "{}".into() },
            InspectorRequest::PlayFrames { params: "{}".into(), capture: None },
            InspectorRequest::Rewind,
            InspectorRequest::CaptureSnapshot,
            InspectorRequest::HotReload { params: "{}".into() },
            InspectorRequest::Pause(true),
            InspectorRequest::GetFrameStats,
            InspectorRequest::CaptureFrame { options: CaptureFrameOptions::default() },
        ];
        assert_eq!(requests.len(), 12);
    }

    #[test]
    fn reload_params_are_checked() {
        let parse = |json| ReloadParams::parse(json).map_err(|response| response.status);
        for json in ["", "null", "{}", r#"{"state":"keep"}"#] {
            assert_eq!(parse(json), Ok(ReloadParams::default()), "{json}");
        }
        assert_eq!(parse(r#"{"revision":3,"state":"reset"}"#), Ok(ReloadParams { revision: Some(3), reset: true }));
        for json in ["{", "[]", "3", r#"{"revision":-1}"#, r#"{"revision":"3"}"#, r#"{"state":"new"}"#, r#"{"force":true}"#] {
            assert_eq!(parse(json), Err(400), "{json}");
        }
    }

    #[test]
    fn capture_frame_options_estimate_size() {
        let opts = CaptureFrameOptions { scale: 0.5, region: None };
        // 800x600 at 50% = 400x300 = ~240k + 1KB
        let size = opts.estimate_size(800, 600);
        assert!(size > 200_000 && size < 300_000);
    }

    #[test]
    fn capture_frame_options_with_region() {
        let opts = CaptureFrameOptions { scale: 1.0, region: Some((0, 0, 400, 300)) };
        // 400x300 = ~240k + 1KB
        let size = opts.estimate_size(800, 600);
        assert!(size > 200_000 && size < 300_000);
    }
}
