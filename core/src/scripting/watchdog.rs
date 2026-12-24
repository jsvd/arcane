//! Stops scripts that run for too long, so that an endless loop does not freeze the window for good.

use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use deno_core::v8::IsolateHandle;

use super::ArcaneRuntime;

/// A script that is running now.
struct Script {
    isolate: IsolateHandle,
    limit: Duration,
    deadline: Instant,
    stopped: bool,
}

/// One thread that watches one script at a time.
pub struct Watchdog(Arc<(Mutex<Option<Script>>, Condvar)>);

impl Watchdog {
    pub fn start() -> Self {
        let shared = Arc::new((Mutex::new(None), Condvar::new()));
        let watched = shared.clone();
        std::thread::Builder::new()
            .name("script-watchdog".into())
            .spawn(move || watch(&watched))
            .expect("cannot start the watchdog thread");
        Self(shared)
    }

    /// Run `body`, and stop the script that it started if that takes longer than `limit`. Returns whether
    /// it was stopped. The runtime can be used again after that.
    pub fn run<T>(
        &self, limit: Duration, runtime: &mut ArcaneRuntime, body: impl FnOnce(&mut ArcaneRuntime) -> T,
    ) -> (T, bool) {
        let (script, changed) = &*self.0;
        *script.lock().unwrap() =
            Some(Script { isolate: runtime.stop_handle(), limit, deadline: Instant::now() + limit, stopped: false });
        changed.notify_one();
        let result = body(runtime);
        // Under the lock, so that the script cannot be stopped after this.
        let stopped = script.lock().unwrap().take().is_some_and(|script| script.stopped);
        if stopped {
            runtime.stop_handle().cancel_terminate_execution();
        }
        (result, stopped)
    }
}

fn watch((script, changed): &(Mutex<Option<Script>>, Condvar)) {
    let mut current = script.lock().unwrap();
    loop {
        let wait = match &mut *current {
            None => Duration::MAX,
            Some(script) => match script.deadline.checked_duration_since(Instant::now()) {
                Some(left) if !left.is_zero() => left,
                _ => {
                    if script.stopped {
                        eprintln!(
                            "[watchdog] The game hangs in native code, which cannot be stopped. Restart arcane dev. \
                             Save files are as they were"
                        );
                    }
                    script.isolate.terminate_execution();
                    script.stopped = true;
                    script.deadline = Instant::now() + script.limit.max(Duration::from_secs(2)) * 5;
                    continue;
                }
            },
        };
        current = if wait == Duration::MAX {
            changed.wait(current).unwrap()
        } else {
            changed.wait_timeout(current, wait).unwrap().0
        };
    }
}
