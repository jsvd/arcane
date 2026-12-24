//! Claims about a ball against a polygon in `core/src/physics/narrowphase.rs`, and what they
//! showed: docs/audits/rust-model-checking.md
//!
//! The engine's own files are compiled here, not a copy. `include!` lets the modules below call its
//! private functions. arcane-core would bring V8, which takes much longer to build.

#[path = "../../../core/src/physics/types.rs"]
pub mod types;

pub mod narrowphase {
    include!("../../../core/src/physics/narrowphase.rs");

    #[cfg(any(kani, test))]
    mod claims;
    #[cfg(kani)]
    mod proofs;
    #[cfg(test)]
    mod random;
}
