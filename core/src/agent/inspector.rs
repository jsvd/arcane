use std::sync::mpsc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use deno_core::serde_json::{self, Value};

use super::{InspectorRequest, InspectorResponse, RequestSender};

/// Start the HTTP inspector server on a background thread.
/// Returns a join handle and the actual port the server bound to (useful when port=0).
pub fn start_inspector(port: u16, request_tx: RequestSender) -> (JoinHandle<()>, mpsc::Receiver<u16>) {
    let (port_tx, port_rx) = mpsc::channel();
    let handle = thread::spawn(move || {
        let addr = format!("0.0.0.0:{port}");
        let server = match tiny_http::Server::http(&addr) {
            Ok(s) => s,
            Err(e) => {
                eprintln!("[inspector] Failed to start on {addr}: {e}");
                return;
            }
        };

        // Report the actual bound port (may differ from requested when port=0)
        let actual_port = match server.server_addr() {
            tiny_http::ListenAddr::IP(addr) => addr.port(),
            _ => port,
        };
        let _ = port_tx.send(actual_port);

        eprintln!("[inspector] Listening on http://localhost:{actual_port}");

        for mut request in server.incoming_requests() {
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
            let inspector_resp = match resp_rx.recv_timeout(Duration::from_secs(5)) {
                Ok(resp) => resp,
                Err(_) => InspectorResponse::error(504, "Game loop timeout".into()),
            };

            let resp = build_http_response(inspector_resp);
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
        ("GET", "/actions") => InspectorRequest::ListActions,
        ("GET", "/snapshot") => InspectorRequest::CaptureSnapshot,
        ("GET", "/frame_stats") => InspectorRequest::GetFrameStats,
        ("GET", "/capture") => {
            // Parse optional query parameters: ?scale=0.5&regionX=0&regionY=0&regionWidth=400&regionHeight=300
            let scale = (url
                .split('?')
                .nth(1)
                .and_then(|qs| extract_query_number(qs, "scale"))
                .unwrap_or(1.0) as f32)
                .clamp(0.1, 1.0);

            let region_x = url.split('?').nth(1).and_then(|qs| extract_query_number(qs, "regionX")).and_then(|n| Some(n as u32));
            let region_y = url.split('?').nth(1).and_then(|qs| extract_query_number(qs, "regionY")).and_then(|n| Some(n as u32));
            let region_w = url.split('?').nth(1).and_then(|qs| extract_query_number(qs, "regionWidth")).and_then(|n| Some(n as u32));
            let region_h = url.split('?').nth(1).and_then(|qs| extract_query_number(qs, "regionHeight")).and_then(|n| Some(n as u32));

            let region = match (region_x, region_y, region_w, region_h) {
                (Some(x), Some(y), Some(w), Some(h)) if w > 0 && h > 0 => Some((x, y, w, h)),
                _ => None,
            };

            InspectorRequest::CaptureFrame {
                options: crate::agent::CaptureFrameOptions { scale, region },
            }
        }
        ("POST", "/action") => {
            let (name, args) = parse_action_body(body)?;
            InspectorRequest::ExecuteAction { name, args }
        }
        ("POST", "/simulate") => {
            let (name, args) = parse_action_body(body)?;
            InspectorRequest::SimulateAction { name, args }
        }
        ("POST", "/rewind") => {
            if !matches!(body.trim(), "" | "{}") {
                return Err(InspectorResponse::error(
                    400,
                    "Rewind takes no body. It restores the initial state".into(),
                ));
            }
            InspectorRequest::Rewind
        }
        ("POST", "/hot_reload") => InspectorRequest::HotReload,
        _ => {
            return Err(InspectorResponse::error(
                404,
                format!("Unknown route: {method} {url}"),
            ));
        }
    };
    Ok(request)
}

fn parse_action_body(body: &str) -> Result<(String, String), InspectorResponse> {
    serde_json::from_str::<Value>(body)
        .map_err(|e| format!("Invalid JSON: {e}"))
        .and_then(|value| super::parse_action(&value))
        .map_err(|message| InspectorResponse::error(400, message))
}

fn extract_query_number(query_string: &str, param_name: &str) -> Option<f64> {
    let pattern = format!("{}=", param_name);
    let start = query_string.find(&pattern)?;
    let rest = &query_string[start + pattern.len()..];
    let end = rest.find(|c: char| c == '&').unwrap_or(rest.len());
    rest[..end].parse::<f64>().ok()
}

fn build_http_response(resp: InspectorResponse) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    let data = resp.body.into_bytes();
    let data_len = data.len();

    let status = tiny_http::StatusCode(resp.status);
    let content_type =
        tiny_http::Header::from_bytes(&b"Content-Type"[..], resp.content_type.as_bytes()).unwrap();
    let cors =
        tiny_http::Header::from_bytes(&b"Access-Control-Allow-Origin"[..], &b"*"[..]).unwrap();
    let cors_headers = tiny_http::Header::from_bytes(
        &b"Access-Control-Allow-Headers"[..],
        &b"Content-Type"[..],
    )
    .unwrap();
    let cors_methods = tiny_http::Header::from_bytes(
        &b"Access-Control-Allow-Methods"[..],
        &b"GET, POST, OPTIONS"[..],
    )
    .unwrap();

    tiny_http::Response::new(
        status,
        vec![content_type, cors, cors_headers, cors_methods],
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
    fn parse_route_action_takes_name_and_args() {
        let body = r#"{"args": {"name": "inner", "text": "a } \" b"}, "name": "move"}"#;
        match parse_route("POST", "/action", body).unwrap() {
            InspectorRequest::ExecuteAction { name, args } => {
                assert_eq!(name, "move");
                assert_eq!(args, r#"{"name":"inner","text":"a } \" b"}"#);
            }
            _ => panic!("Expected ExecuteAction"),
        }
    }

    #[test]
    fn parse_route_hot_reload() {
        let req = parse_route("POST", "/hot_reload", "").unwrap();
        assert!(matches!(req, InspectorRequest::HotReload));
    }
}
