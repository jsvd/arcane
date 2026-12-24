//! physics-study run <engine|exact> <script>  Play a script of edits and ticks. Prints time and size,
//! and writes the motion of every body to <script>.<engine|exact>, as 64-bit numbers.
//! physics-study v8 <file.ts>                 Run a module in embedded V8, with two ways into Rust. Needs --features v8
//! physics-study sine                         Count loose digits of the system's sine
mod exact;

/// Microseconds that this thread has run. Unlike a clock on the wall, other programs change it little.
fn cpu() -> f64 {
    #[repr(C)]
    struct Time {
        seconds: i64,
        nanos: i64,
    }
    unsafe extern "C" {
        fn clock_gettime(clock: i32, time: *mut Time) -> i32;
    }
    const THREAD_CPU: i32 = 3; // On Linux
    let mut time = Time { seconds: 0, nanos: 0 };
    assert_eq!(unsafe { clock_gettime(THREAD_CPU, &mut time) }, 0);
    time.seconds as f64 * 1e6 + time.nanos as f64 / 1e3
}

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

#[cfg(feature = "v8")]
mod v8;

/// How many sines and cosines of the system's library are not the nearest 32-bit number.
fn count_loose() -> (u32, u32) {
    use exact::Exact;
    let count = 4_000_000;
    let angles = (0..count).map(|i| (i as f32 / count as f32 - 0.5) * 20.0);
    let loose = angles.map(|x| {
        let wide = x as f64;
        (x.sin() != wide.exact_sin() as f32) as u32 + (x.cos() != wide.exact_cos() as f32) as u32
    });
    (loose.sum(), 2 * count)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["run", "engine", script] => engine::play::run(script, "engine"),
        ["run", "exact", script] => precise::play::run(script, "exact"),
        ["sine"] => println!("{:?}", count_loose()),
        #[cfg(feature = "v8")]
        ["v8", file] => v8::run(file),
        _ => panic!("run <engine|exact> <script>, or v8 <file.ts> in a build with --features v8"),
    }
}
