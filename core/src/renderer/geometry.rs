/// Shapes: colored triangles, thick lines and ellipses without textures.
///
/// A layer of their own has four samples per pixel, and goes over the surface. So edges are smooth, shapes that touch
/// leave no seam, and sprites stay as they are. The area of a mask is drawn straight into the stencil, which has one sample.
///
/// A layer costs two render passes. Lines and ellipses that do not touch need none: their shader works out how much of a
/// pixel they cover. Foam, shadows, glows, sparks and ropes are such shapes, and a game has many of them. For the others, a
/// layer is only as large as the shapes in it.
///
/// In a layer, lines and ellipses are triangles too, with the corners that a ring has. Only then do a disc and its ring
/// agree about every sample, because a GPU rounds corners.

use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use super::camera::Camera2D;
use super::depth_stencil::Stencil;
use super::frame::GeoCommand;
use super::gpu::GpuContext;
use super::scene::Cost;
use super::sprite::Phase;

/// Per-vertex data for the geometry pipeline: position + RGBA color, and the way from the middle of an ellipse to this
/// corner of its rectangle, which is 0 for other shapes.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct GeoVertex {
    pub position: [f32; 2],
    pub color: [f32; 4],
    pub reach: [f32; 2],
}

/// Lines that are compared in pairs. With more of them, all go into a layer.
const MOST_LINES: usize = 128;

/// Whether shapes that are drawn at once need a layer with four samples per pixel: if one of them is a triangle, or if two
/// lines touch. The shader works out how much of a pixel each of the others covers. As `needLayer` in runtime/browser/plan.ts.
pub(super) fn needs_layer(shapes: &[GeoCommand]) -> bool {
    let mut lines: Vec<Line> = Vec::new();
    for shape in shapes {
        match *shape {
            GeoCommand::Triangle { .. } => return true,
            GeoCommand::LineSeg { x1, y1, x2, y2, thickness, .. } => lines.push(Line::new([x1, y1, x2, y2, thickness].map(f64::from))),
            GeoCommand::Ellipse { .. } => {}
        }
    }
    lines.len() > MOST_LINES || lines.iter().enumerate().any(|(i, a)| lines[..i].iter().any(|b| a.touches(b)))
}

/// Its middle, the way along it with a length of 1, and half of its length and thickness.
struct Line {
    middle: [f64; 2],
    way: [f64; 2],
    length: f64,
    thickness: f64,
}

/// Units between two sides that still count as one.
const GAP: f64 = 0.05;
/// A line that goes on with a bend of less than 45 degrees has an open seam at the bend.
const BEND: f64 = std::f64::consts::FRAC_1_SQRT_2;

impl Line {
    fn new([x1, y1, x2, y2, thickness]: [f64; 5]) -> Self {
        let half = [(x2 - x1) / 2.0, (y2 - y1) / 2.0];
        let length = dot(half, half).sqrt();
        let way = if length > 0.0 { half.map(|n| n / length) } else { [0.0; 2] };
        Self { middle: [x1 + half[0], y1 + half[1]], way, length, thickness: thickness.abs() / 2.0 }
    }

    /// Whether two lines touch without covering each other: with their sides, with an end at a side, or where one goes on
    /// as the other ends. Two soft edges in one place would let what is behind them through.
    fn touches(&self, other: &Self) -> bool {
        let (a, b) = (self, other);
        let to = [b.middle[0] - a.middle[0], b.middle[1] - a.middle[1]];
        let (turn, lean) = (dot(a.way, b.way), a.way[0] * b.way[1] - a.way[1] * b.way[0]);
        if turn.abs() > BEND {
            // The end of a that is nearer to b, and the end of b that is nearer to a
            let s = if dot(a.way, to) < 0.0 { -a.length } else { a.length };
            let t = if dot(b.way, to) < 0.0 { b.length } else { -b.length };
            let apart = |i: usize| (to[i] + b.way[i] * t - a.way[i] * s).abs();
            if s * t * turn < 0.0 && apart(0) < GAP && apart(1) < GAP {
                return true;
            }
        }
        let is_along = lean.abs() < 1e-3;
        if !is_along && turn.abs() > 1e-3 {
            return false;
        }
        // How far apart their middles are along a and across it, and how far they are when the lines touch
        let (along, across) = (dot(a.way, to).abs(), (a.way[0] * to[1] - a.way[1] * to[0]).abs());
        let (b_along, b_across) = if is_along { (b.length, b.thickness) } else { (b.thickness, b.length) };
        let (most_along, most_across) = (a.length + b_along, a.thickness + b_across);
        ((across - most_across).abs() < GAP && along < most_along - GAP) || ((along - most_along).abs() < GAP && across < most_across - GAP)
    }
}

fn dot(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// A part of a surface for the vertex buffer, in pixels: its corner, its size, and the size of the surface.
#[repr(C)]
#[derive(Copy, Clone, Debug, PartialEq, Pod, Zeroable)]
pub(super) struct Part {
    corner: [f32; 2],
    size: [f32; 2],
    surface: [f32; 2],
}

/// The pixels that corners can touch, or none if they are all outside. As `boxOf` in runtime/browser/plan.ts.
fn part_of(corners: &[GeoVertex], view_proj: &[f32; 16], surface: [u32; 2]) -> Option<Part> {
    let (mut low, mut high) = ([f32::INFINITY; 2], [f32::NEG_INFINITY; 2]);
    for GeoVertex { position, .. } in corners {
        for i in 0..2 {
            low[i] = low[i].min(position[i]);
            high[i] = high[i].max(position[i]);
        }
    }
    let [width, height] = surface.map(|n| n as f32);
    let across = |x: f32| (x * view_proj[0] + view_proj[12] + 1.0) / 2.0 * width;
    let down = |y: f32| (1.0 - y * view_proj[5] - view_proj[13]) / 2.0 * height;
    // A pixel more on each side, because a GPU rounds corners
    let corner = [(across(low[0]).floor() - 1.0).max(0.0), (down(low[1]).floor() - 1.0).max(0.0)];
    let end = [(across(high[0]).ceil() + 1.0).min(width), (down(high[1]).ceil() + 1.0).min(height)];
    let size = [end[0] - corner[0], end[1] - corner[1]];
    (size[0] > 0.0 && size[1] > 0.0).then_some(Part { corner, size, surface: [width, height] })
}

/// Sides of a layer grow in steps of so many pixels, so that one that moves does not get a new texture in every frame.
const LAYER_STEP: u32 = 128;
/// After so many frames, a layer that was twice as large as needed in all of them shrinks.
const LAYER_FRAMES: u32 = 300;

/// How large the texture of a layer is. As in runtime/browser/plan.ts.
#[derive(Default)]
struct LayerSize {
    size: [u32; 2],
    most: [u32; 2],
    frames: u32,
}

impl LayerSize {
    /// Make room for a box.
    fn grow(&mut self, needed: [u32; 2], surface: [u32; 2]) {
        for i in 0..2 {
            let steps = surface[i].min(needed[i].div_ceil(LAYER_STEP) * LAYER_STEP);
            self.most[i] = self.most[i].max(steps);
            self.size[i] = surface[i].min(self.size[i].max(steps));
        }
    }

    /// Call once in each frame, before its boxes.
    fn next_frame(&mut self) {
        self.frames += 1;
        if self.frames < LAYER_FRAMES {
            return;
        }
        let area = |[width, height]: [u32; 2]| u64::from(width) * u64::from(height);
        if area(self.most) * 2 <= area(self.size) {
            self.size = self.most;
        }
        (self.most, self.frames) = ([0; 2], 0);
    }
}

/// Samples per pixel of a layer. WebGPU has four on every device, and no other number.
const SAMPLES: u32 = 4;

/// The layer of one surface. It is made when it is first needed, and again when it has to be larger or can be smaller.
#[derive(Default)]
pub struct ShapeLayer {
    size: LayerSize,
    layer: Option<Layer>,
    /// The part of the surface that it covers now.
    part: Option<Part>,
}

impl ShapeLayer {
    /// Give memory back that no frame needed for a while. Call once in each frame.
    pub(super) fn next_frame(&mut self) {
        self.size.next_frame();
        if self.layer.as_ref().is_some_and(|layer| layer.size != self.size.size) {
            self.layer = None;
        }
    }

    /// The size of its texture, which is 0 by 0 while there is none.
    pub fn size(&self) -> [u32; 2] {
        self.layer.as_ref().map_or([0; 2], |layer| layer.size)
    }
}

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
    /// Draw straight into a surface. Made when they are first needed.
    pipelines: HashMap<(Direct, Stencil), wgpu::RenderPipeline>,
    /// The matrices of the world and of the screen.
    views: [[f32; 16]; 2],
}

/// What is drawn into a surface without four samples.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Direct {
    /// The area of a mask.
    Area,
    /// A layer that has the shapes.
    Layer,
    /// Lines and ellipses.
    Cover,
}

const VERTEX_LAYOUT: wgpu::VertexBufferLayout = wgpu::VertexBufferLayout {
    array_stride: std::mem::size_of::<GeoVertex>() as wgpu::BufferAddress,
    step_mode: wgpu::VertexStepMode::Vertex,
    attributes: &wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4, 2 => Float32x2],
};

const PART_LAYOUT: wgpu::VertexBufferLayout = wgpu::VertexBufferLayout {
    array_stride: std::mem::size_of::<Part>() as wgpu::BufferAddress,
    step_mode: wgpu::VertexStepMode::Instance,
    attributes: &wgpu::vertex_attr_array![3 => Float32x4, 4 => Float32x2],
};

/// A shape as a game packs it, which needs no layer.
const COVER_LAYOUT: wgpu::VertexBufferLayout = wgpu::VertexBufferLayout {
    array_stride: std::mem::size_of::<[f32; 12]>() as wgpu::BufferAddress,
    step_mode: wgpu::VertexStepMode::Instance,
    attributes: &wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4, 2 => Float32x4],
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
            layout: &camera_layout, entry_points: ["vs_part", "fs_main"], buffers: &[VERTEX_LAYOUT, PART_LAYOUT],
            blend: wgpu::BlendState::ALPHA_BLENDING, stencil: Stencil::Absent, samples: SAMPLES,
        });
        Self { camera_layout, layer_layout, shader, format, shapes, pipelines: HashMap::new(), views: [[0.0; 16]; 2] }
    }

    fn pipeline(&mut self, device: &wgpu::Device, what: Direct, stencil: Stencil) -> &wgpu::RenderPipeline {
        self.pipelines.entry((what, stencil)).or_insert_with(|| {
            let shapes = |entry_points, buffers| Look {
                layout: &self.camera_layout, entry_points, buffers,
                blend: wgpu::BlendState::ALPHA_BLENDING, stencil, samples: 1,
            };
            let look = match what {
                Direct::Area => shapes(["vs_main", "fs_area"], &[VERTEX_LAYOUT]),
                Direct::Cover => shapes(["vs_cover", "fs_cover"], &[COVER_LAYOUT]),
                Direct::Layer => Look {
                    layout: &self.layer_layout, entry_points: ["vs_layer", "fs_layer"], buffers: &[PART_LAYOUT],
                    blend: wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING, stencil, samples: 1,
                },
            };
            create_pipeline(device, &self.shader, self.format, look)
        })
    }

    /// Say how the camera sees the world and the screen, to find the parts of a surface that shapes cover.
    pub(super) fn set_views(&mut self, world: &Camera2D) {
        let screen = Camera2D { viewport_size: world.viewport_size, ..Default::default() };
        self.views = [world.view_proj(), screen.view_proj()];
    }

    /// Draw shapes into the layer of a surface of this size, in a render pass of its own. What was in it is gone. Does
    /// nothing if they are all outside.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn draw_layer(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        camera_bind_group: &wgpu::BindGroup,
        screen_space: bool,
        commands: &[GeoCommand],
        size: [u32; 2],
        ShapeLayer { size: room, layer, part: covered }: &mut ShapeLayer,
    ) -> Cost {
        let corners = to_vertices(commands, true);
        *covered = part_of(&corners, &self.views[usize::from(screen_space)], size);
        let Some(part) = covered else { return Cost::default() };
        room.grow(part.size.map(|n| n as u32), size);
        if layer.as_ref().is_some_and(|layer| layer.size != room.size) {
            *layer = None; // Free the old one first
        }
        let Layer { samples, mean, .. } = layer.get_or_insert_with(|| self.create_layer(device, room.size));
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
        pass.set_viewport(0.0, 0.0, part.size[0], part.size[1], 0.0, 1.0);
        pass.set_vertex_buffer(1, vertex_buffer(device, &[*part]).slice(..));
        Cost { render_passes: 1, draws: draw(device, &mut pass, &self.shapes, camera_bind_group, &corners) }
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

    /// Draw shapes in a render pass, whose attachment is used as `stencil` says. If they need a layer, it must have
    /// them already, and goes over the surface. Returns the draw calls.
    pub(super) fn draw_shapes(
        &mut self,
        device: &wgpu::Device,
        pass: &mut wgpu::RenderPass<'_>,
        camera_bind_group: &wgpu::BindGroup,
        commands: &[GeoCommand],
        layer: &ShapeLayer,
        stencil: Stencil,
    ) -> u32 {
        if !needs_layer(commands) {
            pass.set_pipeline(self.pipeline(device, Direct::Cover, stencil));
            pass.set_bind_group(0, camera_bind_group, &[]);
            pass.set_vertex_buffer(0, vertex_buffer(device, &commands.iter().map(packed).collect::<Vec<_>>()).slice(..));
            pass.draw(0..6, 0..commands.len() as u32);
            return 1;
        }
        let (Some(Layer { group, .. }), Some(part)) = (&layer.layer, &layer.part) else { return 0 };
        pass.set_pipeline(self.pipeline(device, Direct::Layer, stencil));
        pass.set_bind_group(0, group, &[]);
        pass.set_vertex_buffer(0, vertex_buffer(device, &[*part]).slice(..));
        pass.draw(0..6, 0..1);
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
        draw(device, pass, self.pipeline(device, Direct::Area, stencil), camera_bind_group, &to_vertices(commands, false))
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

fn vertex_buffer<T: Pod>(device: &wgpu::Device, contents: &[T]) -> wgpu::Buffer {
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("geom_vertex_buffer"),
        contents: bytemuck::cast_slice(contents),
        usage: wgpu::BufferUsages::VERTEX,
    })
}

/// Draw triangles. Returns the draw calls.
fn draw(
    device: &wgpu::Device, pass: &mut wgpu::RenderPass<'_>, pipeline: &wgpu::RenderPipeline,
    camera_bind_group: &wgpu::BindGroup, corners: &[GeoVertex],
) -> u32 {
    if corners.is_empty() {
        return 0;
    }
    pass.set_pipeline(pipeline);
    pass.set_bind_group(0, camera_bind_group, &[]);
    pass.set_vertex_buffer(0, vertex_buffer(device, corners).slice(..));
    pass.draw(0..corners.len() as u32, 0..1);
    1
}

/// The numbers of runtime/host/layout.ts, which vs_cover reads.
fn packed(shape: &GeoCommand) -> [f32; 12] {
    match *shape {
        GeoCommand::Triangle { x1, y1, x2, y2, x3, y3, r, g, b, a, .. } => [0.0, 0.0, r, g, b, a, x1, y1, x2, y2, x3, y3],
        GeoCommand::LineSeg { x1, y1, x2, y2, thickness, r, g, b, a, .. } => [1.0, 0.0, r, g, b, a, x1, y1, x2, y2, thickness, 0.0],
        GeoCommand::Ellipse { x, y, rx, ry, r, g, b, a, .. } => [2.0, 0.0, r, g, b, a, x, y, rx, ry, 0.0, 0.0],
    }
}

/// `needs_corners`: ellipses become triangles.
fn to_vertices(commands: &[GeoCommand], needs_corners: bool) -> Vec<GeoVertex> {
    let mut verts: Vec<GeoVertex> = Vec::new();
    for cmd in commands {
        match *cmd {
            GeoCommand::Triangle { x1, y1, x2, y2, x3, y3, r, g, b, a, .. } => {
                let color = [r, g, b, a];
                verts.extend([[x1, y1], [x2, y2], [x3, y3]].map(|position| GeoVertex { position, color, reach: [0.0; 2] }));
            }
            GeoCommand::LineSeg { x1, y1, x2, y2, thickness, r, g, b, a, .. } => {
                let dx = x2 - x1;
                let dy = y2 - y1;
                let len = (dx * dx + dy * dy).sqrt();
                if len < 1e-8 {
                    continue;
                }
                let half = thickness * 0.5;
                let nx = -dy / len * half;
                let ny = dx / len * half;
                let color = [r, g, b, a];
                let corners = [[x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x2 - nx, y2 - ny], [x2 + nx, y2 + ny]];
                verts.extend(QUAD.map(|i| GeoVertex { position: corners[i], color, reach: [0.0; 2] }));
            }
            GeoCommand::Ellipse { x, y, rx, ry, r, g, b, a, .. } if needs_corners => {
                // The corners of `band` in runtime/ui/shapes.ts, which makes rings
                let sides = (std::f64::consts::TAU * f64::from(rx.abs().max(ry.abs())).sqrt()).ceil().clamp(64.0, 1024.0) as u32;
                let color = [r, g, b, a];
                let at = |i: u32| {
                    let (sin, cos) = (std::f64::consts::TAU / f64::from(sides) * f64::from(i)).sin_cos();
                    let place = |middle, way, radius| (f64::from(middle) + way * f64::from(radius)) as f32;
                    [place(x, cos, rx), place(y, sin, ry)]
                };
                verts.extend((0..sides).flat_map(|i| [[x, y], at(i), at(i + 1)]).map(|position| GeoVertex { position, color, reach: [0.0; 2] }));
            }
            GeoCommand::Ellipse { x, y, rx, ry, r, g, b, a, .. } => {
                let (rx, ry) = (rx.abs(), ry.abs());
                let corners = [[-rx, -ry], [rx, -ry], [rx, ry], [-rx, ry]];
                verts.extend(QUAD.map(|i| GeoVertex { position: [x, y], color: [r, g, b, a], reach: corners[i] }));
            }
        }
    }
    verts
}

/// The corners of the two triangles of a rectangle.
const QUAD: [usize; 6] = [0, 1, 2, 0, 2, 3];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn geo_vertex_is_32_bytes() {
        // position (2 * f32 = 8) + color (4 * f32 = 16) + reach (2 * f32 = 8) = 32 bytes
        assert_eq!(std::mem::size_of::<GeoVertex>(), 32);
    }

    fn line([x1, y1, x2, y2]: [f32; 4], thickness: f32) -> GeoCommand {
        GeoCommand::LineSeg { x1, y1, x2, y2, thickness, r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer: 0, mask: 0 }
    }

    /// The same list is in runtime/browser/browser.test.ts.
    #[test]
    fn lines_need_a_layer_only_when_two_of_them_touch() {
        let first = [0.0, 0.0, 100.0, 0.0];
        for (name, other, thickness, touch) in [
            ("crosses", [50.0, -20.0, 50.0, 20.0], 4.0, false),
            ("lies on it", first, 4.0, false),
            ("a part of its side", [20.0, 4.0, 40.0, 4.0], 4.0, true),
            ("its side, the other way round", [100.0, -3.0, 0.0, -3.0], 2.0, true),
            ("beside it with a gap", [0.0, 5.0, 100.0, 5.0], 4.0, false),
            ("only a corner", [100.0, 4.0, 200.0, 4.0], 4.0, false),
            ("goes on", [100.0, 0.0, 150.0, 0.0], 4.0, true),
            ("goes on, drawn backwards", [-50.0, 0.0, 0.0, 0.0], 9.0, true),
            ("goes on with a bend", [100.0, 0.0, 150.0, 20.0], 4.0, true),
            ("goes back sharply", [100.0, 0.0, 20.0, 30.0], 4.0, false),
            ("a right corner", [100.0, 0.0, 100.0, 50.0], 4.0, false),
            ("ends at its side", [50.0, 2.0, 50.0, 40.0], 4.0, true),
            ("ends in its middle", [50.0, 0.0, 50.0, 40.0], 4.0, false),
        ] {
            for pair in [[line(first, 4.0), line(other, thickness)], [line(other, thickness), line(first, 4.0)]] {
                assert_eq!(needs_layer(&pair), touch, "{name}");
            }
        }
        let rain = |count: u32| (0..count).map(|i| line([i as f32 * 9.0, 0.0, i as f32 * 9.0 + 3.0, 20.0], 1.0)).collect::<Vec<_>>();
        assert!(!needs_layer(&rain(128)) && needs_layer(&rain(129)), "too many to compare");
    }

    #[test]
    fn a_triangle_needs_a_layer_and_makes_triangles_of_the_ellipses_with_it() {
        let ellipse = GeoCommand::Ellipse { x: 5.0, y: 6.0, rx: -2.0, ry: 1.0, r: 1.0, g: 0.5, b: 0.25, a: 0.75, layer: 3, mask: 0 };
        let triangle = GeoCommand::Triangle {
            x1: 0.0, y1: 0.0, x2: 1.0, y2: 0.0, x3: 0.0, y3: 1.0, r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer: 0, mask: 0,
        };
        let rope = line([0.0, 0.0, 9.0, 0.0], 1.0);
        assert!(!needs_layer(&[ellipse.clone(), ellipse.clone(), rope.clone()]));
        assert!(needs_layer(&[ellipse.clone(), triangle]));
        assert_eq!(packed(&ellipse), [2.0, 0.0, 1.0, 0.5, 0.25, 0.75, 5.0, 6.0, -2.0, 1.0, 0.0, 0.0]);
        assert_eq!(packed(&rope), [1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 9.0, 0.0, 1.0, 0.0]);
        // In the area of a mask, a rectangle
        let corners: Vec<_> = to_vertices(&[ellipse.clone(), rope], false).iter().map(|v| (v.position, v.reach)).collect();
        assert_eq!(corners.len(), 12);
        assert_eq!((corners[0], corners[2]), (([5.0, 6.0], [-2.0, -1.0]), ([5.0, 6.0], [2.0, 1.0])));
        assert_eq!(corners[6], ([0.0, 0.5], [0.0, 0.0]));
        let corners = to_vertices(&[ellipse], true);
        assert_eq!(corners.len(), 64 * 3);
        assert!(corners.iter().all(|v| v.reach == [0.0; 2]));
        assert_eq!((corners[1].position, corners[0].position), ([3.0, 6.0], [5.0, 6.0]));
    }

    #[test]
    fn a_part_has_all_corners_and_stays_on_the_surface() {
        // Two units of the world are three pixels, and it begins at (10, 20)
        let camera = Camera2D { x: 10.0, y: 20.0, zoom: 1.5, viewport_size: [300.0, 150.0] };
        let part = |[x1, y1, x2, y2]: [f32; 4]| part_of(&to_vertices(&[line([x1, y1, x2, y2], 2.0)], true), &camera.view_proj(), [300, 150]);
        let at = |x: f32, y: f32, width: f32, height: f32| Some(Part { corner: [x, y], size: [width, height], surface: [300.0, 150.0] });
        assert_eq!(part([30.5, 41.2, 50.5, 41.2]), at(29.0, 29.0, 33.0, 6.0));
        assert_eq!(part([0.0, 21.2, 500.0, 21.2]), at(0.0, 0.0, 300.0, 5.0));
        assert_eq!(part([0.0, 0.0, 5.0, 0.0]), None);
        assert_eq!(part([300.0, 41.0, 400.0, 41.0]), None);
    }

    /// The same numbers are in runtime/browser/browser.test.ts.
    #[test]
    fn a_layer_grows_at_once_and_shrinks_after_a_while() {
        let (mut layer, surface) = (LayerSize::default(), [1000, 600]);
        layer.grow([20, 130], surface);
        assert_eq!(layer.size, [128, 256]);
        layer.grow([900, 50], surface);
        assert_eq!(layer.size, [1000, 256]);
        let mut play = |frames: u32, needed: [u32; 2], surface| {
            for _ in 0..frames {
                layer.next_frame();
                layer.grow(needed, surface);
            }
            layer.size
        };
        assert_eq!(play(299, [20, 20], surface), [1000, 256]);
        assert_eq!(play(301, [20, 20], surface), [128, 128]);
        // Less than twice as large is not worth a new one
        assert_eq!(play(1, [256, 128], surface), [256, 128]);
        assert_eq!(play(700, [200, 100], surface), [256, 128]);
        assert_eq!(play(1, [200, 100], [180, 90]), [180, 90]);
        assert_eq!(play(600, [0, 0], [180, 90]), [0, 0]);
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
