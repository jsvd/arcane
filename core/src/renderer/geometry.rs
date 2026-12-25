/// Shapes: colored triangles and thick lines without textures.
///
/// They are drawn into a layer of their own with four samples per pixel, and the layer goes over the surface. So
/// edges are smooth, shapes that touch leave no seam, and sprites stay as they are. The area of a mask is drawn
/// straight into the stencil, which has one sample.
///
/// Lines are expanded into quads (2 triangles) on the CPU side.

use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use super::depth_stencil::Stencil;
use super::frame::GeoCommand;
use super::gpu::GpuContext;
use super::scene::Cost;
use super::sprite::Phase;

/// Per-vertex data for the geometry pipeline: position + RGBA color.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct GeoVertex {
    pub position: [f32; 2],
    pub color: [f32; 4],
}

/// Samples per pixel of a layer. WebGPU has four on every device, and no other number.
const SAMPLES: u32 = 4;

/// The layer of one surface. It is made when a shape is first drawn there, and again when the surface has another size.
#[derive(Default)]
pub struct ShapeLayer(Option<Layer>);

struct Layer {
    size: [u32; 2],
    samples: wgpu::TextureView,
    /// The mean of the samples, with colors multiplied by their alpha.
    mean: wgpu::TextureView,
    group: wgpu::BindGroup,
}

pub struct GeometryBatch {
    camera_layout: wgpu::BindGroupLayout,
    layer_layout: wgpu::BindGroupLayout,
    shader: wgpu::ShaderModule,
    format: wgpu::TextureFormat,
    /// Draws shapes into a layer.
    shapes: wgpu::RenderPipeline,
    /// Draw the area of a mask, or put a layer over the surface. Made when they are first needed.
    pipelines: HashMap<Stencil, wgpu::RenderPipeline>,
}

const VERTEX_LAYOUT: wgpu::VertexBufferLayout = wgpu::VertexBufferLayout {
    array_stride: std::mem::size_of::<GeoVertex>() as wgpu::BufferAddress,
    step_mode: wgpu::VertexStepMode::Vertex,
    attributes: &wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4],
};

/// How a pipeline of this module differs from the others.
struct Look<'a> {
    layout: &'a wgpu::BindGroupLayout,
    entry_points: [&'a str; 2],
    buffers: &'a [wgpu::VertexBufferLayout<'a>],
    blend: wgpu::BlendState,
    stencil: Stencil,
    samples: u32,
}

impl GeometryBatch {
    /// Create a geometry batch for headless testing.
    pub fn new_headless(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        Self::new_internal(device, format)
    }

    /// Create a new geometry batch renderer. It is given the camera of the sprites when it draws.
    pub fn new(gpu: &GpuContext) -> Self {
        Self::new_internal(&gpu.device, gpu.config.format)
    }

    fn new_internal(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("geom_shader"),
            source: wgpu::ShaderSource::Wgsl(wgsl!("geom").into()),
        });
        let layout = |label, visibility, ty| {
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some(label),
                entries: &[wgpu::BindGroupLayoutEntry { binding: 0, visibility, ty, count: None }],
            })
        };
        let camera_layout = layout("geom_camera_bind_group_layout", wgpu::ShaderStages::VERTEX, wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        });
        let layer_layout = layout("shape_layer_bind_group_layout", wgpu::ShaderStages::FRAGMENT, wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        });
        let shapes = create_pipeline(device, &shader, format, Look {
            layout: &camera_layout, entry_points: ["vs_main", "fs_main"], buffers: &[VERTEX_LAYOUT],
            blend: wgpu::BlendState::ALPHA_BLENDING, stencil: Stencil::Absent, samples: SAMPLES,
        });
        Self { camera_layout, layer_layout, shader, format, shapes, pipelines: HashMap::new() }
    }

    fn pipeline(&mut self, device: &wgpu::Device, stencil: Stencil) -> &wgpu::RenderPipeline {
        self.pipelines.entry(stencil).or_insert_with(|| {
            let look = if stencil.is_area() {
                Look {
                    layout: &self.camera_layout, entry_points: ["vs_main", "fs_area"], buffers: &[VERTEX_LAYOUT],
                    blend: wgpu::BlendState::ALPHA_BLENDING, stencil, samples: 1,
                }
            } else {
                Look {
                    layout: &self.layer_layout, entry_points: ["vs_layer", "fs_layer"], buffers: &[],
                    blend: wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING, stencil, samples: 1,
                }
            };
            create_pipeline(device, &self.shader, self.format, look)
        })
    }

    /// Draw shapes into the layer of a surface of this size, in a render pass of its own. What was in it is gone.
    pub(super) fn draw_layer(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        camera_bind_group: &wgpu::BindGroup,
        commands: &[GeoCommand],
        size: [u32; 2],
        layer: &mut ShapeLayer,
    ) -> Cost {
        if layer.0.as_ref().is_some_and(|layer| layer.size != size) {
            layer.0 = None; // Free the old one first
        }
        let Layer { samples, mean, .. } = layer.0.get_or_insert_with(|| self.create_layer(device, size));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("shape_layer_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: samples,
                resolve_target: Some(mean),
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                    store: wgpu::StoreOp::Discard,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
        });
        Cost { render_passes: 1, draws: draw(device, &mut pass, &self.shapes, camera_bind_group, commands) }
    }

    fn create_layer(&self, device: &wgpu::Device, size: [u32; 2]) -> Layer {
        let texture = |label, sample_count, usage| {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: size[0], height: size[1], depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count,
                dimension: wgpu::TextureDimension::D2,
                format: self.format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | usage,
                view_formats: &[],
            });
            texture.create_view(&Default::default())
        };
        let samples = texture("shape_layer_samples", SAMPLES, wgpu::TextureUsages::empty());
        let mean = texture("shape_layer", 1, wgpu::TextureUsages::TEXTURE_BINDING);
        let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("shape_layer_bind_group"),
            layout: &self.layer_layout,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&mean) }],
        });
        Layer { size, samples, mean, group }
    }

    /// Put a layer over the surface of a render pass, whose attachment is used as `stencil` says. Returns the draw calls.
    pub(super) fn compose(
        &mut self,
        device: &wgpu::Device,
        pass: &mut wgpu::RenderPass<'_>,
        layer: &ShapeLayer,
        stencil: Stencil,
    ) -> u32 {
        let Some(Layer { group, .. }) = &layer.0 else { return 0 };
        pass.set_pipeline(self.pipeline(device, stencil));
        pass.set_bind_group(0, group, &[]);
        pass.draw(0..3, 0..1);
        1
    }

    /// Draw shapes into the stencil of a render pass, as the area of a mask. Returns the draw calls.
    pub(super) fn draw_area(
        &mut self,
        device: &wgpu::Device,
        pass: &mut wgpu::RenderPass<'_>,
        camera_bind_group: &wgpu::BindGroup,
        commands: &[GeoCommand],
        stencil: Stencil,
    ) -> u32 {
        draw(device, pass, self.pipeline(device, stencil), camera_bind_group, commands)
    }
}

fn create_pipeline(
    device: &wgpu::Device, shader: &wgpu::ShaderModule, format: wgpu::TextureFormat, look: Look<'_>,
) -> wgpu::RenderPipeline {
    let Look { layout, entry_points: [vertex, fragment], buffers, blend, stencil, samples } = look;
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("geom_pipeline_layout"),
        bind_group_layouts: &[layout],
        push_constant_ranges: &[],
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("geom_pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some(vertex),
            buffers,
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(fragment),
            targets: &[Some(wgpu::ColorTargetState { format, blend: Some(blend), write_mask: stencil.color_writes() })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: stencil.state(Phase::Flat),
        multisample: wgpu::MultisampleState { count: samples, ..Default::default() },
        multiview: None,
        cache: None,
    })
}

/// Draw commands as triangles. Returns the draw calls.
fn draw(
    device: &wgpu::Device, pass: &mut wgpu::RenderPass<'_>, pipeline: &wgpu::RenderPipeline,
    camera_bind_group: &wgpu::BindGroup, commands: &[GeoCommand],
) -> u32 {
    let vertices = to_vertices(commands);
    if vertices.is_empty() {
        return 0;
    }
    let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("geom_vertex_buffer"),
        contents: bytemuck::cast_slice(&vertices),
        usage: wgpu::BufferUsages::VERTEX,
    });
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, camera_bind_group, &[]);
    pass.set_vertex_buffer(0, vertex_buffer.slice(..));
    pass.draw(0..vertices.len() as u32, 0..1);
    1
}

fn to_vertices(commands: &[GeoCommand]) -> Vec<GeoVertex> {
    let mut verts: Vec<GeoVertex> = Vec::new();
    for cmd in commands {
        match cmd {
            GeoCommand::Triangle {
                x1, y1, x2, y2, x3, y3, r, g, b, a, ..
            } => {
                let color = [*r, *g, *b, *a];
                verts.push(GeoVertex { position: [*x1, *y1], color });
                verts.push(GeoVertex { position: [*x2, *y2], color });
                verts.push(GeoVertex { position: [*x3, *y3], color });
            }
            GeoCommand::LineSeg {
                x1, y1, x2, y2, thickness, r, g, b, a, ..
            } => {
                let dx = x2 - x1;
                let dy = y2 - y1;
                let len = (dx * dx + dy * dy).sqrt();
                if len < 1e-8 {
                    continue;
                }
                let half = thickness * 0.5;
                let nx = -dy / len * half;
                let ny = dx / len * half;
                let color = [*r, *g, *b, *a];
                let a0 = GeoVertex { position: [x1 + nx, y1 + ny], color };
                let b0 = GeoVertex { position: [x1 - nx, y1 - ny], color };
                let c0 = GeoVertex { position: [x2 - nx, y2 - ny], color };
                let d0 = GeoVertex { position: [x2 + nx, y2 + ny], color };
                verts.push(a0);
                verts.push(b0);
                verts.push(c0);
                verts.push(a0);
                verts.push(c0);
                verts.push(d0);
            }
        }
    }
    verts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn geo_vertex_is_24_bytes() {
        // position (2 * f32 = 8) + color (4 * f32 = 16) = 24 bytes
        assert_eq!(std::mem::size_of::<GeoVertex>(), 24);
    }

    #[test]
    fn line_quad_geometry_is_correct() {
        // Verify the perpendicular math for a horizontal line
        let (x1, y1, x2, y2) = (0.0f32, 0.0, 10.0, 0.0);
        let thickness = 2.0f32;
        let dx = x2 - x1;
        let dy = y2 - y1;
        let len = (dx * dx + dy * dy).sqrt();
        let half = thickness * 0.5;
        let nx = -dy / len * half;
        let ny = dx / len * half;

        // For a horizontal line, perpendicular is vertical
        assert!((nx - 0.0).abs() < 1e-6, "nx should be 0 for horizontal line");
        assert!((ny - 1.0).abs() < 1e-6, "ny should be 1 for horizontal line");
    }

    #[test]
    fn diagonal_line_perpendicular() {
        let (x1, y1, x2, y2) = (0.0f32, 0.0, 10.0, 10.0);
        let thickness = 2.0f32;
        let dx = x2 - x1;
        let dy = y2 - y1;
        let len = (dx * dx + dy * dy).sqrt();
        let half = thickness * 0.5;
        let nx = -dy / len * half;
        let ny = dx / len * half;

        // Perpendicular length should equal half-thickness
        let perp_len = (nx * nx + ny * ny).sqrt();
        assert!((perp_len - 1.0).abs() < 1e-6, "perpendicular length should be half-thickness");
    }
}
