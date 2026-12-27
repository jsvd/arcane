use std::collections::HashMap;

use wgpu::util::DeviceExt;

use super::sprite::{SpriteShader, BLEND_ALPHA, BLEND_SCREEN};
use super::texture::{TextureId, TextureStore};

/// Extra channels for sprites. Each has the layout of the color texture, but may have another size.
/// 0, or a texture that failed to load, means that the channel is absent.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Material {
    /// Directions as RGB, loaded without conversion from sRGB. Absent: flat.
    pub normal: TextureId,
    /// Light that the surface gives off. Absent: none.
    pub emissive: TextureId,
    pub emissive_intensity: f32,
}

/// The pipelines and bind groups of sprites with a material. Made with the first material, so
/// a game without materials pays nothing.
pub(super) struct Materials {
    pub shader: SpriteShader,
    lighting_layout: wgpu::BindGroupLayout,
    pub material_layout: wgpu::BindGroupLayout,
    flat: wgpu::TextureView,
    black: wgpu::TextureView,
    gi_sampler: wgpu::Sampler,
    /// 0 is a material without channels. Only sprites with a place in space use it.
    bind_groups: HashMap<u32, wgpu::BindGroup>,
    /// What the others were made of.
    made: HashMap<u32, Material>,
}

const UNIFORM: wgpu::BindingType = wgpu::BindingType::Buffer {
    ty: wgpu::BufferBindingType::Uniform,
    has_dynamic_offset: false,
    min_binding_size: None,
};
const TEXTURE: wgpu::BindingType = wgpu::BindingType::Texture {
    multisampled: false,
    view_dimension: wgpu::TextureViewDimension::D2,
    sample_type: wgpu::TextureSampleType::Float { filterable: true },
};

fn layout(device: &wgpu::Device, label: &str, stages: wgpu::ShaderStages, bindings: &[wgpu::BindingType]) -> wgpu::BindGroupLayout {
    let entries: Vec<_> = bindings.iter().zip(0..).map(|(&ty, binding)| wgpu::BindGroupLayoutEntry {
        binding, visibility: stages, ty, count: None,
    }).collect();
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(label), entries: &entries })
}

/// Lights, the light of GI with its sampler, and with `space` the lights that have a height.
pub(super) fn lighting_layout(device: &wgpu::Device, space: bool) -> wgpu::BindGroupLayout {
    let bindings = [UNIFORM, TEXTURE, wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), UNIFORM];
    if space {
        // The corners of a sprite find out which of the boxes matter for it
        layout(device, "space_lighting_layout", wgpu::ShaderStages::VERTEX_FRAGMENT, &bindings)
    } else {
        layout(device, "material_lighting_layout", wgpu::ShaderStages::FRAGMENT, &bindings[..3])
    }
}

impl Materials {
    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        camera_layout: &wgpu::BindGroupLayout,
        texture_layout: &wgpu::BindGroupLayout,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("material_shader"),
            source: wgpu::ShaderSource::Wgsl(
                wgsl!("sprite", "material").into(),
            ),
        });
        let lighting_layout = lighting_layout(device, false);
        let material_layout = layout(device, "material_layout", wgpu::ShaderStages::FRAGMENT, &[TEXTURE, TEXTURE, UNIFORM]);
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("material_pipeline_layout"),
            bind_group_layouts: &[camera_layout, texture_layout, &lighting_layout, &material_layout],
            push_constant_ranges: &[],
        });
        let texel = |label, rgba: [u8; 4]| {
            device
                .create_texture_with_data(
                    queue,
                    &wgpu::TextureDescriptor {
                        label: Some(label),
                        size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format: wgpu::TextureFormat::Rgba8Unorm,
                        usage: wgpu::TextureUsages::TEXTURE_BINDING,
                        view_formats: &[],
                    },
                    wgpu::util::TextureDataOrder::LayerMajor,
                    &rgba,
                )
                .create_view(&Default::default())
        };
        Self {
            shader: SpriteShader::new(
                device, "material", pipeline_layout, shader, ["vs_material", "fs_material", "fs_material_cutout"],
                ["fs_material_mesh", "fs_material_mesh_cutout"], format, BLEND_ALPHA..=BLEND_SCREEN,
            ),
            lighting_layout,
            material_layout,
            flat: texel("flat_normal", [128, 128, 255, 255]),
            black: texel("no_light", [0; 4]),
            // Smooth and clamped, as when GI is composed
            gi_sampler: device.create_sampler(&wgpu::SamplerDescriptor {
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                ..Default::default()
            }),
            bind_groups: HashMap::new(),
            made: HashMap::new(),
        }
    }

    pub fn create(&mut self, device: &wgpu::Device, textures: &TextureStore, id: u32, material: Material) {
        let channel = |id, absent| textures.get_view(id).unwrap_or(absent);
        let (normal, emissive) = (channel(material.normal, &self.flat), channel(material.emissive, &self.black));
        self.bind_groups.insert(id, self.bind(device, normal, emissive, material.emissive_intensity));
        self.made.insert(id, material);
    }

    /// A texture is gone. The materials that read it held it in memory, so they are made again without it.
    pub fn forget(&mut self, device: &wgpu::Device, textures: &TextureStore, texture: u32) {
        let reading: Vec<_> = self.made.iter()
            .filter(|(_, material)| [material.normal, material.emissive].contains(&texture))
            .map(|(&id, &material)| (id, material))
            .collect();
        for (id, material) in reading {
            self.create(device, textures, id, material);
        }
    }

    /// The material of sprites without one, for a shader that always reads it.
    pub fn create_empty(&mut self, device: &wgpu::Device) {
        self.bind_groups.insert(0, self.bind(device, &self.flat, &self.black, 0.0));
    }

    fn bind(
        &self, device: &wgpu::Device, normal: &wgpu::TextureView, emissive: &wgpu::TextureView, emissive_intensity: f32,
    ) -> wgpu::BindGroup {
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("material_uniform_buffer"),
            contents: bytemuck::cast_slice(&[emissive_intensity, 0.0, 0.0, 0.0]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("material_bind_group"),
            layout: &self.material_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(normal) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(emissive) },
                wgpu::BindGroupEntry { binding: 2, resource: uniform.as_entire_binding() },
            ],
        })
    }

    pub fn get(&self, id: u32) -> Option<&wgpu::BindGroup> {
        self.bind_groups.get(&id)
    }

    /// Lights for group 2. `gi` is the light that GI will multiply the target by afterwards.
    pub fn lighting(
        &self,
        device: &wgpu::Device,
        lights: &wgpu::Buffer,
        gi: Option<&wgpu::TextureView>,
    ) -> wgpu::BindGroup {
        self.bind_lighting(device, &self.lighting_layout, lights, gi, None)
    }

    pub fn bind_lighting(
        &self,
        device: &wgpu::Device,
        layout: &wgpu::BindGroupLayout,
        lights: &wgpu::Buffer,
        gi: Option<&wgpu::TextureView>,
        space: Option<&wgpu::Buffer>,
    ) -> wgpu::BindGroup {
        let mut entries = vec![
            wgpu::BindGroupEntry { binding: 0, resource: lights.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(gi.unwrap_or(&self.black)) },
            wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.gi_sampler) },
        ];
        entries.extend(space.map(|space| wgpu::BindGroupEntry { binding: 3, resource: space.as_entire_binding() }));
        device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("material_lighting_bind_group"), layout, entries: &entries })
    }
}
