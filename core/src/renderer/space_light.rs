use bytemuck::{Pod, Zeroable};

use super::material::{lighting_layout, Materials};
use super::sprite::SpriteShader;

/// As in runtime/host/layout.ts and shaders/space_light.wgsl. TypeScript reports what does not fit.
pub const MAX_SPACE_LIGHTS: usize = 8;
pub const MAX_SPACE_BOXES: usize = 256;

/// Lights with a height for one frame, and what stops them. It mirrors `SpaceLighting` in runtime/host/types.ts.
/// Coordinates are units of space, 64 to a tile.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SpaceLighting {
    /// Test a line to each light against every box. Otherwise a box only stops light at half its height, like a floor.
    pub rays: bool,
    /// Width and height of a tile in pixels, and pixels by which one tile of height moves a sprite up.
    pub view: [f32; 3],
    pub ambient: [f32; 3],
    pub lights: Vec<SpaceLight>,
    pub boxes: Vec<SpaceBox>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SpaceLight {
    pub at: [f32; 3],
    pub radius: f32,
    pub color: [f32; 3],
    pub intensity: f32,
}

/// Corners with the smallest and the largest x, y and z.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SpaceBox {
    pub low: [f32; 3],
    pub high: [f32; 3],
}

/// Where a sprite is: it shows this box, or it is a flat picture that stands in it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SpritePlace {
    pub shows: SpaceBox,
    pub upright: bool,
}

/// Place of a sprite as its vertex buffer has it, next to the ordinary instance.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub(super) struct PlaceInstance {
    low: [f32; 4],
    high: [f32; 4],
}

impl From<SpritePlace> for PlaceInstance {
    fn from(SpritePlace { shows: SpaceBox { low, high }, upright }: SpritePlace) -> Self {
        Self { low: with(low, if upright { 1.0 } else { 0.0 }), high: with(high, 0.0) }
    }
}

/// `SpaceLighting` of the shader, in bytes.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct Uniform {
    view: [f32; 4],
    ambient: [f32; 4],
    counts: [u32; 4],
    lights: [[[f32; 4]; 2]; MAX_SPACE_LIGHTS],
    boxes: [[[f32; 4]; 2]; MAX_SPACE_BOXES],
}

fn with([x, y, z]: [f32; 3], w: f32) -> [f32; 4] {
    [x, y, z, w]
}

impl SpaceLighting {
    fn to_uniform(&self) -> Uniform {
        let mut uniform = Uniform {
            view: with(self.view, 0.0),
            ambient: with(self.ambient, 0.0),
            counts: [self.lights.len().min(MAX_SPACE_LIGHTS) as u32, self.boxes.len().min(MAX_SPACE_BOXES) as u32, self.rays as u32, 0],
            ..Zeroable::zeroed()
        };
        for (slot, light) in uniform.lights.iter_mut().zip(&self.lights) {
            *slot = [with(light.at, light.radius), with(light.color, light.intensity)];
        }
        for (slot, SpaceBox { low, high }) in uniform.boxes.iter_mut().zip(&self.boxes) {
            *slot = [with(*low, 0.0), with(*high, 0.0)];
        }
        uniform
    }
}

/// The pipelines of sprites with a place. Made with the first frame that has such lights, so others pay nothing.
pub(super) struct SpaceLights {
    pub shader: SpriteShader,
    lighting_layout: wgpu::BindGroupLayout,
    buffer: wgpu::Buffer,
    /// Whether this frame has such lights.
    pub on: bool,
}

impl SpaceLights {
    pub fn new(
        device: &wgpu::Device,
        format: wgpu::TextureFormat,
        materials: &Materials,
        camera_layout: &wgpu::BindGroupLayout,
        texture_layout: &wgpu::BindGroupLayout,
    ) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("space_light_shader"),
            source: wgpu::ShaderSource::Wgsl(
                concat!(
                    include_str!("shaders/sprite.wgsl"), include_str!("shaders/material.wgsl"),
                    include_str!("shaders/space_light.wgsl"),
                ).into(),
            ),
        });
        let lighting_layout = lighting_layout(device, true);
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("space_light_pipeline_layout"),
            bind_group_layouts: &[camera_layout, texture_layout, &lighting_layout, &materials.material_layout],
            push_constant_ranges: &[],
        });
        Self {
            shader: SpriteShader::with_places("space_light", layout, module, ["vs_space", "fs_space", "fs_space_cutout"], format),
            lighting_layout,
            buffer: device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("space_light_uniform_buffer"),
                size: std::mem::size_of::<Uniform>() as u64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            on: false,
        }
    }

    pub fn write(&self, queue: &wgpu::Queue, lighting: &SpaceLighting) {
        queue.write_buffer(&self.buffer, 0, bytemuck::bytes_of(&lighting.to_uniform()));
    }

    /// Lights for group 2: those of [`Materials::lighting`], then these.
    pub fn lighting(
        &self, device: &wgpu::Device, materials: &Materials, lights: &wgpu::Buffer, gi: Option<&wgpu::TextureView>,
    ) -> wgpu::BindGroup {
        materials.bind_lighting(device, &self.lighting_layout, lights, gi, Some(&self.buffer))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_does_not_fit_is_left_out_and_not_counted() {
        let light = |x| SpaceLight { at: [x, 0.0, 0.0], radius: 9.0, color: [1.0; 3], intensity: 2.0 };
        let wall = |x| SpaceBox { low: [x, 1.0, 2.0], high: [x + 1.0, 3.0, 4.0] };
        let uniform = SpaceLighting {
            rays: true, view: [64.0, 32.0, 16.0], ambient: [0.1, 0.2, 0.3],
            lights: (0..10).map(|i| light(i as f32)).collect(), boxes: (0..300).map(|i| wall(i as f32)).collect(),
        }.to_uniform();
        assert_eq!(uniform.counts, [8, 256, 1, 0]);
        assert_eq!(uniform.lights[7], [[7.0, 0.0, 0.0, 9.0], [1.0, 1.0, 1.0, 2.0]]);
        assert_eq!(uniform.boxes[255], [[255.0, 1.0, 2.0, 0.0], [256.0, 3.0, 4.0, 0.0]]);
        assert_eq!(std::mem::size_of::<Uniform>(), 48 + 8 * 32 + 256 * 32);
    }
}
