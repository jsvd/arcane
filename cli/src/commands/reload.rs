//! The running game and its code. New code is tried in a second isolate with a bridge of its own, while the
//! old game waits. It takes over only if it loads, accepts the world of the old game and plays a frame.
//! Otherwise nothing has happened to the old game. See docs/testing-hot-reload.md.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::{Duration, Instant};

use anyhow::Result;
use arcane_core::agent::{InspectorResponse, ReloadParams};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::{ArcaneRuntime, Sources, Watchdog};
use serde_json::{json, Value};

use super::{create_import_map, start, type_check};

pub type Bridge = Rc<RefCell<RenderBridgeState>>;

/// How long a script may run before it counts as hung.
#[derive(Clone, Copy)]
pub struct Limits {
    pub frame: Duration,
    /// Loading the code and its first frame, which often sets the game up.
    pub load: Duration,
    /// How long refused code may still change. Many editors empty a file before they write it.
    pub settle: Duration,
}

const LIMITS: Limits =
    Limits { frame: Duration::from_secs(2), load: Duration::from_secs(10), settle: Duration::from_millis(100) };

/// How often code is tried whose files change meanwhile. A file that is being saved can be read half-written.
const TRIES: u32 = 3;

const FRAME: &str = "globalThis.__frameCallback?.()";
const HOW_TO_RESET: &str =
    "To start a new game instead, call hot_reload with {\"state\":\"reset\"} or restart arcane dev";

pub struct Session {
    entry: PathBuf,
    /// From the command. New code gets the same.
    options: Vec<(String, String)>,
    type_check: bool,
    pub limits: Limits,
    pub runtime: ArcaneRuntime,
    pub bridge: Bridge,
    pub watchdog: Watchdog,
    /// The code that runs. The first one is 1, and every attempt to load other code gets the next number.
    pub revision: u64,
    tried: u64,
    refused: Option<Refused>,
}

/// New code that did not take over.
#[derive(Clone)]
struct Refused {
    revision: u64,
    reason: String,
    /// What was read. `None` if nothing can tell whether another attempt would end the same.
    sources: Option<Sources>,
}

/// New code that passed its trial.
struct Accepted {
    runtime: ArcaneRuntime,
    bridge: Bridge,
    /// Why the game starts over, or `None` if it goes on.
    reset: Option<String>,
}

fn create_runtime(entry: &Path, bridge: &Bridge) -> Result<ArcaneRuntime> {
    let folder = entry.parent().unwrap_or(Path::new("."));
    Ok(ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), create_import_map(folder)?))
}

fn execute(runtime: &mut ArcaneRuntime, entry: &Path) -> Result<()> {
    let tokio = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
    tokio.block_on(runtime.execute_file(entry))
}

impl Session {
    /// Load a game for the first time. Without older code to fall back on, an error is returned.
    pub fn start(entry: PathBuf, options: Vec<(String, String)>, type_check: bool) -> Result<Self> {
        if type_check {
            type_check::check_types(&[&entry])?;
        }
        let folder = entry.parent().unwrap_or(Path::new(".")).to_path_buf();
        let bridge = Rc::new(RefCell::new(RenderBridgeState::new(folder)));
        let mut runtime = create_runtime(&entry, &bridge)?;
        start::give(&mut runtime, &options)?;
        execute(&mut runtime, &entry)?;
        start::check(&mut runtime, &options)?;
        Ok(Self {
            entry, options, type_check, limits: LIMITS, runtime, bridge, watchdog: Watchdog::start(), revision: 1, tried: 1, refused: None,
        })
    }

    /// Run one frame of the game. Returns whether it hung and was stopped. Then it has drawn nothing.
    pub fn play_frame(&mut self, limit: Duration) -> (Result<()>, bool) {
        self.watchdog.run(limit, &mut self.runtime, |runtime| runtime.execute_script("<frame>", FRAME))
    }

    /// Load the code as it is on disk now. The watcher and agents both call this, so code that was tried
    /// before is not tried again. The answer has the status `reloaded` if the bridge has a new frame.
    pub fn reload(&mut self, params: &ReloadParams) -> InspectorResponse {
        let revision = self.revision;
        if params.revision.is_some_and(|wanted| wanted != revision) {
            let wanted = params.revision.unwrap_or_default();
            let error = format!(
                "Stale: this was meant for revision {wanted}, but the game runs revision {revision}. Nothing was done"
            );
            return answer(409, json!({ "code": "stale", "revision": revision, "error": error }));
        }
        if !params.reset {
            if self.runtime.sources().unchanged() {
                self.refused = None;
                return answer(200, json!({ "status": "unchanged", "revision": revision }));
            }
            if let Some(refused) = self.refused.as_ref().filter(|r| r.sources.as_ref().is_some_and(Sources::unchanged)) {
                return refused.answer(revision);
            }
        }

        let start = Instant::now();
        self.tried += 1;
        match self.try_settled_code(params.reset) {
            Ok(Accepted { runtime, bridge, reset }) => {
                self.runtime.replace_with(runtime);
                for error in bridge.borrow_mut().accept() {
                    eprintln!("[hot-reload] {error}");
                }
                self.bridge = bridge;
                self.revision = self.tried;
                self.refused = None;
                let ms = start.elapsed().as_millis() as u64;
                let tick = self.tick();
                let mut body = json!({
                    "status": "reloaded", "revision": self.revision, "tick": tick, "ms": ms,
                    "state": if reset.is_some() { "reset" } else { "kept" },
                });
                let how = match reset {
                    Some(reason) => {
                        let how = format!("A new game started, because {reason}");
                        body["reason"] = reason.into();
                        how
                    }
                    None => format!("The game goes on at tick {tick}"),
                };
                eprintln!("[hot-reload] Revision {} runs after {ms} ms. {how}", self.revision);
                answer(200, body)
            }
            Err((reason, sources)) => {
                let refused = Refused { revision: self.tried, reason: without_colors(&reason), sources };
                eprintln!(
                    "[hot-reload] Revision {} was refused. Revision {revision} goes on.\n{reason}",
                    self.tried
                );
                self.refused.insert(refused).answer(revision)
            }
        }
    }

    /// Try the code on disk, and again if it is not what is there afterwards.
    fn try_settled_code(&mut self, reset: bool) -> Result<Accepted, (String, Option<Sources>)> {
        for _ in 0..TRIES {
            let before = self.runtime.sources().read_again();
            let result = self.try_code(reset);
            // The type check reports no sources, and new code can load files that the old one did not.
            let read = match &result {
                Ok(accepted) => Some(accepted.runtime.sources()),
                Err((_, sources)) => sources.clone(),
            };
            let unchanged = || before.unchanged() && read.as_ref().is_none_or(Sources::unchanged);
            let end = Instant::now() + self.limits.settle;
            while result.is_err() && unchanged() && Instant::now() < end {
                std::thread::sleep(Duration::from_millis(5));
            }
            if unchanged() {
                return result;
            }
        }
        Err((format!("The files changed while they were read, {TRIES} times in a row. Save again or call hot_reload"), None))
    }

    /// Try the code on disk without touching the running game.
    fn try_code(&mut self, reset: bool) -> Result<Accepted, (String, Option<Sources>)> {
        if self.type_check {
            // It also checks files that the game does not load, so the sources do not tell whether to try again.
            type_check::check_types(&[&self.entry]).map_err(|error| (format!("{error:#}"), None))?;
        }
        // Nothing was read yet, so the same code is tried again once the reason is gone.
        let kept = if reset { Err("it was asked to".to_string()) } else {
            self.keep_world().map_err(|reason| (format!("{reason}. {HOW_TO_RESET}"), None))?
        };
        let had_frames = has_frames(&mut self.runtime);

        let bridge: Bridge = Rc::new(RefCell::new(self.bridge.borrow().trial()));
        let mut runtime = create_runtime(&self.entry, &bridge).map_err(|error| (format!("{error:#}"), None))?;
        let (result, stopped) = self.watchdog.run(self.limits.load, &mut runtime, |runtime| {
            start::give(runtime, &self.options).map_err(|error| format!("{error:#}"))?;
            execute(runtime, &self.entry).map_err(|error| format!("{error:#}"))?;
            if had_frames && !has_frames(runtime) {
                return Err("The new code never calls onFrame(), so it would show nothing".into());
            }
            if let Ok(kept) = &kept {
                // Some games set themselves up in the first frame, and would do so over the kept world.
                play(runtime, "globalThis.__frameCallback?.(undefined, true)")?;
                restore(runtime, kept).map_err(|reason| format!("{reason}. {HOW_TO_RESET}"))?;
            }
            play(runtime, FRAME)
        });
        let sources = Some(runtime.sources());
        if stopped {
            let limit = self.limits.load.as_secs_f32();
            return Err((format!("The new code did not load and play its first frame within {limit} s"), sources));
        }
        match result {
            Ok(()) => Ok(Accepted { runtime, bridge, reset: kept.err() }),
            Err(reason) => Err((reason, sources)),
        }
    }

    /// The world of the running game as text, or why it has none that new code could go on from.
    /// The outer error says why the running game must not be replaced now.
    fn keep_world(&mut self) -> Result<Result<String, String>, String> {
        let script = r#"globalThis.__arcaneAgent?.keepWorld?.() ?? '{"error":"it registers no agent"}'"#;
        let (answer, stopped) =
            self.watchdog.run(self.limits.frame, &mut self.runtime, |runtime| ask(runtime, script));
        if stopped {
            return Ok(Err("its world could not be read in time".into()));
        }
        let answer = match answer {
            Ok(answer) => answer,
            Err(reason) => return Ok(Err(reason)),
        };
        if let Some(reason) = answer["refused"].as_str() {
            return Err(reason.to_string());
        }
        Ok(answer["kept"].as_str().map(str::to_string).ok_or_else(|| "its agent gave no world".into()))
    }

    /// Where the game is, or null without an agent.
    fn tick(&mut self) -> Value {
        ask(&mut self.runtime, "JSON.stringify(globalThis.__arcaneAgent?.observe?.({ probes: [] }) ?? {})")
            .map_or(Value::Null, |seen| seen["tick"].clone())
    }
}

impl Refused {
    fn answer(&self, live: u64) -> InspectorResponse {
        answer(422, json!({
            "status": "refused", "code": "refused", "revision": live, "refused": self.revision, "error": self.reason,
        }))
    }
}

fn answer(status: u16, body: Value) -> InspectorResponse {
    InspectorResponse { status, ..InspectorResponse::json(body.to_string()) }
}

/// Evaluate a script that gives a JSON object. A field `error` in it is an error.
fn ask(runtime: &mut ArcaneRuntime, script: &str) -> Result<Value, String> {
    let text = runtime.eval_to_string(script).map_err(|error| format!("{error:#}"))?;
    let value: Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
    match value["error"].as_str() {
        Some(error) => Err(error.to_string()),
        None => Ok(value),
    }
}

fn restore(runtime: &mut ArcaneRuntime, kept: &str) -> Result<(), String> {
    let kept = Value::from(kept); // Every JSON string is a JavaScript string
    ask(runtime, &format!(
        r#"globalThis.__arcaneAgent?.restoreWorld?.({kept}) ?? '{{"error":"The new code registers no agent, so it cannot go on from the kept world"}}'"#
    ))
    .map(|_| ())
}

fn play(runtime: &mut ArcaneRuntime, frame: &'static str) -> Result<(), String> {
    runtime.execute_script("<frame>", frame).map_err(|error| format!("The first frame failed: {error:#}"))
}

fn has_frames(runtime: &mut ArcaneRuntime) -> bool {
    runtime.eval_to_string("typeof globalThis.__frameCallback").is_ok_and(|kind| kind == "function")
}

/// Agents read the text of tsc, which has colors for the terminal.
fn without_colors(text: &str) -> String {
    let mut parts = text.split('\u{1b}');
    let mut plain = parts.next().unwrap_or_default().to_string();
    for part in parts {
        plain += part.split_once('m').map_or(part, |(_, rest)| rest);
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;
    use arcane_core::audio::AudioCommand;
    use arcane_core::renderer::Request;
    use std::fs;

    /// A turn-based game with an edited rule, a texture, a sound, a save and whatever `extra` adds.
    fn code(power: u32, extra: &str) -> String {
        let runtime = Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime").canonicalize().unwrap();
        let runtime = arcane_core::scripting::ModuleSpecifier::from_file_path(runtime).unwrap();
        format!(
            r#"
import {{ registerAgent }} from "{runtime}/agent/index.ts";
import {{ createFileStorage }} from "{runtime}/persistence/index.ts";
import {{ createSolidTexture, isKeyDown, loadTexture, loadSound, onFrame, playSound }} from "{runtime}/rendering/index.ts";
import {{ createWorld, defineGame, step }} from "{runtime}/sim/index.ts";
const game = defineGame({{
  id: "fight", revision: 1, turnBased: true,
  setup: () => ({{ hp: 100 }}),
  actions: {{
    hit: {{ description: "Get hit", run: (s) => ({{ ...s, hp: s.hp - {power} }}) }},
    hang: {{ description: "Never end", run: (s) => {{ for (;;) {{}} }} }},
  }},
}});
let world = createWorld(game, {{ seed: 1 }});
const commit = (result) => {{ world = result.world; }};
loadTexture("hero.png");
createSolidTexture("red", 255, 0, 0);
const sound = loadSound("hit.wav");
let music = false;
onFrame(() => {{
  if (!music) playSound(sound);
  music = true;
  if (isKeyDown("h")) for (;;) {{}}
}});
registerAgent({{ game, world: () => world, commit }});
{extra}"#
        )
    }

    struct Game {
        session: Session,
        folder: tempfile::TempDir,
    }

    impl Game {
        fn start(code: &str) -> Self {
            Self::start_with(code, vec![])
        }

        fn start_with(code: &str, options: Vec<(String, String)>) -> Self {
            let folder = tempfile::tempdir().unwrap();
            fs::write(folder.path().join("hit.wav"), "sound").unwrap();
            let entry = folder.path().join("game.ts");
            fs::write(&entry, code).unwrap();
            let mut session = Session::start(entry, options, false).unwrap();
            session.limits.load = Duration::from_secs(60); // Test machines can be slow
            let mut game = Self { session, folder };
            game.frame();
            game
        }

        /// Play a frame and take its output, as the window does.
        fn frame(&mut self) -> (Vec<Request>, Vec<AudioCommand>) {
            let (result, hung) = self.session.play_frame(Duration::from_secs(60));
            result.unwrap();
            assert!(!hung);
            self.take()
        }

        fn take(&mut self) -> (Vec<Request>, Vec<AudioCommand>) {
            let mut bridge = self.session.bridge.borrow_mut();
            (std::mem::take(&mut bridge.requests), std::mem::take(&mut bridge.audio))
        }

        fn eval(&mut self, script: &str) -> String {
            self.session.runtime.eval_to_string(script).unwrap()
        }

        fn hit(&mut self) {
            assert_eq!(self.eval("__arcaneAgent.executeAction('hit').ok"), "true");
        }

        fn hp(&mut self) -> String {
            self.eval("__arcaneAgent.getState().hp")
        }

        fn write(&self, code: &str) {
            fs::write(self.folder.path().join("game.ts"), code).unwrap();
        }

        fn reload(&mut self) -> (u16, Value) {
            self.reload_with(r#"{}"#)
        }

        fn reload_with(&mut self, params: &str) -> (u16, Value) {
            let response = self.session.reload(&ReloadParams::parse(params).unwrap());
            (response.status, serde_json::from_str(&response.body).unwrap())
        }

        fn save(&self, key: &str) -> Option<String> {
            fs::read_to_string(self.folder.path().join(format!(".arcane/saves/{key}.json"))).ok()
        }
    }

    #[test]
    fn changed_rules_go_on_from_the_same_tick() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        game.hit();
        game.write(&code(10, ""));
        let (status, body) = game.reload();
        assert_eq!((status, &body["status"], &body["state"]), (200, &json!("reloaded"), &json!("kept")));
        assert_eq!((&body["tick"], &body["revision"]), (&json!(2), &json!(2)));
        assert_eq!(game.hp(), "98");
        game.hit();
        assert_eq!(game.hp(), "88");
    }

    #[test]
    fn new_code_gets_what_the_command_gave() {
        let asks = "__arcaneStart.known.push('level'); globalThis.level = __arcaneStart.given.level;";
        let mut game = Game::start_with(&code(1, asks), vec![("level".into(), "3".into())]);
        assert_eq!(game.eval("level"), "3");
        game.write(&code(2, asks));
        assert_eq!(game.reload().0, 200);
        assert_eq!(game.eval("level"), "3");
        // An edit that no longer asks is no reason to refuse it
        game.write(&code(3, ""));
        assert_eq!(game.reload().0, 200);
    }

    #[test]
    fn refused_code_leaves_the_running_game_alone() {
        let mut game = Game::start(&code(1, "globalThis.touched = 'by the game';"));
        game.hit();
        fs::create_dir_all(game.folder.path().join(".arcane/saves")).unwrap();
        fs::write(game.folder.path().join(".arcane/saves/slot.json"), "the player's save").unwrap();
        let bad = [
            ("let = ;", "Parse error"),
            ("createFileStorage().write('slot', 'spoiled'); throw new Error('no such boss');", "no such boss"),
            ("createFileStorage().remove('slot'); onFrame(() => { throw new Error('no such font'); });", "no such font"),
            ("import './missing.ts';", "missing.ts"),
            ("delete globalThis.__frameCallback;", "never calls onFrame"),
            ("registerAgent({ name: 'v', probes: {} });", "does not run on step"),
            ("registerAgent({ game, world: () => world, commit, saves: { version: 2 } });", "No migration from version 1 to 2"),
        ];
        for (i, (extra, reason)) in bad.into_iter().enumerate() {
            game.write(&code(1, extra));
            let (status, body) = game.reload();
            assert_eq!((status, &body["status"]), (422, &json!("refused")), "{extra}");
            assert!(body["error"].as_str().unwrap().contains(reason), "{body}");
            assert_eq!((&body["revision"], &body["refused"]), (&json!(1), &json!(i + 2)));
            // Variables outside the world are still there too: this is the same isolate.
            assert_eq!(game.eval("touched"), "by the game");
            assert_eq!(game.hp(), "99");
            let (requests, audio) = game.frame();
            assert!(requests.is_empty() && audio.is_empty(), "{extra}");
            assert_eq!(game.save("slot").unwrap(), "the player's save", "{extra}");
        }
        game.write(&code(5, ""));
        assert_eq!(game.reload().1["status"], "reloaded");
        game.hit();
        assert_eq!(game.hp(), "94");
    }

    #[test]
    fn saves_of_accepted_code_are_written_once_it_runs() {
        let mut game = Game::start(&code(1, ""));
        game.write(&code(1, "const s = createFileStorage(); s.write('slot', 'new'); globalThis.seen = s.read('slot') + s.list();"));
        assert_eq!(game.reload().0, 200);
        assert_eq!(game.eval("seen"), "newslot");
        assert_eq!(game.save("slot").unwrap(), "new");
    }

    #[test]
    fn new_code_that_never_ends_is_stopped() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        game.session.limits.load = Duration::from_secs(5);
        for extra in ["for (;;) {}", "onFrame(() => { for (;;) {} });"] {
            game.write(&code(1, extra));
            let (status, body) = game.reload();
            assert_eq!(status, 422);
            assert!(body["error"].as_str().unwrap().contains("within 5 s"), "{body}");
            assert_eq!(game.hp(), "99");
            game.frame();
        }
    }

    #[test]
    fn a_hung_game_goes_on_from_its_last_tick_in_new_code() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        game.session.bridge.borrow_mut().input.keys_down = vec!["h".into()];
        assert!(game.session.play_frame(Duration::from_millis(200)).1);
        // In a rule, which leaves the engine believing that a rule runs
        let script = "__arcaneAgent.executeAction('hang')";
        assert!(game.session.watchdog.run(Duration::from_millis(200), &mut game.session.runtime, |rt| rt.eval_to_string(script)).1);
        game.write(&code(7, ""));
        let (_, body) = game.reload();
        assert_eq!((&body["state"], &body["tick"]), (&json!("kept"), &json!(1)), "{body}");
        game.hit();
        assert_eq!(game.hp(), "92");
    }

    #[test]
    fn a_frame_after_a_hung_rule_can_use_the_keyboard_again() {
        let mut game = Game::start(&code(1, ""));
        let script = "__arcaneAgent.executeAction('hang')";
        assert!(game.session.watchdog.run(Duration::from_millis(200), &mut game.session.runtime, |rt| rt.eval_to_string(script)).1);
        game.frame();
    }

    #[test]
    fn code_is_tried_once_however_many_ask() {
        let mut game = Game::start(&code(1, ""));
        assert_eq!(game.reload().1, json!({ "status": "unchanged", "revision": 1 }));
        game.write(&code(1, "throw new Error('once');"));
        let first = game.reload();
        assert_eq!(game.reload(), first);
        assert_eq!(first.1["refused"], 2);
        // The repaired code, and then a second request for the same edit
        game.write(&code(2, ""));
        assert_eq!(game.reload().1["revision"], 3);
        assert_eq!(game.reload().1, json!({ "status": "unchanged", "revision": 3 }));
        // Back to code that runs already: the refusal is over
        game.write(&code(2, "throw 1;"));
        assert_eq!(game.reload().0, 422);
        game.write(&code(2, ""));
        assert_eq!(game.reload().1["status"], "unchanged");
    }

    #[test]
    fn a_half_written_file_is_read_again() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        // The first half was saved, and its trial lasts until the rest is on disk too.
        game.write(&code(1, "while (!createFileStorage().read('written')) {} throw new Error('half');"));
        let folder = game.folder.path().to_path_buf();
        let writer = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            fs::write(folder.join("game.ts"), code(10, "")).unwrap();
            fs::create_dir_all(folder.join(".arcane/saves")).unwrap();
            fs::write(folder.join(".arcane/saves/written.json"), "yes").unwrap();
        });
        let (status, body) = game.reload();
        writer.join().unwrap();
        assert_eq!((status, &body["status"], &body["revision"]), (200, &json!("reloaded"), &json!(2)), "{body}");
        game.hit();
        assert_eq!(game.hp(), "89");
    }

    #[test]
    fn a_file_that_an_editor_empties_first_is_not_refused() {
        let mut game = Game::start(&code(1, ""));
        game.session.limits.settle = Duration::from_secs(60); // It goes on as soon as the file changes
        game.write("");
        let file = game.folder.path().join("game.ts");
        let writer = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            fs::write(file, code(10, "")).unwrap();
        });
        let (status, body) = game.reload();
        writer.join().unwrap();
        assert_eq!((status, &body["status"], &body["revision"]), (200, &json!("reloaded"), &json!(2)), "{body}");
    }

    #[test]
    fn files_that_never_settle_are_given_up() {
        let mut game = Game::start(&code(1, ""));
        let folder = game.folder.path().to_path_buf();
        fs::create_dir_all(folder.join(".arcane/saves")).unwrap();
        // Renamed into place, because a paused writer could leave an empty file, which is a settled one
        let replace = move |name: &str, text: &str| {
            fs::write(folder.join("next"), text).unwrap();
            fs::rename(folder.join("next"), folder.join(name)).unwrap();
        };
        // Each trial lasts until its file was replaced, however slow the machine is
        let wait = "const saves = createFileStorage(), first = Number(saves.read('n')); while (Number(saves.read('n')) < first + 2) {}";
        let write = move |i: u32| {
            replace("game.ts", &code(2, &format!("{wait} // {i}")));
            replace(".arcane/saves/n.json", &i.to_string());
        };
        write(1);
        let (stop, stopped) = std::sync::mpsc::channel::<()>();
        let writer = std::thread::spawn(move || {
            for i in 2.. {
                write(i);
                if stopped.recv_timeout(Duration::from_millis(2)).is_ok() {
                    break;
                }
            }
        });
        let (status, body) = game.reload();
        stop.send(()).unwrap();
        writer.join().unwrap();
        assert_eq!((status, &body["revision"]), (422, &json!(1)), "{body}");
        assert!(body["error"].as_str().unwrap().contains("changed while they were read"), "{body}");
        game.write(&code(2, ""));
        assert_eq!(game.reload().1["status"], "reloaded");
    }

    #[test]
    fn a_request_for_another_revision_is_stale() {
        let mut game = Game::start(&code(1, ""));
        game.write(&code(2, ""));
        assert_eq!(game.reload_with(r#"{"revision":1}"#).0, 200);
        game.hit();
        game.write(&code(3, ""));
        let (status, body) = game.reload_with(r#"{"revision":1,"state":"reset"}"#);
        assert_eq!((status, &body["code"], &body["revision"]), (409, &json!("stale"), &json!(2)));
        assert_eq!(game.hp(), "98");
    }

    #[test]
    fn a_new_game_starts_only_on_request_or_without_a_world_to_keep() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        let (_, body) = game.reload_with(r#"{"state":"reset"}"#);
        assert_eq!((&body["state"], &body["reason"], &body["tick"]), (&json!("reset"), &json!("it was asked to"), &json!(0)));
        assert_eq!(game.hp(), "100");

        let variables = "let v = 1; registerAgent({ name: 'v', probes: { v: () => v } });";
        let mut game = Game::start(&code(1, variables));
        game.write(&code(2, variables));
        let (_, body) = game.reload();
        assert_eq!(body["state"], "reset");
        assert!(body["reason"].as_str().unwrap().contains("does not run on step"), "{body}");
    }

    #[test]
    fn a_branch_is_not_reloaded_and_the_same_edit_loads_once_it_is_gone() {
        let extra = "globalThis.branches = { branch: 'retreat' };\n\
            registerAgent({ game, world: () => world, commit, branches });";
        let mut game = Game::start(&code(1, extra));
        game.hit();
        game.write(&code(5, extra));
        for _ in 0..2 {
            let (status, answer) = game.reload();
            assert_eq!((status, answer["status"].as_str()), (422, Some("refused")));
            assert!(answer["error"].as_str().unwrap().contains("branch \"retreat\" is live"), "{answer}");
        }
        game.eval("String(branches.branch = null)");
        let (_, answer) = game.reload();
        assert_eq!((&answer["status"], &answer["state"], &answer["tick"]), (&json!("reloaded"), &json!("kept"), &json!(1)));
    }

    #[test]
    fn many_edits_bind_everything_once() {
        let mut game = Game::start(&code(1, ""));
        game.hit();
        for i in 1..=20 {
            game.write(&code(i, "globalThis.frames = 0; const f = __frameCallback; onFrame(() => { frames++; f(); });"));
            assert_eq!(game.reload().1["status"], "reloaded", "edit {i}");
            let (requests, audio) = game.take();
            // The image is kept on the GPU. The color is created again, and everything else is freed before.
            let [Request::Reload { keep }, Request::Texture { id, .. }] = &requests[..] else { panic!("{requests:?}") };
            assert_eq!(keep.len(), 1);
            assert!(!keep.contains(id));
            let [AudioCommand::Reset, AudioCommand::LoadSound { id, .. }, AudioCommand::PlaySound { sound_id, .. }] = &audio[..] else {
                panic!("{} commands of audio", audio.len());
            };
            assert_eq!((id, sound_id), (&1, &1));
            let before: u32 = game.eval("frames").parse().unwrap();
            let (requests, audio) = game.frame();
            assert!(requests.is_empty() && audio.is_empty());
            assert_eq!(game.eval("frames"), (before + 1).to_string());
            assert_eq!(game.session.tick(), 1);
        }
    }

    #[test]
    fn colors_of_the_terminal_are_removed() {
        assert_eq!(without_colors("\u{1b}[96ma.ts\u{1b}[0m:\u{1b}[93m1\u{1b}[0m - error m"), "a.ts:1 - error m");
    }
}
