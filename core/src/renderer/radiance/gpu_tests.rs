//! GPU tests for the radiance cascade passes. Run with `./scripts/run-gpu-tests.sh`.

use super::*;
use crate::renderer::test_harness::TestGpu;

/// Copy of one pass's output texture, taken right after the pass.
pub(super) struct TracedPass {
    label: String,
    width: u32,
    height: u32,
    bytes_per_row: u32,
    buffer: wgpu::Buffer,
}

impl TracedPass {
    pub(super) fn record(
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        label: &str,
        output: &wgpu::Texture,
    ) -> Self {
        let (width, height) = (output.width(), output.height());
        let bytes_per_row = (width * 8).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("radiance_trace"),
            size: (bytes_per_row * height) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        encoder.copy_texture_to_buffer(
            output.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bytes_per_row),
                    rows_per_image: None,
                },
            },
            output.size(),
        );
        Self { label: label.into(), width, height, bytes_per_row, buffer }
    }

    fn read(self, device: &wgpu::Device) -> Pass {
        let slice = self.buffer.slice(..);
        slice.map_async(wgpu::MapMode::Read, |r| r.expect("map trace buffer"));
        device.poll(wgpu::Maintain::Wait);
        let data = slice.get_mapped_range();
        let texels = (0..self.height)
            .flat_map(|y| (0..self.width).map(move |x| (y * self.bytes_per_row + x * 8) as usize))
            .map(|i| {
                std::array::from_fn(|c| {
                    f16_to_f32(u16::from_le_bytes([data[i + c * 2], data[i + c * 2 + 1]]))
                })
            })
            .collect();
        Pass { label: self.label, width: self.width, height: self.height, texels }
    }
}

/// Output of one pass: `radiance` in rgb, transmittance in alpha.
struct Pass {
    label: String,
    width: u32,
    height: u32,
    texels: Vec<[f32; 4]>,
}

fn f16_to_f32(bits: u16) -> f32 {
    let sign = if bits & 0x8000 != 0 { -1.0 } else { 1.0 };
    let (exp, frac) = ((bits >> 10 & 0x1f) as i32, (bits & 0x3ff) as f32 / 1024.0);
    match exp {
        0 => sign * frac * 2f32.powi(-14),
        31 if frac == 0.0 => sign * f32::INFINITY,
        31 => f32::NAN,
        _ => sign * (1.0 + frac) * 2f32.powi(exp - 15),
    }
}

/// Run one frame through the real `compute` and return every pass in dispatch order.
fn run_frame(
    gpu: &TestGpu,
    pipeline: &mut RadiancePipeline,
    state: &RadianceState,
    width: u32,
    height: u32,
) -> Vec<Pass> {
    let camera = gpu.create_camera(width as f32, height as f32);
    run_frame_with(gpu, pipeline, state, &LightingState::default(), &camera)
}

fn run_frame_with(
    gpu: &TestGpu,
    pipeline: &mut RadiancePipeline,
    state: &RadianceState,
    lighting: &LightingState,
    camera: &Camera2D,
) -> Vec<Pass> {
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    assert!(pipeline.compute(&gpu.device, &gpu.queue, &mut encoder, state, lighting, camera));
    gpu.queue.submit([encoder.finish()]);
    pipeline.trace.take().into_iter().map(|t| t.read(&gpu.device)).collect()
}

fn state(cascades: u32, probe_spacing: f32, interval: f32) -> RadianceState {
    RadianceState {
        enabled: true,
        cascade_count: Some(cascades),
        probe_spacing: Some(probe_spacing),
        interval: Some(interval),
        ..Default::default()
    }
}

/// Radiance from a scene where every texel emits 0.1.
#[test]
#[ignore] // requires GPU
fn one_cascade_sums_the_first_interval() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut state = state(1, 8.0, 4.0);
    state.emissives.push(EmissiveSurface {
        x: 0.0, y: 0.0, width: 64.0, height: 64.0, r: 0.1, g: 0.1, b: 0.1, intensity: 1.0,
    });

    let passes = run_frame(&gpu, &mut pipeline, &state, 64, 64);
    let labels: Vec<_> = passes.iter().map(|p| p.label.as_str()).collect();
    assert_eq!(labels, ["radiance_ray_march_0", "radiance_finalize"]);

    // Four one-pixel steps through 0.1 each, and nothing blocks the ray.
    let near = |t: &[f32; 4], want: [f32; 4]| t.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-3);
    assert_eq!((passes[0].width, passes[0].height), (16, 16));
    assert!(passes[0].texels.iter().all(|t| near(t, [0.4, 0.4, 0.4, 1.0])));
    assert!(passes[1].texels.iter().all(|t| near(t, [0.4, 0.4, 0.4, 1.0])));
}

// ── Pass parameters (#59) ─────────────────────────────────────────────────

/// Every pass writes the parameters it was given instead of light.
const PARAMS_WGSL: &str = r#"
struct RadianceParams {
    scene_dims: vec4<f32>,
    cascade_params: vec4<f32>,
    camera: vec4<f32>,
    ambient: vec4<f32>,
};
@group(0) @binding(0) var<uniform> params: RadianceParams;
@group(0) @binding(3) var cascade_out: texture_storage_2d<rgba16float, write>;

fn write_params(texel: vec2<u32>) {
    textureStore(cascade_out, texel, vec4<f32>(params.scene_dims.zw, params.cascade_params.xz));
}
@compute @workgroup_size(8, 8) fn ray_march(@builtin(global_invocation_id) g: vec3<u32>) { write_params(g.xy); }
@compute @workgroup_size(8, 8) fn merge_cascades(@builtin(global_invocation_id) g: vec3<u32>) { write_params(g.xy); }
@compute @workgroup_size(8, 8) fn finalize(@builtin(global_invocation_id) g: vec3<u32>) { write_params(g.xy); }
"#;

/// The parameters each pass saw: [cascade index, cascade count, probe spacing, interval].
fn seen_params(passes: &[Pass]) -> Vec<(&str, [f32; 4])> {
    passes
        .iter()
        .map(|p| {
            assert!(p.texels.iter().all(|t| *t == p.texels[0]), "{} is not uniform", p.label);
            (p.label.strip_prefix("radiance_").unwrap(), p.texels[0])
        })
        .collect()
}

#[test]
#[ignore] // requires GPU
fn each_pass_sees_its_own_cascade_index() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = RadiancePipeline::with_shader(&gpu.device, gpu.format, PARAMS_WGSL);

    let expected: [&[(&str, f32)]; 4] = [
        &[("ray_march_0", 0.0), ("finalize", 0.0)],
        &[("ray_march_1", 1.0), ("ray_march_0", 0.0), ("merge_0", 0.0), ("finalize", 0.0)],
        &[
            ("ray_march_2", 2.0),
            ("ray_march_1", 1.0), ("merge_1", 1.0),
            ("ray_march_0", 0.0), ("merge_0", 0.0),
            ("finalize", 0.0),
        ],
        &[
            ("ray_march_3", 3.0),
            ("ray_march_2", 2.0), ("merge_2", 2.0),
            ("ray_march_1", 1.0), ("merge_1", 1.0),
            ("ray_march_0", 0.0), ("merge_0", 0.0),
            ("finalize", 0.0),
        ],
    ];
    let mut seen = vec![];
    for count in 1..=4 {
        let passes = run_frame(&gpu, &mut pipeline, &state(count, 8.0, 4.0), 64, 64);
        seen.push(
            seen_params(&passes)
                .into_iter()
                .map(|(label, params)| {
                    assert_eq!(params[1..], [count as f32, 8.0, 4.0]);
                    (label.to_string(), params[0])
                })
                .collect::<Vec<_>>(),
        );
    }
    let expected = expected.map(|e| e.iter().map(|&(l, i)| (l.to_string(), i)).collect::<Vec<_>>());
    assert_eq!(seen, expected);
}

#[test]
#[ignore] // requires GPU
fn passes_see_new_settings_after_a_change_and_a_resize() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = RadiancePipeline::with_shader(&gpu.device, gpu.format, PARAMS_WGSL);

    // Same pipeline each time: first frame, new settings, new target size.
    for (settings, width, height) in
        [((2, 8.0, 4.0), 64, 64), ((2, 4.0, 6.0), 64, 64), ((2, 4.0, 6.0), 96, 40)]
    {
        let (count, spacing, interval) = settings;
        let passes = run_frame(&gpu, &mut pipeline, &state(count, spacing, interval), width, height);
        let expected: Vec<_> =
            [("ray_march_1", 1.0), ("ray_march_0", 0.0), ("merge_0", 0.0), ("finalize", 0.0)]
                .map(|(l, i)| (l, [i, count as f32, spacing, interval]))
                .into();
        assert_eq!(seen_params(&passes), expected, "{settings:?} at {width}x{height}");
        let light = passes.last().unwrap();
        assert_eq!((light.width, light.height), (width, height));
    }
}

// ── CPU reference ─────────────────────────────────

/// Radiance along a ray and how much light still passes its end (1 or 0 per ray).
type Ray = (f32, f32);

/// Textbook radiance cascades on the CPU, for single-channel light.
struct Reference {
    /// `[cascade][probe y][probe x][ray]`, one interval only.
    near: Vec<Vec<Vec<Vec<Ray>>>>,
    /// The same rays with all higher cascades merged in.
    merged: Vec<Vec<Vec<Vec<Ray>>>>,
    light: Vec<Vec<f32>>,
}

/// Bilinear neighbours of a position given in probe units, clamped at the border.
fn neighbours(position: f32, count: usize) -> [(usize, f32); 2] {
    let p = (position - 0.5).clamp(0.0, (count - 1) as f32);
    let i = p as usize;
    [(i, 1.0 - p.fract()), ((i + 1).min(count - 1), p.fract())]
}

impl Reference {
    fn new(state: &RadianceState, width: u32, height: u32) -> Self {
        let inside = |x: i32, y: i32, r: [f32; 4]| {
            let (x, y) = (x as f32, y as f32);
            x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3]
        };
        let emitted = |x, y| -> f32 {
            let hit = state.emissives.iter().filter(|e| inside(x, y, [e.x, e.y, e.width, e.height]));
            hit.map(|e| e.r * e.intensity).sum()
        };
        let blocked =
            |x, y| state.occluders.iter().any(|o| inside(x, y, [o.x, o.y, o.width, o.height]));

        let interval = state.interval.unwrap();
        let top = state.cascade_count.unwrap() as usize - 1;
        let spacing = |c: usize| state.probe_spacing.unwrap() * (1 << c) as f32;
        let grid = |c: usize| {
            let n = |size: u32| (size as f32 / spacing(c)).ceil() as usize;
            (n(width), n(height), 4usize.pow(c as u32 + 1))
        };

        // Cascade c covers distances interval * (4^c - 1) / 3 to interval * (4^(c+1) - 1) / 3.
        let march = |c: usize, px: usize, py: usize, ray: usize| -> Ray {
            let steps = interval as usize * 4usize.pow(c as u32);
            let start = interval * (4f32.powi(c as i32) - 1.0) / 3.0;
            let angle = (ray as f32 + 0.5) / grid(c).2 as f32 * std::f32::consts::TAU;
            let mut radiance = 0.0;
            for step in 0..steps {
                let t = start + step as f32 + 0.5;
                let x = ((px as f32 + 0.5) * spacing(c) + angle.cos() * t).floor() as i32;
                let y = ((py as f32 + 0.5) * spacing(c) + angle.sin() * t).floor() as i32;
                if x < 0 || y < 0 || x >= width as i32 || y >= height as i32 {
                    break;
                }
                radiance += emitted(x, y);
                if blocked(x, y) {
                    return (radiance, 0.0);
                }
            }
            (radiance, 1.0)
        };
        let table = |c: usize, f: &dyn Fn(usize, usize, usize) -> Ray| -> Vec<Vec<Vec<Ray>>> {
            let (nx, ny, rays) = grid(c);
            (0..ny)
                .map(|y| (0..nx).map(|x| (0..rays).map(|r| f(x, y, r)).collect()).collect())
                .collect()
        };

        let near: Vec<_> =
            (0..=top).map(|c| table(c, &|x, y, r| march(c, x, y, r))).collect();
        let mut merged = near.clone();
        for c in (0..top).rev() {
            let (nx, ny, _) = grid(c + 1);
            merged[c] = table(c, &|x, y, r| {
                let (radiance, open) = near[c][y][x][r];
                let (mut far, mut far_open) = (0.0, 0.0);
                for (uy, wy) in neighbours((y as f32 + 0.5) / 2.0, ny) {
                    for (ux, wx) in neighbours((x as f32 + 0.5) / 2.0, nx) {
                        for child in &merged[c + 1][uy][ux][r * 4..r * 4 + 4] {
                            far += child.0 * wx * wy / 4.0;
                            far_open += child.1 * wx * wy / 4.0;
                        }
                    }
                }
                (radiance + open * far, open * far_open)
            });
        }

        let (nx, ny, _) = grid(0);
        let texel = |x: u32, y: u32| -> f32 {
            let mut sum = 0.0;
            for (py, wy) in neighbours((y as f32 + 0.5) / spacing(0), ny) {
                for (px, wx) in neighbours((x as f32 + 0.5) / spacing(0), nx) {
                    sum += merged[0][py][px].iter().map(|r| r.0).sum::<f32>() / 4.0 * wx * wy;
                }
            }
            (sum * state.gi_intensity).clamp(0.0, 1.0)
        };
        let light = (0..height).map(|y| (0..width).map(|x| texel(x, y)).collect()).collect();
        Self { near, merged, light }
    }
}

/// Half floats round at 0.05 % per stored value, and up to four merges add up.
fn close(got: f32, want: f32) -> bool {
    (got - want).abs() <= 1e-3 + 3e-3 * want.abs()
}

/// Describe how a pass differs from the reference, if it does.
fn mismatch(pass: &Pass, want: impl Fn(usize, usize) -> Ray) -> Option<String> {
    let mut bad = 0;
    let mut worst = (0.0, String::new());
    for (i, got) in pass.texels.iter().enumerate() {
        let (x, y) = (i % pass.width as usize, i / pass.width as usize);
        let want = want(x, y);
        if close(got[0], want.0) && close(got[3], want.1) {
            continue;
        }
        bad += 1;
        let error = (got[0] - want.0).abs().max((got[3] - want.1).abs());
        if error > worst.0 {
            worst = (error, format!("({x},{y}) got {:?}, want {want:?}", (got[0], got[3])));
        }
    }
    (bad > 0).then(|| {
        format!("{}: {bad} of {} texels differ, worst {}", pass.label, pass.texels.len(), worst.1)
    })
}

/// Run one frame and compare every texel of every pass with the CPU reference.
fn check_frame(
    gpu: &TestGpu,
    pipeline: &mut RadiancePipeline,
    state: &RadianceState,
    width: u32,
    height: u32,
) -> Vec<String> {
    let reference = Reference::new(state, width, height);
    // A probe's rays fill a square block of texels. Texels outside all blocks stay zero.
    let ray_at = |level: &Vec<Vec<Vec<Ray>>>, x: usize, y: usize| -> Ray {
        let side = level[0][0].len().isqrt();
        let probe = level.get(y / side).and_then(|row| row.get(x / side));
        probe.map_or((0.0, 0.0), |rays| rays[y % side * side + x % side])
    };
    let level_of = |label: &str| label.rsplit('_').next().unwrap().parse::<usize>().unwrap();

    let passes = run_frame(gpu, pipeline, state, width, height);
    passes
        .iter()
        .filter_map(|pass| match pass.label.as_str() {
            l if l.starts_with("radiance_ray_march") => {
                mismatch(pass, |x, y| ray_at(&reference.near[level_of(l)], x, y))
            }
            l if l.starts_with("radiance_merge") => {
                mismatch(pass, |x, y| ray_at(&reference.merged[level_of(l)], x, y))
            }
            _ => mismatch(pass, |x, y| (reference.light[y][x], 1.0)),
        })
        .collect()
}

fn emitter(x: f32, y: f32, size: f32, intensity: f32) -> EmissiveSurface {
    EmissiveSurface { x, y, width: size, height: size, r: 1.0, g: 1.0, b: 1.0, intensity }
}

fn wall(x: f32, y: f32, width: f32, height: f32) -> Occluder {
    Occluder { x, y, width, height }
}

/// Next to the left and top border there is no probe to blend with, and rays leave the scene.
#[test]
#[ignore] // requires GPU
fn light_is_right_at_the_scene_border() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut state = state(1, 8.0, 8.0);
    state.emissives.push(emitter(0.0, 0.0, 6.0, 0.1));
    state.emissives.push(emitter(58.0, 58.0, 6.0, 0.1));
    state.occluders.push(wall(0.0, 32.0, 1.0, 16.0));
    let failures = check_frame(&gpu, &mut pipeline, &state, 64, 64);
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

// ── Merging (#60) ─────────────────────────────────────────────────────────

/// Hand-derived values, independent of the CPU reference.
///
/// Every texel emits 0.01 and a ray takes one-pixel steps, so an open ray sums to 0.01 times
/// its length: 4 px with one cascade, 4 + 16 with two, 4 + 16 + 64 with three. The wall starts
/// 2 px right of probe (3, 3). Its rays 0 and 3 (45 and 315 degrees) enter the wall on their
/// fourth step, so they keep 0.04 and lose everything beyond.
#[test]
#[ignore] // requires GPU
fn far_light_adds_up_and_stops_at_a_near_wall() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut got = vec![];
    for cascades in 1..=3 {
        let mut state = state(cascades, 64.0, 4.0);
        state.emissives.push(emitter(0.0, 0.0, 512.0, 0.01));
        state.occluders.push(wall(226.0, 0.0, 4.0, 512.0));
        let passes = run_frame(&gpu, &mut pipeline, &state, 512, 512);
        let cascade_0 = &passes[passes.len() - 2];
        // Probe (3, 3) owns the 2x2 block at texel (6, 6), with rays 0 1 / 2 3.
        got.push([(6, 6), (7, 6), (6, 7), (7, 7)].map(|(x, y)| {
            let t = cascade_0.texels[y * cascade_0.width as usize + x];
            (t[0], t[3])
        }));
    }
    let expected = [0.04, 0.2, 0.84].map(|open| [(0.04, 0.0), (open, 1.0), (open, 1.0), (0.04, 0.0)]);
    let mut pairs = got.iter().flatten().zip(expected.iter().flatten());
    assert!(
        pairs.all(|(g, e)| close(g.0, e.0) && close(g.1, e.1)),
        "\n got {got:?}\nwant {expected:?}"
    );
}

/// Cascades must meet end to end when the interval is not a whole number of pixels.
///
/// As above, an open ray sums to 0.01 times its length, here interval * (1 + 4 + 16), and may
/// end up to half a pixel off because it takes whole steps.
#[test]
#[ignore] // requires GPU
fn fractional_intervals_leave_no_gap() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut failures = vec![];
    for interval in [0.4, 0.75, 1.5, 2.9, 3.3, 4.0] {
        let mut state = state(3, 64.0, interval);
        state.emissives.push(emitter(0.0, 0.0, 512.0, 0.01));
        let passes = run_frame(&gpu, &mut pipeline, &state, 512, 512);
        let got = passes[passes.len() - 2].texels[0][0] * 100.0;
        let want = interval * 21.0;
        if (got - want).abs() > 0.5 + 0.003 * want {
            failures.push(format!("interval {interval}: rays cover {got} px, want {want}"));
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

#[test]
#[ignore] // requires GPU
fn merged_cascades_match_the_cpu_reference() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();

    let near = emitter(20.0, 20.0, 4.0, 0.2);
    let far = emitter(48.0, 24.0, 12.0, 0.05);
    let scenes = [
        ("empty", vec![], vec![]),
        ("near only", vec![near.clone()], vec![]),
        ("near wall, far emitter", vec![far.clone()], vec![wall(30.0, 8.0, 4.0, 24.0)]),
        ("fully blocked", vec![near, far], vec![wall(0.0, 0.0, 64.0, 64.0)]),
    ];
    let mut failures = vec![];
    for (name, emissives, occluders) in scenes {
        for cascades in 1..=4 {
            let mut state = state(cascades, 8.0, 4.0);
            state.emissives = emissives.clone();
            state.occluders = occluders.clone();
            for m in check_frame(&gpu, &mut pipeline, &state, 64, 64) {
                failures.push(format!("{name}, {cascades} cascades: {m}"));
            }
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

#[test]
#[ignore] // requires GPU
fn light_follows_a_moving_emitter() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut failures = vec![];
    for x in [4.0, 24.0, 48.0] {
        let mut state = state(3, 8.0, 4.0);
        state.emissives.push(emitter(x, 20.0, 8.0, 0.1));
        state.occluders.push(wall(36.0, 16.0, 4.0, 16.0));
        for m in check_frame(&gpu, &mut pipeline, &state, 64, 64) {
            failures.push(format!("emitter at {x}: {m}"));
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

/// The sizes are not multiples of the coarsest probe spacing, so blocks overhang the scene.
#[test]
#[ignore] // requires GPU
fn textures_follow_the_settings_and_the_target_size() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut failures = vec![];
    for (cascades, spacing, width, height) in
        [(3, 8.0, 72, 40), (3, 4.0, 72, 40), (4, 4.0, 72, 40), (2, 4.0, 72, 40), (3, 4.0, 50, 90)]
    {
        let mut state = state(cascades, spacing, 4.0);
        state.emissives.push(emitter(40.0, 28.0, 8.0, 0.1));
        for m in check_frame(&gpu, &mut pipeline, &state, width, height) {
            failures.push(format!("{cascades} cascades, spacing {spacing}, {width}x{height}: {m}"));
        }
    }
    assert!(failures.is_empty(), "\n{}", failures.join("\n"));
}

// ── World position ────────────────────────────────────────────────────────

const VIEW: [f32; 2] = [128.0, 96.0];

/// Camera position and zoom, and where world (48, 32) appears with them.
/// By hand: (48 - x) * zoom, (32 - y) * zoom.
const VIEWS: [([f32; 3], [f32; 2]); 4] = [
    ([0.0, 0.0, 1.0], [48.0, 32.0]),
    ([20.0, 12.0, 1.0], [28.0, 20.0]),
    ([20.0, 12.0, 2.0], [56.0, 40.0]),
    ([-40.0, -16.0, 0.5], [44.0, 24.0]),
];

fn view([x, y, zoom]: [f32; 3]) -> Camera2D {
    Camera2D { x, y, zoom, viewport_size: VIEW, ..Default::default() }
}

/// An occluder is dark inside, because rays that start in it stop at once.
#[test]
#[ignore] // requires GPU
fn emitters_and_occluders_land_where_the_camera_shows_them() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut state = state(1, 1.0, 4.0);
    // Emitter from world (48, 32) to (72, 56), with an occluder over its last 8 rows.
    state.emissives.push(emitter(48.0, 32.0, 24.0, 0.05));
    state.occluders.push(wall(48.0, 48.0, 24.0, 8.0));

    for (camera, [left, top]) in VIEWS {
        let zoom = camera[2];
        let passes =
            run_frame_with(&gpu, &mut pipeline, &state, &LightingState::default(), &view(camera));
        let light = passes.last().unwrap();
        let at = |x: f32, y: f32| light.texels[y as usize * light.width as usize + x as usize][0];
        // Rays reach 4 px diagonally, so 3 px sideways. Look 4 px in and out of each edge.
        let (right, wall_top) = (left + 24.0 * zoom, top + 16.0 * zoom);
        let (mid_x, mid_y) = (left + 12.0 * zoom, top + 8.0 * zoom);
        for (name, x, y, lit) in [
            ("inside left", left + 4.0, mid_y, true),
            ("inside right", right - 5.0, mid_y, true),
            ("outside left", left - 5.0, mid_y, false),
            ("outside right", right + 4.0, mid_y, false),
            ("outside top", mid_x, top - 5.0, false),
        ] {
            assert_eq!(at(x, y) > 0.05, lit, "{name} ({x}, {y}) is {}, camera {camera:?}", at(x, y));
        }
        // An open ray sums 4 steps. One that starts in the wall keeps only the first.
        let (open, walled) = (at(mid_x, mid_y), at(mid_x, wall_top + 2.0));
        assert!(close(open, 4.0 * walled), "open {open}, in wall {walled}, camera {camera:?}");
    }
}

/// Brightness-weighted centre of what a frame adds on top of `base`, in pixels.
fn centre(pixels: &[u8], base: u8) -> [f32; 2] {
    let (mut sum, mut x_sum, mut y_sum) = (0.0, 0.0, 0.0);
    for (i, p) in pixels.chunks(4).enumerate() {
        let weight = p[0].saturating_sub(base) as f32;
        sum += weight;
        x_sum += weight * ((i % VIEW[0] as usize) as f32 + 0.5);
        y_sum += weight * ((i / VIEW[0] as usize) as f32 + 0.5);
    }
    assert!(sum > 0.0, "nothing is lit");
    [x_sum / sum, y_sum / sum]
}

/// Draw a white sprite over the whole view, lit by the sprite shader or by composed GI.
fn render_lit_view(
    gpu: &TestGpu,
    state: Option<&RadianceState>,
    lighting: &LightingState,
    camera: &Camera2D,
) -> Vec<u8> {
    let sprites = gpu.create_sprite_pipeline();
    let mut textures = gpu.create_texture_store();
    let white = textures.create_solid_color(
        &gpu.device, &gpu.queue, &sprites.texture_bind_group_layout, "white", 255, 255, 255, 255,
    );
    let sprite = crate::renderer::SpriteCommand {
        texture_id: white,
        x: camera.x, y: camera.y, w: VIEW[0] / camera.zoom, h: VIEW[1] / camera.zoom, layer: 0,
        uv_x: 0.0, uv_y: 0.0, uv_w: 1.0, uv_h: 1.0, repeat: false,
        tint_r: 1.0, tint_g: 1.0, tint_b: 1.0, tint_a: 1.0,
        rotation: 0.0, origin_x: 0.5, origin_y: 0.5,
        flip_x: false, flip_y: false, opacity: 1.0, blend_mode: 0, shader_id: 0, material_id: 0,
        depth: None, translucent: false, mask: 0, mesh: None, place: None,
    };
    // GI multiplies what is already drawn, so sprites need some ambient light first.
    let sprite_lighting = match state {
        Some(_) => LightingState { ambient: [0.2; 3], lights: vec![], space: None },
        None => lighting.clone(),
    };
    sprites.prepare(&gpu.device, &gpu.queue, camera, &sprite_lighting.to_uniform());

    let target = gpu.create_target(VIEW[0] as u32, VIEW[1] as u32);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    sprites.render(
        &gpu.device, &gpu.queue, &textures, &gpu.create_shader_store(), &[sprite], &[], false,
        &target.view, &mut encoder, Some(wgpu::Color::BLACK), None,
    );
    if let Some(state) = state {
        let mut radiance = gpu.create_radiance_pipeline();
        assert!(radiance.compute(&gpu.device, &gpu.queue, &mut encoder, state, lighting, camera));
        radiance.compose(&mut encoder, &target.view);
    }
    gpu.queue.submit([encoder.finish()]);
    target.read_pixels(gpu).unwrap()
}

#[test]
#[ignore] // requires GPU
fn gi_and_sprite_lighting_agree_on_light_positions() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    for (camera, expected) in VIEWS {
        let camera = view(camera);
        let mut point = LightingState { ambient: [0.0; 3], lights: vec![], space: None };
        point.lights.push(super::super::PointLight {
            x: 48.0, y: 32.0, radius: 16.0 / camera.zoom, r: 1.0, g: 1.0, b: 1.0, intensity: 1.0,
        });
        // One cascade keeps the glow small and round, so its centre is the light.
        let gi = state(1, 2.0, 4.0);
        let mut spot = gi.clone();
        spot.spot_lights.push(SpotLight {
            x: 48.0, y: 32.0, angle: 0.0, spread: 0.5, range: 50.0,
            r: 1.0, g: 1.0, b: 1.0, intensity: 1.0,
        });
        let dark = LightingState::default();

        for (name, pixels, base) in [
            ("sprite point light", render_lit_view(&gpu, None, &point, &camera), 0),
            ("GI point light", render_lit_view(&gpu, Some(&gi), &point, &camera), 51),
            ("GI spot light", render_lit_view(&gpu, Some(&spot), &dark, &camera), 51),
        ] {
            let got = centre(&pixels, base);
            assert!(
                (got[0] - expected[0]).abs() < 0.75 && (got[1] - expected[1]).abs() < 0.75,
                "{name} is centred at {got:?}, want {expected:?}, camera ({}, {}) zoom {}",
                camera.x, camera.y, camera.zoom,
            );
        }
    }
}

/// A light must look equally bright on the same spot of the world at any zoom.
#[test]
#[ignore] // requires GPU
fn zoom_does_not_change_brightness() {
    let gpu = TestGpu::new().expect("Failed to create GPU context");
    let mut pipeline = gpu.create_radiance_pipeline();
    let mut state = state(3, 2.0, 4.0);
    state.emissives.push(emitter(56.0, 40.0, 16.0, 0.05));
    // World (76, 48), 4 units right of the emitter.
    let light = [[0.0, 0.0, 1.0], [40.0, 24.0, 2.0]].map(|camera| {
        let passes =
            run_frame_with(&gpu, &mut pipeline, &state, &LightingState::default(), &view(camera));
        let light = passes.last().unwrap();
        let (x, y) = ((76.0 - camera[0]) * camera[2], (48.0 - camera[1]) * camera[2]);
        light.texels[y as usize * light.width as usize + x as usize][0]
    });
    let ratio = light[1] / light[0];
    assert!((ratio - 1.0).abs() < 0.1, "zoom 1: {}, zoom 2: {}", light[0], light[1]);
}
