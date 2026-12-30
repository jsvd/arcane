use std::collections::HashMap;

use super::frame::ShaderUse;
use super::gpu::GpuContext;
use super::sprite::{SpriteShader, BLEND_ALPHA};

/// Slots of four numbers that a custom shader has for the game.
pub const SHADER_SLOTS: usize = 14;

/// `ShaderParams` in the WGSL below. Its 256 bytes are as far apart as any GPU wants the offsets of a buffer to be.
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Params {
    time: f32,
    delta: f32,
    resolution: [f32; 2],
    mouse: [f32; 2],
    _pad: [f32; 2],
    values: [[f32; 4]; SHADER_SLOTS],
}

const PARAMS_SIZE: wgpu::BufferSize = wgpu::BufferSize::new(std::mem::size_of::<Params>() as u64).unwrap();

/// Extract the vertex shader + shared declarations from sprite.wgsl.
/// Everything before `@fragment` is the preamble.
fn shader_preamble() -> &'static str {
    let wgsl = wgsl!("sprite");
    let idx = wgsl
        .find("@fragment")
        .expect("sprite.wgsl must contain @fragment");
    &wgsl[..idx]
}

/// Build complete WGSL for a custom shader by combining:
/// 1. Standard preamble (camera, texture, lighting, vertex shader)
/// 2. `sheet_color()`, the colors of a frame sheet
/// 3. `random_at()`, chance that is the same on every graphics card
/// 4. Custom uniform params declaration (group 3)
/// 5. User's fragment shader code
fn build_custom_wgsl(user_fragment: &str) -> String {
    format!(
        r#"{}
{}
{}
// Custom shader params: 2 built-in vec4s + 14 user vec4 slots = 256 bytes
struct ShaderParams {{
    time: f32,              // elapsed seconds (auto-injected)
    delta: f32,             // frame delta time (auto-injected)
    resolution: vec2<f32>,  // viewport size in logical pixels (auto-injected)
    mouse: vec2<f32>,       // mouse position in screen pixels (auto-injected)
    _pad: vec2<f32>,
    values: array<vec4<f32>, 14>,  // user-defined uniform slots
}};

@group(3) @binding(0)
var<uniform> shader_params: ShaderParams;

{}
"#,
        shader_preamble(),
        include_str!("shaders/sheet.wgsl"),
        include_str!("shaders/random.wgsl"),
        user_fragment,
    )
}

/// Manages custom user-defined fragment shaders.
/// Each shader gets its own render pipeline. One buffer has the parameters of all uses in a frame.
pub struct ShaderStore {
    shaders: HashMap<u32, SpriteShader>,
    /// The shader of each use in this frame.
    uses: Vec<u32>,
    params: Option<(wgpu::Buffer, wgpu::BindGroup)>,
    pipeline_layout: wgpu::PipelineLayout,
    params_bind_group_layout: wgpu::BindGroupLayout,
    surface_format: wgpu::TextureFormat,
}

impl ShaderStore {
    /// Create a shader store for headless testing.
    pub fn new_headless(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        Self::new_internal(device, format)
    }

    pub fn new(gpu: &GpuContext) -> Self {
        Self::new_internal(&gpu.device, gpu.config.format)
    }

    fn new_internal(device: &wgpu::Device, surface_format: wgpu::TextureFormat) -> Self {
        // Create bind group layouts matching SpritePipeline's groups 0-2
        let camera_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("shader_camera_layout"),
                    entries: &[wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::VERTEX,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    }],
                });

        let texture_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("shader_texture_layout"),
                    entries: &[
                        wgpu::BindGroupLayoutEntry {
                            binding: 0,
                            visibility: wgpu::ShaderStages::FRAGMENT,
                            ty: wgpu::BindingType::Texture {
                                multisampled: false,
                                view_dimension: wgpu::TextureViewDimension::D2,
                                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                            },
                            count: None,
                        },
                        wgpu::BindGroupLayoutEntry {
                            binding: 1,
                            visibility: wgpu::ShaderStages::FRAGMENT,
                            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                            count: None,
                        },
                    ],
                });

        let lighting_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("shader_lighting_layout"),
                    entries: &[wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: None,
                        },
                        count: None,
                    }],
                });

        // Group 3: custom uniform params
        let params_bind_group_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("shader_params_layout"),
                    entries: &[wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: true,
                            min_binding_size: Some(PARAMS_SIZE),
                        },
                        count: None,
                    }],
                });

        let pipeline_layout =
            device
                .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: Some("custom_shader_pipeline_layout"),
                    bind_group_layouts: &[
                        &camera_layout,
                        &texture_layout,
                        &lighting_layout,
                        &params_bind_group_layout,
                    ],
                    push_constant_ranges: &[],
                });

        Self {
            shaders: HashMap::new(),
            uses: Vec::new(),
            params: None,
            pipeline_layout,
            params_bind_group_layout,
            surface_format,
        }
    }

    /// Compile a custom shader from user-provided WGSL fragment source.
    /// The source must contain a `@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32>`.
    /// Standard declarations (camera, texture, lighting, vertex shader) are prepended automatically.
    /// Custom uniforms are available as `shader_params.values[0..15]` (vec4 array).
    pub fn create(&mut self, device: &wgpu::Device, id: u32, _name: &str, source: &str) {
        let full_wgsl = build_custom_wgsl(source);

        let shader_module = device
            .create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("custom_shader"),
                source: wgpu::ShaderSource::Wgsl(full_wgsl.into()),
            });

        // Never drawn as a cutout or a mask, because the source may use any alpha
        let shader = SpriteShader::new(
            device, "custom_shader", self.pipeline_layout.clone(), shader_module, ["vs_main", "fs_main", "fs_main"],
            ["fs_main", "fs_main"], self.surface_format, BLEND_ALPHA..=BLEND_ALPHA,
        );

        self.shaders.insert(id, shader);
    }

    /// Take what the shaders read in this frame, with the values that the engine adds.
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        uses: &[ShaderUse],
        time: f32,
        delta: f32,
        resolution: [f32; 2],
        mouse: [f32; 2],
    ) {
        self.uses = uses.iter().map(|each| each.shader).collect();
        if uses.is_empty() {
            return;
        }
        let params: Vec<Params> =
            uses.iter().map(|each| Params { time, delta, resolution, mouse, _pad: [0.0; 2], values: each.values }).collect();
        let contents: &[u8] = bytemuck::cast_slice(&params);
        if self.params.as_ref().is_none_or(|(buffer, _)| buffer.size() < contents.len() as u64) {
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("shader_params_buffer"),
                size: contents.len() as u64 * 2,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("shader_params_bind_group"),
                layout: &self.params_bind_group_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer: &buffer, offset: 0, size: Some(PARAMS_SIZE),
                    }),
                }],
            });
            self.params = Some((buffer, bind_group));
        }
        if let Some((buffer, _)) = &self.params {
            queue.write_buffer(buffer, 0, contents);
        }
    }

    pub fn contains(&self, id: u32) -> bool {
        self.shaders.contains_key(&id)
    }

    /// The shader of a use, counted from 1.
    pub(super) fn get_shader(&self, shader_use: u32) -> Option<&SpriteShader> {
        self.shaders.get(self.uses.get((shader_use as usize).checked_sub(1)?)?)
    }

    /// Group 3 for a use, counted from 1, and where in the buffer it reads.
    pub fn params(&self, shader_use: u32) -> Option<(&wgpu::BindGroup, u32)> {
        self.get_shader(shader_use)?;
        let (_, bind_group) = self.params.as_ref()?;
        Some((bind_group, (shader_use - 1) * PARAMS_SIZE.get() as u32))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WGSL puts `values` at 32, after two rows of 16 bytes.
    #[test]
    fn params_lie_as_the_shader_reads_them() {
        assert_eq!((std::mem::offset_of!(Params, resolution), std::mem::offset_of!(Params, mouse)), (8, 16));
        assert_eq!((std::mem::offset_of!(Params, values), std::mem::size_of::<Params>()), (32, 256));
    }
}
