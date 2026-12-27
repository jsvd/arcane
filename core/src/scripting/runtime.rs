use std::cell::RefCell;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use anyhow::Context;
use deno_core::JsRuntime;
use deno_core::ModuleSpecifier;
use deno_core::OpState;
use deno_core::RuntimeOptions;
use deno_error::JsErrorBox;

use super::{ImportMap, Sources, TsModuleLoader};

/// Wraps a `deno_core::JsRuntime` configured with our TypeScript module loader.
pub struct ArcaneRuntime {
    runtime: JsRuntime,
    sources: Rc<RefCell<Sources>>,
}

/// Newtype to store eval results in OpState.
struct AgentEvalResult(String);

/// Paths in a script are relative to this folder: the one of its entry file.
pub(super) struct BaseDir {
    path: PathBuf,
    /// The texts that the game asked for, as it named them.
    asked: BTreeSet<String>,
}

deno_core::extension!(
    arcane_ext,
    ops = [op_crypto_random_uuid, op_agent_store_eval_result, op_read_text],
);

/// The extensions that every runtime has, with or without a window.
pub(super) fn base_extensions() -> Vec<deno_core::Extension> {
    vec![arcane_ext::init()]
}

/// Set up what [`base_extensions`] needs, and say where the game is. See [`ImportMap::project`].
pub(super) fn prepare(runtime: &mut JsRuntime, base_dir: PathBuf, project: Option<String>) {
    {
        let state = runtime.op_state();
        let mut state = state.borrow_mut();
        state.put(BaseDir { path: base_dir, asked: BTreeSet::new() });
    }
    runtime
        .execute_script("<crypto_polyfill>", CRYPTO_POLYFILL)
        .expect("Failed to install crypto polyfill");
    if let Some(project) = project {
        let script = format!("globalThis.__arcaneProject = {};", deno_core::serde_json::Value::from(project));
        runtime.execute_script("<project>", script).expect("A URL is a string");
    }
}

/// Read a text file of the game, such as font metrics.
#[deno_core::op2]
#[string]
fn op_read_text(state: &mut OpState, #[string] path: &str) -> Result<String, JsErrorBox> {
    let base = state.borrow_mut::<BaseDir>();
    base.asked.insert(path.to_string());
    let path = base.path.join(path);
    std::fs::read_to_string(&path)
        .map_err(|e| JsErrorBox::generic(format!("cannot read {}: {e}", path.display())))
}

/// Polyfill for `crypto.randomUUID()` which deno_core's V8 doesn't provide.
#[deno_core::op2]
#[string]
fn op_crypto_random_uuid() -> String {
    generate_uuid()
}

/// Store a string value from JS into OpState for eval_to_string to read back.
#[deno_core::op2(fast)]
fn op_agent_store_eval_result(state: &mut OpState, #[string] value: &str) {
    // Replace any previous result
    if state.has::<AgentEvalResult>() {
        state.take::<AgentEvalResult>();
    }
    state.put(AgentEvalResult(value.to_string()));
}

/// Generate a v4 UUID string.
fn generate_uuid() -> String {
    let mut bytes = [0u8; 16];
    getrandom(&mut bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5],
        bytes[6], bytes[7],
        bytes[8], bytes[9],
        bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15],
    )
}

/// Fill buffer with random bytes using platform APIs.
fn getrandom(buf: &mut [u8]) {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut i = 0;
    while i < buf.len() {
        let s = RandomState::new();
        let mut h = s.build_hasher();
        h.write_u64(i as u64);
        let bytes = h.finish().to_le_bytes();
        let remaining = buf.len() - i;
        let copy_len = remaining.min(8);
        buf[i..i + copy_len].copy_from_slice(&bytes[..copy_len]);
        i += copy_len;
    }
}

const CRYPTO_POLYFILL: &str = r#"
if (typeof globalThis.crypto === "undefined") {
    globalThis.crypto = {};
}
if (typeof globalThis.crypto.randomUUID !== "function") {
    globalThis.crypto.randomUUID = () => Deno.core.ops.op_crypto_random_uuid();
}
"#;

impl ArcaneRuntime {
    /// Create a new runtime with the TypeScript module loader and polyfills.
    pub fn new() -> Self {
        Self::new_with_import_map(ImportMap::new(), PathBuf::from("."))
    }

    /// Create a new runtime with a custom import map for module resolution.
    /// Files that the game reads are relative to `base_dir`.
    pub fn new_with_import_map(import_map: ImportMap, base_dir: PathBuf) -> Self {
        Self::create(import_map, base_dir, base_extensions())
    }

    fn create(import_map: ImportMap, base_dir: PathBuf, extensions: Vec<deno_core::Extension>) -> Self {
        let project = import_map.project.clone();
        let loader = TsModuleLoader::with_import_map(import_map);
        let sources = loader.sources();
        let mut runtime = JsRuntime::new(RuntimeOptions {
            module_loader: Some(Rc::new(loader)),
            extensions,
            ..Default::default()
        });
        prepare(&mut runtime, base_dir, project);
        Self { runtime, sources }
    }

    /// The files that the game was loaded from.
    pub fn sources(&self) -> Sources {
        self.sources.borrow().clone()
    }

    /// The files that the game asked for until now, as it named them: images, sounds and texts.
    #[cfg(feature = "renderer")]
    pub fn files(&mut self) -> BTreeSet<String> {
        let state = self.runtime.op_state();
        let state = state.borrow();
        let mut files = state.borrow::<BaseDir>().asked.clone();
        if let Some(bridge) = state.try_borrow::<Rc<RefCell<super::render_ops::RenderBridgeState>>>() {
            files.extend(bridge.borrow().files.iter().cloned());
        }
        files
    }

    /// Stops scripts of this runtime from another thread.
    pub(super) fn stop_handle(&mut self) -> deno_core::v8::IsolateHandle {
        self.runtime.v8_isolate().thread_safe_handle()
    }

    /// Put a runtime that was created after this one in its place, and drop this one.
    ///
    /// Each thread has a stack of entered isolates. A new isolate is entered above the old one, and V8
    /// aborts when an isolate is dropped that is not on top. So `next` steps aside while the old one goes.
    pub fn replace_with(&mut self, mut next: ArcaneRuntime) {
        // SAFETY: `next` was created last, so it is the current isolate, and no script runs. After the exit
        // the old one is current, as its drop needs. Nothing uses `next` until it is entered again.
        unsafe { next.runtime.v8_isolate().exit() };
        drop(std::mem::replace(self, next));
        unsafe { self.runtime.v8_isolate().enter() };
    }

    /// Execute an inline script (not a module).
    pub fn execute_script(
        &mut self,
        name: &'static str,
        source: &'static str,
    ) -> anyhow::Result<()> {
        self.runtime
            .execute_script(name, source)
            .context("Script execution failed")?;
        Ok(())
    }

    /// Execute an inline script and return the v8 global handle.
    pub fn execute_script_global(
        &mut self,
        name: &'static str,
        source: &'static str,
    ) -> anyhow::Result<deno_core::v8::Global<deno_core::v8::Value>> {
        self.runtime
            .execute_script(name, source)
            .map_err(|e| anyhow::anyhow!("{e}"))
    }

    /// Load and evaluate a TypeScript/JavaScript file as an ES module.
    pub async fn execute_file(&mut self, path: &Path) -> anyhow::Result<()> {
        let specifier = ModuleSpecifier::from_file_path(path).map_err(|_| {
            anyhow::anyhow!("Cannot convert path to module specifier: {}", path.display())
        })?;

        let mod_id = self
            .runtime
            .load_main_es_module(&specifier)
            .await
            .context("Failed to load module")?;

        let result = self.runtime.mod_evaluate(mod_id);
        self.runtime
            .run_event_loop(Default::default())
            .await
            .context("Event loop error")?;
        result.await.context("Module evaluation failed")?;
        Ok(())
    }

    /// Create a runtime with the render bridge extension for `arcane dev`.
    #[cfg(feature = "renderer")]
    pub fn new_with_render_bridge(
        bridge: Rc<RefCell<super::render_ops::RenderBridgeState>>,
    ) -> Self {
        Self::new_with_render_bridge_and_import_map(bridge, ImportMap::new())
    }

    #[cfg(feature = "renderer")]
    pub fn new_with_render_bridge_and_import_map(
        bridge: Rc<RefCell<super::render_ops::RenderBridgeState>>,
        import_map: ImportMap,
    ) -> Self {
        let mut extensions = base_extensions();
        extensions.push(super::render_ops::render_ext::init());
        extensions.push(super::frame_ops::frame_ext::init());
        let base_dir = bridge.borrow().base_dir.clone();
        let rt = Self::create(import_map, base_dir, extensions);
        rt.runtime.op_state().borrow_mut().put(bridge);
        rt
    }

    /// Execute a non-static script string. Used for per-frame callbacks.
    pub fn execute_script_string(
        &mut self,
        name: &'static str,
        source: impl Into<String>,
    ) -> anyhow::Result<()> {
        let source: String = source.into();
        self.runtime
            .execute_script(name, deno_core::FastString::from(source))
            .context("Script execution failed")?;
        Ok(())
    }

    /// Evaluate a script and return the result as a string.
    /// Works in headless mode — used by agent protocol commands.
    pub fn eval_to_string(&mut self, source: &str) -> anyhow::Result<String> {
        // Wrap the expression: convert to string, then store via op
        let script = format!(
            "Deno.core.ops.op_agent_store_eval_result(String({}))",
            source
        );
        self.runtime
            .execute_script(
                "<agent_eval>",
                deno_core::FastString::from(script),
            )
            .context("Agent eval failed")?;

        // Read result from OpState
        let op_state = self.runtime.op_state();
        let result = op_state
            .borrow_mut()
            .take::<AgentEvalResult>()
            .0;
        Ok(result)
    }

    /// Access the inner JsRuntime for advanced operations.
    pub fn inner(&mut self) -> &mut JsRuntime {
        &mut self.runtime
    }
}
