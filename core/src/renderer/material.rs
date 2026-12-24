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
    material_layout: wgpu::BindGroupLayout,
    flat: wgpu::TextureView,
    black: wgpu::TextureView,
    gi_sampler: wgpu::Sampler,
    bind_groups: HashMap<u32, wgpu::BindGroup>,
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
                concat!(include_str!("shaders/sprite.wgsl"), include_str!("shaders/material.wgsl")).into(),
            ),
        });
        let uniform = wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        };
        let texture = wgpu::BindingType::Texture {
            multisampled: false,
            view_dimension: wgpu::TextureViewDimension::D2,
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
        };
        let sampler = wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering);
        let layout = |label, bindings: [wgpu::BindingType; 3]| {
            let mut binding = 0..;
            let entries = bindings.map(|ty| wgpu::BindGroupLayoutEntry {
                binding: binding.next().unwrap(),
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty,
                count: None,
            });
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some(label), entries: &entries })
        };
        let lighting_layout = layout("material_lighting_layout", [uniform, texture, sampler]);
        let material_layout = layout("material_layout", [texture, texture, uniform]);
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
        }
    }

    pub fn create(&mut self, device: &wgpu::Device, textures: &TextureStore, id: u32, material: Material) {
        let uniform = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("material_uniform_buffer"),
            contents: bytemuck::cast_slice(&[material.emissive_intensity, 0.0, 0.0, 0.0]),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let channel = |id, absent| wgpu::BindingResource::TextureView(textures.get_view(id).unwrap_or(absent));
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("material_bind_group"),
            layout: &self.material_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: channel(material.normal, &self.flat) },
                wgpu::BindGroupEntry { binding: 1, resource: channel(material.emissive, &self.black) },
                wgpu::BindGroupEntry { binding: 2, resource: uniform.as_entire_binding() },
            ],
        });
        self.bind_groups.insert(id, bind_group);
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
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("material_lighting_bind_group"),
            layout: &self.lighting_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: lights.as_entire_binding() },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(gi.unwrap_or(&self.black)),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.gi_sampler),
                },
            ],
        })
    }
}
