//! `arcane understand`, `explain` and `impact` are views of the MCP tools of the same name. So ask the command
//! and a server about one game, and compare.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::thread;

use arcane_core::agent::{dispatch, inspector_channel, mcp};
use arcane_core::scripting::ArcaneRuntime;
use serde_json::{json, Value};

const ENCOUNTER: &str = "demos/roguelike/encounter-visual.ts";
/// Does not run on `step`.
const PLAIN: &str = "core/tests/fixtures/plain_game.ts";

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").canonicalize().unwrap()
}

/// Run the command. Returns what it printed, or its message if it failed.
fn arcane(entry: &str, words: &[&str]) -> Result<String, String> {
    let output = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .args(words)
        .args(["--entry", entry])
        .current_dir(root())
        .env("ARCANE_SKIP_TYPE_CHECK", "1")
        .output()
        .unwrap();
    let text = |bytes: Vec<u8>| String::from_utf8(bytes).unwrap();
    if output.status.success() { Ok(text(output.stdout)) } else { Err(text(output.stderr)) }
}

/// An MCP server with a game that stays loaded, as in `arcane dev`.
struct Server(u16);

impl Server {
    fn start(entry: &str) -> Self {
        let (tx, rx) = inspector_channel();
        let (_, port) = mcp::start_mcp_server(0, tx);
        let path = root().join(entry);
        thread::spawn(move || {
            let mut runtime = ArcaneRuntime::new();
            tokio::runtime::Builder::new_current_thread().build().unwrap().block_on(runtime.execute_file(&path)).unwrap();
            while let Ok((request, reply)) = rx.recv() {
                let _ = reply.send(dispatch::handle_request(&mut runtime, request));
            }
        });
        Server(port.recv().unwrap())
    }

    /// Call a tool. The body of a tool that failed is an error.
    fn call(&self, tool: &str, arguments: Value) -> Result<Value, Value> {
        let body = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": arguments}}).to_string();
        let mut stream = TcpStream::connect(("127.0.0.1", self.0)).unwrap();
        write!(stream, "POST / HTTP/1.0\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let response: Value = serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap();
        let result = &response["result"];
        let body = serde_json::from_str(result["content"][0]["text"].as_str().unwrap()).unwrap();
        if result["isError"] == true { Err(body) } else { Ok(body) }
    }
}

#[test]
fn the_command_and_the_server_give_the_same_answers() {
    let server = Server::start(ENCOUNTER);
    let before = server.call("observe", json!({})).unwrap();
    let questions: &[(&[&str], &str, Value, &str)] = &[
        (&["understand"], "understand", json!({}), "arcane.overview"),
        (&["understand", "--path", "game.player", "--path", "equipment", "--limit", "3"], "understand",
            json!({"paths": ["game.player", "equipment"], "limit": 3}), "arcane.overview"),
        (&["explain", "game.player.hp", "--writers"], "explain", json!({"field": "game.player.hp", "writers": true}), "arcane.writers"),
        (&["explain", "game.player.hp", "--run", "damage", "--tick", "6"], "explain",
            json!({"field": "game.player.hp", "run": "damage", "tick": 6}), "arcane.explanation"),
        (&["explain", "game.player.hp"], "explain", json!({"field": "game.player.hp"}), "arcane.explanation"),
        (&["impact", "event:damage", "--limit", "2"], "impact", json!({"target": "event:damage", "limit": 2}), "arcane.impact"),
        (&["impact", "equipment"], "impact", json!({"target": "equipment"}), "arcane.impact"),
    ];
    for (words, tool, arguments, format) in questions {
        let answer = server.call(tool, arguments.clone()).unwrap();
        assert_eq!((&answer["format"], &answer["version"]), (&json!(format), &json!(1)));
        let printed = arcane(ENCOUNTER, &[words, &["--json"][..]].concat()).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&printed).unwrap(), answer, "{words:?}");

        let mut short = arguments.clone();
        short["text"] = json!(true);
        let text = server.call(tool, short).unwrap()["text"].as_str().unwrap().to_string();
        assert_eq!(arcane(ENCOUNTER, words).unwrap(), format!("{text}\n"), "{words:?}");
    }
    assert_eq!(server.call("observe", json!({})).unwrap(), before);
}

#[test]
fn the_hit_of_the_encounter_is_found_in_its_rule() {
    // 20 HP less the skeleton's attack of 4, in the last turn of the damage route
    let printed = arcane(ENCOUNTER, &["explain", "game.player.hp", "--run", "damage", "--json"]).unwrap();
    let answer: Value = serde_json::from_str(&printed).unwrap();
    assert_eq!((&answer["tick"], &answer["from"], &answer["to"]), (&json!(6), &json!(20), &json!(16)));
    assert_eq!(answer["writes"][0]["by"], "system:enemies");
    assert!(answer["writes"][0]["causes"][0]["source"].as_str().unwrap().starts_with("demos/roguelike/encounter.ts:"));
}

#[test]
fn both_refuse_the_same_mistakes_with_the_same_words() {
    let server = Server::start(ENCOUNTER);
    let mistakes: &[(&[&str], &str, Value, &str)] = &[
        (&["impact", "combat.damage"], "impact", json!({"target": "combat.damage"}), "not-found"),
        (&["impact", "focus"], "impact", json!({"target": "focus"}), "ambiguous"),
        (&["impact", "damage", "--limit", "0"], "impact", json!({"target": "damage", "limit": 0}), "bad-request"),
        (&["explain", "game..hp"], "explain", json!({"field": "game..hp"}), "bad-request"),
        (&["explain", "game.player.hp", "--run", "flee"], "explain", json!({"field": "game.player.hp", "run": "flee"}), "bad-request"),
        (&["explain", "game.player.hp", "--writers", "--tick", "1"], "explain",
            json!({"field": "game.player.hp", "writers": true, "tick": 1}), "bad-request"),
    ];
    for (words, tool, arguments, code) in mistakes {
        let refused = server.call(tool, arguments.clone()).unwrap_err();
        assert_eq!(refused["code"], *code, "{refused}");
        let message = refused["error"].as_str().unwrap();
        assert!(arcane(ENCOUNTER, words).unwrap_err().contains(message), "{words:?}: {message}");
    }
    // The command line cannot say these
    for (tool, arguments) in [("impact", json!({})), ("impact", json!([])), ("explain", json!({"field": 7})), ("understand", json!({"depth": 1}))] {
        assert_eq!(server.call(tool, arguments).unwrap_err()["code"], "bad-request");
    }
}

#[test]
fn both_say_that_a_game_without_step_cannot_answer() {
    let server = Server::start(PLAIN);
    let questions: &[(&[&str], &str, Value)] = &[
        (&["understand"], "understand", json!({})),
        (&["explain", "hp"], "explain", json!({"field": "hp"})),
        (&["impact", "hp"], "impact", json!({"target": "hp"})),
    ];
    for (words, tool, arguments) in questions {
        let refused = server.call(tool, arguments.clone()).unwrap_err();
        assert_eq!(refused["code"], "unsupported");
        assert!(arcane(PLAIN, words).unwrap_err().contains(refused["error"].as_str().unwrap()));
    }
}

#[test]
fn a_reader_that_goes_away_ends_the_command_quietly() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .args(["call", PLAIN, "get_state", "get_state"])
        .current_dir(root())
        .env("ARCANE_SKIP_TYPE_CHECK", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    drop(child.stdout.take()); // As `| head` does once it has its lines
    let output = child.wait_with_output().unwrap();
    let errors = String::from_utf8(output.stderr).unwrap();
    assert!(!errors.contains("panicked"), "{errors}");
    assert_eq!(output.status.code(), Some(141), "{errors}");
}
