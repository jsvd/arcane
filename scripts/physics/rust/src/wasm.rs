//! The engine's physics as WebAssembly, for scripts/physics/wasm.ts. Not a part of the engine.
//! cargo build --release --example wasm --target wasm32-unknown-unknown
use std::cell::RefCell;

mod exact;

/// play.rs wants a clock for a mode that nobody calls here. The caller measures.
fn cpu() -> f64 {
    0.0
}

include!("variants.rs");

thread_local! {
    static TEXT: RefCell<Vec<u8>> = RefCell::default();
    static MOTION: RefCell<Vec<u8>> = RefCell::default();
    static INPUT: RefCell<Vec<f64>> = RefCell::default();
    static OUTPUT: RefCell<Vec<f64>> = RefCell::default();
}

/// Room for `length` bytes of text, which the caller fills.
#[unsafe(no_mangle)]
pub extern "C" fn text(length: usize) -> *mut u8 {
    TEXT.with_borrow_mut(|text| { text.resize(length, 0); text.as_mut_ptr() })
}

/// Room for `length` numbers, which the caller fills.
#[unsafe(no_mangle)]
pub extern "C" fn input(length: usize) -> *mut f64 {
    INPUT.with_borrow_mut(|input| { input.resize(length, 0.0); input.as_mut_ptr() })
}

#[unsafe(no_mangle)]
pub extern "C" fn output() -> *const f64 {
    OUTPUT.with_borrow(|output| output.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn motion() -> *const u8 {
    MOTION.with_borrow(|motion| motion.as_ptr())
}

macro_rules! exports {
    ($variant:ident, $world:ident, $empty:literal, $edit:literal, $step:literal, $motion:literal, $plain:literal) => {
        thread_local! {
            static $world: RefCell<Option<($variant::world::PhysicsWorld, $variant::play::Names)>> = const { RefCell::new(None) };
        }
        const _: () = {
            fn with_text<T>(run: impl FnOnce(&str) -> T) -> T {
                TEXT.with_borrow(|text| run(std::str::from_utf8(text).unwrap()))
            }
            /// A world that stays here. The text is its gravity.
            #[unsafe(export_name = $empty)]
            pub extern "C" fn empty() {
                $world.set(Some((with_text($variant::play::empty), Default::default())));
            }
            #[unsafe(export_name = $edit)]
            pub extern "C" fn edit() {
                $world.with_borrow_mut(|kept| {
                    let (world, names) = kept.as_mut().unwrap();
                    with_text(|text| text.lines().for_each(|line| $variant::play::edit(world, names, line)));
                });
            }
            #[unsafe(export_name = $step)]
            pub extern "C" fn step() {
                $world.with_borrow_mut(|kept| kept.as_mut().unwrap().0.step(1.0 / 60.0));
            }
            /// Writes the bodies where `motion()` is, and returns how many bytes.
            #[unsafe(export_name = $motion)]
            pub extern "C" fn write_motion() -> usize {
                MOTION.with_borrow_mut(|into| {
                    into.clear();
                    $world.with_borrow(|kept| $variant::play::motion(&kept.as_ref().unwrap().0, into));
                    into.len()
                })
            }
            /// From `input()` to `output()`. Keeps nothing, and returns how many numbers.
            #[unsafe(export_name = $plain)]
            pub extern "C" fn plain() -> usize {
                INPUT.with_borrow(|input| OUTPUT.with_borrow_mut(|output| {
                    $variant::world::plain::step(input, output);
                    output.len()
                }))
            }
        };
    };
}
exports!(engine, ENGINE, "engine_empty", "engine_edit", "engine_step", "engine_motion", "engine_plain");
exports!(precise, EXACT, "exact_empty", "exact_edit", "exact_step", "exact_motion", "exact_plain");
