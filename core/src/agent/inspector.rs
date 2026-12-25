use std::sync::mpsc;
use std::thread::{self, JoinHandle};

use deno_core::serde_json::{self, Value};

use super::{local_http, CaptureFrameOptions, InspectorRequest, InspectorResponse, RequestSender};

/// Start the HTTP inspector server on a background thread.
/// Returns a join handle and the actual port the server bound to (useful when port=0).
pub fn start_inspector(port: u16, request_tx: RequestSender) -> (JoinHandle<()>, mpsc::Receiver<u16>) {
    let (port_tx, port_rx) = mpsc::channel();
    let handle = thread::spawn(move || {
        let (server, actual_port) = match local_http::bind(port) {
            Ok(bound) => bound,
            Err(e) => {
                eprintln!("[inspector] Failed to start on port {port}: {e}");
                return;
            }
        };
        let _ = port_tx.send(actual_port);

        eprintln!("[inspector] Listening on http://localhost:{actual_port}");

        for mut request in local_http::requests(&server) {
            let url = request.url().to_string();
            let method = request.method().as_str().to_uppercase();

            // Read body for POST requests
            let body = if method == "POST" {
                let mut buf = String::new();
                let _ = request.as_reader().read_to_string(&mut buf);
                buf
            } else {
                String::new()
            };

            let inspector_req = match parse_route(&method, &url, &body) {
                Ok(req) => req,
                Err(response) => {
                    let _ = request.respond(build_http_response(response));
                    continue;
                }
            };

            // Create a one-shot response channel
            let (resp_tx, resp_rx) = mpsc::channel();

            let timeout = inspector_req.timeout();
            let raw_image = matches!(inspector_req, InspectorRequest::CaptureFrame { .. });

            // Send request to game loop
            if request_tx.send((inspector_req, resp_tx)).is_err() {
                let resp = build_http_response(InspectorResponse::error(
                    503,
                    "Game loop disconnected".into(),
                ));
                let _ = request.respond(resp);
                continue;
            }

            // Wait for response with timeout
            let inspector_resp = match resp_rx.recv_timeout(timeout) {
                Ok(resp) => resp,
                Err(_) => InspectorResponse::error(504, "Game loop timeout".into()),
            };

            let resp = if raw_image {
                build_image_response(inspector_resp)
            } else {
                build_http_response(inspector_resp)
            };
            let _ = request.respond(resp);
        }
    });
    (handle, port_rx)
}

fn parse_route(
    method: &str,
    url: &str,
    body: &str,
) -> Result<InspectorRequest, InspectorResponse> {
    // Strip query string for matching
    let path = url.split('?').next().unwrap_or(url);

    let request = match (method, path) {
        ("GET", "/health") => InspectorRequest::Health,
        ("GET", "/state") => InspectorRequest::GetState { path: None },
        ("GET", p) if p.starts_with("/state/") => {
            let state_path = p.strip_prefix("/state/").unwrap_or("");
            InspectorRequest::GetState {
                path: Some(state_path.to_string()),
            }
        }
        ("GET", "/describe") => {
            // Parse verbosity from query string
            let verbosity = url
                .split('?')
                .nth(1)
                .and_then(|qs| {
                    qs.split('&')
                        .find(|p| p.starts_with("verbosity="))
                        .map(|p| p.strip_prefix("verbosity=").unwrap_or("").to_string())
                });
            InspectorRequest::Describe { verbosity }
        }
        ("GET", "/actions") => InspectorRequest::Agent { method: "list_actions", params: "{}".into() },
        ("GET", "/observe") => InspectorRequest::Agent { method: "observe", params: "{}".into() },
        ("GET", "/snapshot") => InspectorRequest::CaptureSnapshot,
        ("GET", "/frame_stats") => InspectorRequest::GetFrameStats,
        ("GET", "/capture") => {
            // ?scale=2&x=0&y=0&w=400&h=300
            let query: Value = url.split_once('?').map_or("", |(_, query)| query).split('&').filter_map(|pair| {
                let (key, value) = pair.split_once('=')?;
                Some((key, value.parse::<serde_json::Number>().ok()?))
            }).collect();
            let region = if ["x", "y", "w", "h"].iter().any(|key| !query[key].is_null()) { &query } else { &Value::Null };
            InspectorRequest::CaptureFrame { options: CaptureFrameOptions::parse(&query["scale"], region)? }
        }
        // The game checks the parameters.
        ("POST", "/action") => InspectorRequest::Agent { method: "execute_action", params: body.into() },
        ("POST", "/simulate") => InspectorRequest::Agent { method: "simulate_action", params: body.into() },
        ("POST", "/observe") => InspectorRequest::Agent { method: "observe", params: body.into() },
        ("POST", "/play") => super::parse_play(
            serde_json::from_str(body)
                .map_err(|e| InspectorResponse::bad_request(&format!("Invalid JSON: {e}")))?,
        )?,
        ("POST", "/rewind") => {
            if !matches!(body.trim(), "" | "{}") {
                return Err(InspectorResponse::error(
                    400,
                    "Rewind takes no body. It restores the initial state".into(),
                ));
            }
            InspectorRequest::Rewind
        }
        ("POST", "/hot_reload") => InspectorRequest::HotReload { params: body.into() },
        ("POST", "/pause") => InspectorRequest::Pause(true),
        ("POST", "/resume") => InspectorRequest::Pause(false),
        _ => {
            return Err(InspectorResponse::error(
                404,
                format!("Unknown route: {method} {url}"),
            ));
        }
    };
    Ok(request)
}

/// `/capture` answers with the picture alone. Headers say which frame it shows.
fn build_image_response(resp: InspectorResponse) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    let Some(image) = resp.image else {
        return build_http_response(resp);
    };
    let frame: Value = serde_json::from_str(&resp.body).unwrap_or_default();
    let mut response = build_http_response(InspectorResponse {
        status: resp.status,
        content_type: "image/png".into(),
        body: image,
        image: None,
    });
    for (name, value) in [("X-Arcane-Frame", &frame["frame"]), ("X-Arcane-Tick", &frame["tick"])] {
        if value.is_u64() {
            response.add_header(tiny_http::Header::from_bytes(name, value.to_string()).unwrap());
        }
    }
    response
}

/// A picture that comes with other results is the field `image` of their JSON object.
fn build_http_response(mut resp: InspectorResponse) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    if let Some(image) = resp.image {
        let mut body: Value = serde_json::from_str(&resp.body).unwrap_or_default();
        body["image"] = image.into();
        resp.body = body.to_string();
    }
    let data = resp.body.into_bytes();
    let data_len = data.len();

    let status = tiny_http::StatusCode(resp.status);
    let content_type =
        tiny_http::Header::from_bytes(&b"Content-Type"[..], resp.content_type.as_bytes()).unwrap();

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
    fn parse_route_health() {
        let req = parse_route("GET", "/health", "").unwrap();
        assert!(matches!(req, InspectorRequest::Health));
    }

    #[test]
    fn parse_route_state_with_path() {
        let req = parse_route("GET", "/state/player.hp", "").unwrap();
        match req {
            InspectorRequest::GetState { path } => {
                assert_eq!(path, Some("player.hp".to_string()));
            }
            _ => panic!("Expected GetState"),
        }
    }

    #[test]
    fn parse_route_describe_with_verbosity() {
        let req = parse_route("GET", "/describe?verbosity=full", "").unwrap();
        match req {
            InspectorRequest::Describe { verbosity } => {
                assert_eq!(verbosity, Some("full".to_string()));
            }
            _ => panic!("Expected Describe"),
        }
    }

    #[test]
    fn parse_route_unknown_is_not_found() {
        for (method, path) in [("GET", "/unknown"), ("DELETE", "/health")] {
            assert_eq!(parse_route(method, path, "").unwrap_err().status, 404);
        }
    }

    #[test]
    fn parse_route_passes_action_bodies_on_unchanged() {
        let body = r#"{"args": {"name": "inner", "text": "a } \" b"}, "name": "move"}"#;
        match parse_route("POST", "/action", body).unwrap() {
            InspectorRequest::Agent { method, params } => {
                assert_eq!(method, "execute_action");
                assert_eq!(params, body);
            }
            _ => panic!("Expected Agent"),
        }
    }

    #[test]
    fn parse_route_play_keeps_the_capture_for_the_window() {
        match parse_route("POST", "/play", r#"{"steps":[],"capture":true,"scale":0.5}"#).unwrap() {
            InspectorRequest::PlayFrames { params, capture } => {
                assert_eq!(params, r#"{"steps":[]}"#);
                assert_eq!(capture.unwrap(), CaptureFrameOptions { scale: 0.5, region: None });
            }
            _ => panic!("Expected PlayFrames"),
        }
        for body in [
            "{", r#"{"capture":1}"#, r#"{"scale":0.5}"#, r#"{"capture":true,"scale":9}"#, r#"{"capture":true,"scale":"1"}"#,
            r#"{"region":{"x":1,"y":2,"w":3,"h":4}}"#, r#"{"capture":true,"region":[1,2,3,4]}"#,
            r#"{"capture":true,"region":{"x":1,"y":2,"w":0,"h":4}}"#, r#"{"capture":true,"region":{"x":-1,"y":2,"w":3,"h":4}}"#,
        ] {
            assert_eq!(parse_route("POST", "/play", body).unwrap_err().status, 400, "{body}");
        }
    }

    #[test]
    fn a_picture_can_show_a_part_and_larger() {
        let arguments = r#"{"steps":[],"capture":true,"scale":4,"region":{"x":1,"y":2,"w":3,"h":4}}"#;
        let wanted = CaptureFrameOptions { scale: 4.0, region: Some((1, 2, 3, 4)) };
        let played = parse_route("POST", "/play", arguments).unwrap();
        assert!(matches!(played, InspectorRequest::PlayFrames { capture: Some(options), .. } if options == wanted));
        let now = crate::agent::mcp::tool_request("capture_frame", &serde_json::from_str(arguments).unwrap()).unwrap();
        assert!(matches!(now, InspectorRequest::CaptureFrame { options } if options == wanted));
        let from_http = parse_route("GET", "/capture?scale=4&x=1&y=2&w=3&h=4", "").unwrap();
        assert!(matches!(from_http, InspectorRequest::CaptureFrame { options } if options == wanted));
        assert_eq!(parse_route("GET", "/capture?x=1&y=2", "").unwrap_err().status, 400);
    }

    #[test]
    fn parse_route_hot_reload() {
        let req = parse_route("POST", "/hot_reload", r#"{"revision":2}"#).unwrap();
        assert!(matches!(req, InspectorRequest::HotReload { params } if params == r#"{"revision":2}"#));
    }
}
