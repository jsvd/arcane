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
    let (w, h) = (width as f32, height as f32);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    // This camera position puts world (0, 0) at texel (0, 0).
    assert!(pipeline.compute(
        &gpu.device, &gpu.queue, &mut encoder, state, &LightingState::default(),
        w / 2.0, h / 2.0, w, h,
    ));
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
