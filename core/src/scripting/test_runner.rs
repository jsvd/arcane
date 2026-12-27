use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Arc, Mutex};

use anyhow::Context;
use deno_core::JsRuntime;
use deno_core::OpState;
use deno_core::RuntimeOptions;

use super::runtime::{base_extensions, prepare};
use super::{ImportMap, TsModuleLoader};

/// Result of a single test case.
#[derive(Debug, Clone)]
pub struct TestResult {
    pub suite: String,
    pub name: String,
    pub passed: bool,
    pub error: Option<String>,
}

/// Summary of a test file run.
#[derive(Debug, Clone, Default)]
pub struct TestSummary {
    pub total: usize,
    pub passed: usize,
    pub failed: usize,
    pub results: Vec<TestResult>,
}

// Shared state between the op and the test runner.
struct TestRunnerState {
    summary: TestSummary,
    results: Vec<TestResult>,
}

/// Run a single `.test.ts` file in V8 and collect results.
pub fn run_test_file(path: &Path) -> anyhow::Result<TestSummary> {
    run_test_file_with_import_map(path, ImportMap::new())
}

/// Run a single `.test.ts` file in V8 with import map support.
pub fn run_test_file_with_import_map(path: &Path, import_map: ImportMap) -> anyhow::Result<TestSummary> {
    run(path, import_map, None, None)
}

/// What a test file does, as it happens.
pub enum TestProgress {
    Printed { text: String, is_error: bool },
    Done(anyhow::Result<TestSummary>),
}

/// Run test files, as many at once as there are processors. Returns the progress of each, in the order of `files`.
/// With a `name`, only the tests that have it in their name or that of their suite.
pub fn run_test_files(files: &[PathBuf], import_map: &ImportMap, name: Option<&str>) -> Vec<Receiver<TestProgress>> {
    // V8 wants to be started by a thread that the others descend from
    JsRuntime::init_platform(None);
    let (senders, progress): (Vec<_>, Vec<_>) = files.iter().map(|_| channel()).unzip();
    let queue = Arc::new(Mutex::new(files.to_vec().into_iter().zip(senders)));
    let workers = std::thread::available_parallelism().map_or(1, |cores| cores.get()).min(files.len());
    for _ in 0..workers {
        let (queue, import_map, name) = (queue.clone(), import_map.clone(), name.map(String::from));
        let work = move || loop {
            let Some((file, sender)) = queue.lock().unwrap().next() else { break };
            let result = run(&file, import_map.clone(), name.as_deref(), Some(sender.clone()));
            let _ = sender.send(TestProgress::Done(result));
        };
        // As much stack as a main thread has, for the compiler of TypeScript
        std::thread::Builder::new().stack_size(8 << 20).spawn(work).expect("cannot start a thread for tests");
    }
    progress
}

fn run(path: &Path, import_map: ImportMap, name: Option<&str>, listener: Option<Sender<TestProgress>>) -> anyhow::Result<TestSummary> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;

    rt.block_on(run_test_file_async(path, import_map, name, listener))
}

#[deno_core::op2(fast)]
fn op_report_test(
    state: &mut OpState,
    #[string] suite: &str,
    #[string] name: &str,
    passed: bool,
    #[string] error: &str,
) {
    let runner_state = state.borrow_mut::<Rc<RefCell<TestRunnerState>>>();
    let mut s = runner_state.borrow_mut();

    s.results.push(TestResult {
        suite: suite.to_string(),
        name: name.to_string(),
        passed,
        error: if error.is_empty() {
            None
        } else {
            Some(error.to_string())
        },
    });

    if passed {
        s.summary.passed += 1;
    } else {
        s.summary.failed += 1;
    }
    s.summary.total += 1;
}

deno_core::extension!(
    test_runner_ext,
    ops = [op_report_test],
);

/// What `console.log` calls, for a listener who prints it when the turn of this file comes.
#[deno_core::op2(fast)]
fn op_print_later(state: &mut OpState, #[string] text: &str, is_error: bool) {
    let _ = state.borrow::<Sender<TestProgress>>().send(TestProgress::Printed { text: text.into(), is_error });
}

deno_core::extension!(
    print_later_ext,
    middleware = |op| match op.name {
        "op_print" => op.with_implementation_from(&op_print_later()),
        _ => op,
    },
);

async fn run_test_file_async(
    path: &Path, import_map: ImportMap, name: Option<&str>, listener: Option<Sender<TestProgress>>,
) -> anyhow::Result<TestSummary> {
    let state = Rc::new(RefCell::new(TestRunnerState {
        summary: TestSummary::default(),
        results: Vec::new(),
    }));

    let project = import_map.project.clone();
    // The same runtime as `arcane describe`, without a window.
    let mut extensions = base_extensions();
    extensions.push(test_runner_ext::init());
    if listener.is_some() {
        extensions.push(print_later_ext::init());
    }
    let mut runtime = JsRuntime::new(RuntimeOptions {
        module_loader: Some(Rc::new(TsModuleLoader::with_import_map(import_map))),
        extensions,
        ..Default::default()
    });
    prepare(&mut runtime, path.parent().unwrap_or(Path::new(".")).to_path_buf(), project);

    // Store our state in the op_state so ops can access it
    {
        let op_state = runtime.op_state();
        op_state.borrow_mut().put(state.clone());
        if let Some(listener) = listener {
            op_state.borrow_mut().put(listener);
        }
    }

    // Install the test reporter
    runtime.execute_script(
        "<test_init>",
        r#"
        globalThis.__reportTest = (suite, name, passed, error) => {
            Deno.core.ops.op_report_test(suite, name, passed, error ?? "");
        };
        "#,
    ).map_err(|e| anyhow::anyhow!("{e}"))?;

    // Load and execute the test file (this registers describe/it blocks)
    let abs_path = std::fs::canonicalize(path)
        .with_context(|| format!("Cannot resolve path: {}", path.display()))?;

    let specifier =
        deno_core::ModuleSpecifier::from_file_path(&abs_path).map_err(|_| {
            anyhow::anyhow!("Cannot convert path to specifier: {}", abs_path.display())
        })?;

    let mod_id = runtime
        .load_main_es_module(&specifier)
        .await
        .with_context(|| format!("Failed to load {}", path.display()))?;

    let eval_result = runtime.mod_evaluate(mod_id);
    runtime
        .run_event_loop(Default::default())
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    eval_result
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;

    // Run the collected tests
    let name = name.map_or("undefined".into(), |name| deno_core::serde_json::Value::from(name).to_string());
    let promise = runtime.execute_script(
        "<run_tests>",
        format!("(async () => {{ await globalThis.__runTests({name}); }})()"),
    ).map_err(|e| anyhow::anyhow!("{e}"))?;

    let resolve = runtime.resolve(promise);
    runtime
        .run_event_loop(Default::default())
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    resolve.await.map_err(|e| anyhow::anyhow!("{e}"))?;

    // Retrieve results from shared state
    let s = state.borrow();
    let mut summary = s.summary.clone();
    summary.results = s.results.clone();
    Ok(summary)
}
