//! Drives the agent protocol the way a client does: over HTTP, through the
//! request channel and into a game registered in V8.

#![cfg(feature = "renderer")]

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use arcane_core::agent::{dispatch, inspector, inspector_channel, mcp, RequestReceiver};
use arcane_core::scripting::ArcaneRuntime;
use deno_core::serde_json::{self, Value, json};

/// Run a game on its own thread and answer requests, as the dev loop does.
fn serve_game(rx: RequestReceiver, entry: Option<&'static str>) {
    thread::spawn(move || {
        let mut runtime = ArcaneRuntime::new();
        if let Some(entry) = entry {
            let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(entry);
            tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap()
                .block_on(runtime.execute_file(&path))
                .unwrap();
        }
        while let Ok((req, resp_tx)) = rx.recv() {
            let _ = resp_tx.send(dispatch::handle_request(&mut runtime, req));
        }
    });
}

const GAME: Option<&str> = Some("tests/fixtures/agent_game.ts");
/// A game that runs on `step` and draws frames.
const STEP_GAME: Option<&str> = Some("tests/fixtures/step_game.ts");

fn send(port: u16, method: &str, path: &str, body: &str) -> (u16, String) {
    let (status, _, body) = send_with(port, method, path, "", body);
    (status, body)
}

/// Send extra header lines too, each ending in CRLF. Returns (status, headers, body).
/// HTTP/1.0 keeps the response unchunked.
fn send_with(
    port: u16,
    method: &str,
    path: &str,
    headers: &str,
    body: &str,
) -> (u16, String, String) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    write!(
        stream,
        "{method} {path} HTTP/1.0\r\n{headers}Content-Length: {}\r\n\r\n{body}",
        body.len()
    )
    .unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).unwrap();
    let status = response.split(' ').nth(1).unwrap().parse().unwrap();
    let (headers, body) = response.split_once("\r\n\r\n").unwrap();
    (status, headers.to_lowercase(), body.to_string())
}

fn parse(body: &str) -> Value {
    serde_json::from_str(body).unwrap_or_else(|e| panic!("not JSON ({e}): {body}"))
}

struct Mcp(u16);

impl Mcp {
    fn start(entry: Option<&'static str>) -> Self {
        let (tx, rx) = inspector_channel();
        let (_, port) = mcp::start_mcp_server(0, tx);
        serve_game(rx, entry);
        Mcp(port.recv().unwrap())
    }

    fn rpc(&self, request: &str) -> Value {
        parse(&send(self.0, "POST", "/", request).1)
    }

    /// Call a tool and return (isError, text).
    fn call(&self, tool: &str, arguments: Value) -> (bool, String) {
        let request = json!({"jsonrpc": "2.0", "id": 7, "method": "tools/call",
            "params": {"name": tool, "arguments": arguments}});
        let response = self.rpc(&request.to_string());
        assert_eq!(response["id"], 7);
        let result = &response["result"];
        let text = result["content"][0]["text"].as_str().unwrap().to_string();
        (result["isError"].as_bool().unwrap_or(false), text)
    }

    fn ok(&self, tool: &str, arguments: Value) -> Value {
        let (is_error, text) = self.call(tool, arguments);
        assert!(!is_error, "{tool} failed: {text}");
        parse(&text)
    }

    fn err(&self, tool: &str, arguments: Value) -> String {
        let (is_error, text) = self.call(tool, arguments);
        assert!(is_error, "{tool} should fail: {text}");
        parse(&text)["error"].as_str().unwrap().to_string()
    }
}

struct Http(u16);

impl Http {
    fn start(entry: Option<&'static str>) -> Self {
        let (tx, rx) = inspector_channel();
        let (_, port) = inspector::start_inspector(0, tx);
        serve_game(rx, entry);
        Http(port.recv().unwrap())
    }

    fn get(&self, path: &str) -> (u16, String) {
        send(self.0, "GET", path, "")
    }

    fn post(&self, path: &str, body: &str) -> (u16, Value) {
        let (status, body) = send(self.0, "POST", path, body);
        (status, parse(&body))
    }
}

/// Quotes, backslash, braces, newlines, tab, control, line separator, non-ASCII.
const AWKWARD: &str = "a \"q\" 'p' \\ } { \n\r\t \u{1} \u{2028} é 漢 🎮";

#[test]
fn mcp_simulates_with_name_and_args_without_committing() {
    let mcp = Mcp::start(GAME);
    let preview = mcp.ok("simulate_action", json!({"name": "say", "args": {"text": AWKWARD}, "paths": ["log"]}));
    assert_eq!(preview["status"], "simulated");
    assert_eq!(preview["view"]["log"], json!([AWKWARD]));
    assert_eq!(mcp.ok("get_state", json!({}))["count"], 0);

    let bare = mcp.ok("simulate_action", json!({"name": "nod", "paths": ["log"]}));
    assert_eq!(bare["view"]["log"], json!(["nods"]));
}

#[test]
fn mcp_executes_awkward_strings_unchanged() {
    let mcp = Mcp::start(GAME);
    let done = mcp.ok("execute_action", json!({"name": "say", "args": {"text": AWKWARD}, "paths": ["log"]}));
    assert_eq!(done["status"], "committed");
    assert_eq!(done["view"]["log"], json!([AWKWARD]));
}

#[test]
fn mcp_reads_top_level_fields_not_nested_ones() {
    let mcp = Mcp::start(GAME);
    let response = mcp.rpc(
        r#"{"jsonrpc":"2.0","method":"tools/call","params":{"arguments":{"args":{"name":"fail","id":99,"text":"hi"},"name":"label","paths":["log"]},"name":"execute_action"},"id":"abc"}"#,
    );
    assert_eq!(response["id"], "abc");
    let text = response["result"]["content"][0]["text"].as_str().unwrap();
    assert_eq!(parse(text)["view"]["log"], json!(["fail 99 hi"]));
}

#[test]
fn mcp_marks_action_failures_as_errors() {
    let mcp = Mcp::start(GAME);
    for tool in ["execute_action", "simulate_action"] {
        assert_eq!(mcp.err(tool, json!({"name": "nope \"x\""})), "Unknown action \"nope \\\"x\\\"\". Use say, nod, label, fail, breakState");
        let error = mcp.err(tool, json!({"name": "fail"}));
        assert!(error.ends_with("failed: bad \"target\"\nsecond line"), "{error}");
    }
}

#[test]
fn mcp_rejects_bad_arguments() {
    let mcp = Mcp::start(GAME);
    for tool in ["execute_action", "simulate_action"] {
        for arguments in [
            json!({}),
            json!({"name": 3}),
            json!({"name": "say", "args": "text"}),
            json!({"name": "say", "args": [1]}),
            json!({"name": "say", "payload": {"text": "hi"}}),
        ] {
            mcp.err(tool, arguments);
        }
    }
    mcp.err("inspect_scene", json!({}));
    assert_eq!(mcp.ok("get_state", json!({}))["count"], 0);
}

#[test]
fn mcp_answers_unparsable_requests_with_parse_error() {
    let mcp = Mcp::start(GAME);
    let response = mcp.rpc(r#"{"jsonrpc":"2.0","method":"ping","id":1"#);
    assert_eq!(response["error"]["code"], -32700);
}

#[test]
fn thrown_errors_reach_the_client_with_their_cause() {
    let mcp = Mcp::start(GAME);
    // The game changes, and then nobody can look at it. So the answer to this call is an error too
    mcp.call("execute_action", json!({"name": "breakState"}));
    for tool in ["get_state", "capture_snapshot"] {
        let error = mcp.err(tool, json!({}));
        assert!(error.contains("The world \"broke\"\non two lines"), "{tool}: {error}");
    }
    let (is_error, text) = mcp.call("describe_state", json!({}));
    assert!(is_error);
    assert!(text.contains("The world \\\"broke\\\""), "{text}");
}

#[test]
fn a_game_without_an_agent_is_an_error() {
    let mcp = Mcp::start(None);
    for tool in ["get_state", "describe_state", "list_actions", "rewind", "capture_snapshot"] {
        assert!(mcp.err(tool, json!({})).starts_with("No agent registered"), "{tool}");
    }
}

#[test]
fn inspect_passes_the_path_through_and_reports_missing_values_as_null() {
    let mcp = Mcp::start(GAME);
    assert_eq!(mcp.ok("inspect_scene", json!({"path": "names.it's"})), json!(1));
    assert_eq!(mcp.ok("inspect_scene", json!({"path": "a\n'b"})), Value::Null);
    let (_, text) = mcp.call("describe_state", json!({"verbosity": "x'\ny"}));
    assert_eq!(text, "count=0 verbosity=x'\ny");
}

#[test]
fn http_simulate_and_action_take_the_same_body() {
    let http = Http::start(GAME);
    let body = json!({"name": "say", "args": {"text": AWKWARD}, "paths": ["log"]}).to_string();

    let (status, preview) = http.post("/simulate", &body);
    assert_eq!(status, 200);
    assert_eq!(preview["view"]["log"], json!([AWKWARD]));
    assert_eq!(parse(&http.get("/state").1)["count"], 0);

    let (status, done) = http.post("/action", &body);
    assert_eq!(status, 200);
    assert_eq!(done["view"]["log"], json!([AWKWARD]));
}

#[test]
fn http_failures_have_error_statuses_and_json_bodies() {
    let http = Http::start(GAME);
    for path in ["/action", "/simulate"] {
        let (status, body) = http.post(path, r#"{"name":"fail"}"#);
        assert_eq!(status, 422);
        assert_eq!(body["ok"], false);

        for bad in ["", "{", "[]", r#"{"args":{}}"#, r#"{"name":"say","payload":{}}"#] {
            let (status, body) = http.post(path, bad);
            assert_eq!(status, 400, "{path} {bad}");
            assert!(body["error"].is_string());
        }
    }
    let (status, body) = http.post("/nope\"\\", "");
    assert_eq!(status, 404);
    assert!(body["error"].as_str().unwrap().ends_with("/nope\"\\"));
}

#[test]
fn http_snapshot_and_rewind() {
    let http = Http::start(GAME);
    http.post("/action", r#"{"name":"nod"}"#);

    let (status, snapshot) = http.get("/snapshot");
    assert_eq!(status, 200);
    assert_eq!(parse(&snapshot)["state"]["count"], 1);
    assert_eq!(http.get("/history").0, 404);

    // Rewind only restores the initial state, so it cannot honour a step count.
    assert_eq!(http.post("/rewind", r#"{"steps":1}"#).0, 400);
    assert_eq!(parse(&http.get("/state").1)["count"], 1);
    let (status, state) = http.post("/rewind", "");
    assert_eq!(status, 200);
    assert_eq!(state["count"], 0);
}

#[test]
fn a_stale_action_is_told_apart_from_an_illegal_one() {
    let walk = |direction: &str, tick: u64| json!({"name": "walk", "args": {"direction": direction}, "tick": tick});

    let http = Http::start(STEP_GAME);
    let tick = parse(&http.get("/observe").1)["tick"].as_u64().unwrap();
    assert_eq!(tick, 0);
    assert_eq!(http.post("/action", &walk("right", tick).to_string()).0, 200);
    for path in ["/action", "/simulate"] {
        // Left is legal now, so only the tick can refuse it
        let (status, body) = http.post(path, &walk("left", tick).to_string());
        assert_eq!((status, &body["status"], &body["code"], &body["tick"]), (409, &json!("rejected"), &json!("stale"), &json!(1)));
    }
    assert_eq!(parse(&http.get("/state/hero.x").1), 1);
    assert_eq!(http.post("/action", &walk("left", 1).to_string()).0, 200);
    let (status, body) = http.post("/action", &walk("left", 2).to_string());
    assert_eq!((status, &body["code"], &body["error"]), (422, &json!("unavailable"), &json!("There is a wall")));

    let mcp = Mcp::start(STEP_GAME);
    mcp.ok("execute_action", walk("right", 0));
    assert!(mcp.err("execute_action", walk("right", 0)).starts_with("Stale: this was meant for tick 0, but the game is at tick 1"));
}

#[test]
fn legal_actions_come_with_the_tick_they_hold_for() {
    let listed = Mcp::start(STEP_GAME).ok("list_actions", json!({}));
    assert_eq!(listed, parse(&Http::start(STEP_GAME).get("/actions").1));
    assert_eq!(listed["tick"], 0);
    assert_eq!(
        listed["actions"][0]["choices"],
        json!([
            {"args": {"direction": "right"}, "available": true},
            {"args": {"direction": "left"}, "available": false, "reason": "There is a wall"},
        ])
    );
}

#[test]
fn frames_play_without_a_window_and_a_picture_is_refused_before_they_do() {
    let steps = json!([{"keys": ["d"], "frames": 2}, {"frames": 1}]);
    let http = Http::start(STEP_GAME);
    let mcp = Mcp::start(STEP_GAME);

    let (status, body) = http.post("/play", &json!({"steps": steps, "capture": true}).to_string());
    assert_eq!((status, &body["code"]), (501, &json!("unsupported")));
    let (status, body) = http.get("/capture");
    assert_eq!((status, &parse(&body)["code"]), (501, &json!("unsupported")));
    assert!(mcp.err("play_frames", json!({"steps": steps, "capture": true})).contains("without a window"));
    assert!(mcp.err("capture_frame", json!({})).contains("without a window"));
    for observed in [parse(&http.get("/observe").1), mcp.ok("observe", json!({}))] {
        assert_eq!((&observed["frame"], &observed["tick"], &observed["lastHeld"]), (&json!(0), &json!(0), &Value::Null));
    }

    let over_http = http.post("/play", &json!({"steps": steps}).to_string());
    let played = mcp.ok("play_frames", json!({"steps": steps}));
    assert_eq!(over_http, (200, played.clone()));
    let frames: Vec<_> = played["frames"].as_array().unwrap().iter()
        .map(|f| (f["tick"].as_u64().unwrap(), f["input"]["keysDown"].clone(), f["probes"]["x"].clone()))
        .collect();
    assert_eq!(frames, [(1, json!(["d"]), json!(1)), (2, json!(["d"]), json!(2)), (2, json!([]), json!(2))]);
    assert_eq!(played["lastHeld"], json!({"frame": 2, "keys": ["d"]}));
}

#[test]
fn malformed_observations_and_plays_are_bad_requests() {
    let http = Http::start(STEP_GAME);
    for (path, body) in [
        ("/observe", r#"{"paths":"hero"}"#), ("/observe", r#"{"probes":["speed"]}"#), ("/observe", "["),
        ("/play", ""), ("/play", "{}"), ("/play", "[]"), ("/play", r#"{"steps":[{"frames":1.5}]}"#),
        ("/play", r#"{"steps":[{"frames":1}],"capture":"yes"}"#), ("/action", r#"{"name":"walk","tick":"1"}"#),
    ] {
        let (status, answer) = http.post(path, body);
        assert_eq!((status, &answer["code"]), (400, &json!("bad-request")), "{path} {body}");
    }
    assert_eq!(parse(&http.get("/observe").1)["frame"], 0);
}

#[test]
fn the_typescript_list_of_tools_is_the_one_that_the_server_has() {
    let mcp = Mcp::start(STEP_GAME);
    let served = mcp.rpc(r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#)["result"]["tools"].clone();
    let listed = mcp.ok("get_state", json!({"path": "tools"}));
    assert_eq!(served.as_array().unwrap().len(), listed.as_array().unwrap().len());
    for (served, listed) in served.as_array().unwrap().iter().zip(listed.as_array().unwrap()) {
        assert_eq!(served, listed);
    }
}

/// A mutating request to each server: (port, path, body).
fn both_servers() -> [(u16, &'static str, &'static str); 2] {
    [
        (Http::start(GAME).0, "/action", r#"{"name":"nod"}"#),
        (
            Mcp::start(GAME).0,
            "/",
            r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"execute_action","arguments":{"name":"nod"}}}"#,
        ),
    ]
}

#[test]
fn servers_listen_on_loopback_only() {
    for (port, _, _) in both_servers() {
        // Linux routes all of 127/8 to this machine, so a wildcard bind answers here too.
        let other = ([127, 0, 0, 2], port).into();
        assert!(TcpStream::connect_timeout(&other, Duration::from_secs(1)).is_err());
    }
}

#[test]
fn servers_refuse_foreign_origins_and_hosts() {
    for (port, path, body) in both_servers() {
        for header in [
            "Origin: https://example.com",
            "Origin: null",
            "Origin: http://localhost.example.com",
            "Origin: http://127.0.0.1.example.com:80",
            "Origin: http://192.168.1.20:8080",
            "Host: example.com",
            "Host: rebound.example.com:4321",
            "Host: 192.168.1.20:4321",
        ] {
            let (status, headers, _) =
                send_with(port, "POST", path, &format!("{header}\r\n"), body);
            assert_eq!(status, 403, "{header}");
            assert!(!headers.contains("access-control-"), "{headers}");
        }
        let (status, headers, _) =
            send_with(port, "OPTIONS", path, "Origin: https://example.com\r\n", "");
        assert_eq!(status, 403);
        assert!(!headers.contains("access-control-"), "{headers}");
    }
}

#[test]
fn servers_answer_loopback_clients() {
    for (port, path, body) in both_servers() {
        for header in [
            "Host: localhost:4321",
            "Host: LOCALHOST",
            "Host: 127.0.0.1:4321",
            "Host: [::1]:4321",
            "Host: localhost\r\nOrigin: http://localhost:5173",
        ] {
            let (status, headers, response) =
                send_with(port, "POST", path, &format!("{header}\r\n"), body);
            assert_eq!(status, 200, "{header}: {response}");
            assert!(!headers.contains("access-control-"), "{headers}");
        }
    }
}
