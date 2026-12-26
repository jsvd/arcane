//! A module in the V8 that Arcane embeds, with the loader of the engine and two ways to keep the Rust world in a state.
use std::cell::RefCell;
use std::rc::Rc;

use arcane_core::scripting::TsModuleLoader;
use deno_core::{JsRuntime, ModuleSpecifier, RuntimeOptions};

use crate::engine::{play, world::PhysicsWorld};

#[deno_core::op2(fast)]
fn op_study_say(#[string] text: &str) {
    println!("{text}");
}

#[deno_core::op2(fast)]
fn op_study_cpu() -> f64 {
    crate::cpu()
}

thread_local! {
    /// Which body a number in the script means. A real game would keep this in its state.
    static NAMES: RefCell<play::Names> = RefCell::default();
}

#[deno_core::op2]
#[string]
fn op_study_read(#[string] path: &str) -> String {
    std::fs::read_to_string(path).unwrap()
}

#[deno_core::op2]
#[buffer]
fn op_study_read_bytes(#[string] path: &str) -> Vec<u8> {
    std::fs::read(path).unwrap()
}

/// An empty world with gravity.
#[deno_core::op2]
#[buffer]
fn op_study_empty(#[string] gravity: &str) -> Vec<u8> {
    NAMES.take();
    play::empty(gravity).snapshot().0
}

fn step(snapshot: &[u8], edits: &str) -> Vec<u8> {
    let mut world = PhysicsWorld::restore(snapshot);
    NAMES.with_borrow_mut(|names| edits.lines().for_each(|line| play::edit(&mut world, names, line)));
    world.step(1.0 / 60.0);
    world.snapshot().0
}

/// Some edits and one tick, from snapshot to snapshot.
#[deno_core::op2]
#[buffer]
fn op_study_step_bytes(#[buffer] snapshot: &[u8], #[string] edits: &str) -> Vec<u8> {
    step(snapshot, edits)
}

/// The same with text, which is plain data: it can be frozen, compared and saved.
#[deno_core::op2]
#[string]
fn op_study_step_text(#[string] snapshot: &str, #[string] edits: &str) -> String {
    to_text(&step(&from_text(snapshot), edits))
}

#[deno_core::op2]
#[string]
fn op_study_text(#[buffer] bytes: &[u8]) -> String {
    to_text(bytes)
}

/// Eight numbers for each body, which rules and drawing need.
#[deno_core::op2]
#[buffer]
fn op_study_motion(#[string] snapshot: &str) -> Vec<u8> {
    let mut numbers = Vec::new();
    play::motion(&PhysicsWorld::restore(&from_text(snapshot)), &mut numbers);
    numbers
}

const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Four letters for three bytes. The end is filled with zeros.
fn to_text(bytes: &[u8]) -> String {
    let mut text = Vec::with_capacity(bytes.len() * 4 / 3 + 4);
    for three in bytes.chunks(3) {
        let bits = three.iter().enumerate().fold(0u32, |bits, (i, byte)| bits | (*byte as u32) << (16 - 8 * i));
        text.extend([18, 12, 6, 0].map(|shift| DIGITS[(bits >> shift & 63) as usize]));
    }
    String::from_utf8(text).unwrap()
}

fn from_text(text: &str) -> Vec<u8> {
    let mut values = [0u8; 128];
    DIGITS.iter().enumerate().for_each(|(i, digit)| values[*digit as usize] = i as u8);
    text.as_bytes()
        .chunks(4)
        .flat_map(|four| {
            let bits = four.iter().fold(0u32, |bits, digit| bits << 6 | values[*digit as usize] as u32);
            [(bits >> 16) as u8, (bits >> 8) as u8, bits as u8]
        })
        .collect()
}

deno_core::extension!(study_ext, ops = [op_study_say, op_study_cpu, op_study_read, op_study_read_bytes, op_study_empty, op_study_step_bytes, op_study_step_text, op_study_text, op_study_motion]);

pub fn run(path: &str) {
    let mut runtime = JsRuntime::new(RuntimeOptions {
        module_loader: Some(Rc::new(TsModuleLoader::new())),
        extensions: vec![study_ext::init()],
        ..Default::default()
    });
    let module = ModuleSpecifier::from_file_path(std::fs::canonicalize(path).unwrap()).unwrap();
    tokio::runtime::Builder::new_current_thread().build().unwrap().block_on(async {
        let id = runtime.load_main_es_module(&module).await.unwrap();
        let done = runtime.mod_evaluate(id);
        runtime.run_event_loop(Default::default()).await.unwrap();
        done.await.unwrap();
    });
}
