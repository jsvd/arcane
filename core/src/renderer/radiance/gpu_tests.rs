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
