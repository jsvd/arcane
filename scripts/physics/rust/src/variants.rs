// The two copies of the engine's physics that build.rs writes. Included by main.rs and wasm.rs.
macro_rules! physics {
    ($name:ident, $dir:literal) => {
        #[allow(dead_code, unused, clippy::all)]
        mod $name {
            pub mod types { include!(concat!(env!("OUT_DIR"), "/", $dir, "/types.rs")); }
            pub mod integrate { include!(concat!(env!("OUT_DIR"), "/", $dir, "/integrate.rs")); }
            pub mod broadphase { include!(concat!(env!("OUT_DIR"), "/", $dir, "/broadphase.rs")); }
            pub mod narrowphase { include!(concat!(env!("OUT_DIR"), "/", $dir, "/narrowphase.rs")); }
            pub mod resolve { include!(concat!(env!("OUT_DIR"), "/", $dir, "/resolve.rs")); }
            pub mod constraints { include!(concat!(env!("OUT_DIR"), "/", $dir, "/constraints.rs")); }
            pub mod sleep { include!(concat!(env!("OUT_DIR"), "/", $dir, "/sleep.rs")); }
            pub mod world { include!(concat!(env!("OUT_DIR"), "/", $dir, "/world.rs")); }
            pub mod play { include!("play.rs"); }
        }
    };
}
physics!(engine, "engine");
physics!(precise, "exact");
