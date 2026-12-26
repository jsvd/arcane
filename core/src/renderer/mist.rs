//! Mist on a floor that makes way for whoever walks through it. `drawMist()` in runtime/rendering/mist.ts packs the numbers
//! for the shaders, for this renderer and for that of a page (runtime/browser/mist.ts), so there is little to work out here.

use std::cell::RefCell;
use std::collections::HashMap;

use wgpu::util::DeviceExt;

use super::camera::Camera2D;
use super::depth_stencil::Stencil;
use super::material::lighting_layout;
use super::space_light::PlaceInstance;
use super::sprite::{Phase, SpriteCommand, SpriteInstance, SpriteShader, BLEND_ALPHA, BLEND_HIGHEST};
use super::texture::TextureStore;

/// The mist of a frame. It mirrors `Mist` in runtime/host/types.ts, which says what each part is.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mist {
    pub layer: i32,
    pub fresh: bool,
    pub cells: [u32; 2],
    pub walls: Vec<u8>,
    /// `AirStep` of shaders/mist_air.wgsl, one after the other.
    pub steps: Vec<Vec<f32>>,
    pub dots: [u32; 2],
    /// `MistLook` of shaders/mist.wgsl.
    pub look: Vec<f32>,
    pub view: [f32; 3],
    pub ambient: [f32; 3],
}

/// Numbers of an `AirStep` and a `MistLook`. As in runtime/rendering/mist.ts.
pub const STEP_FLOATS: usize = 12 + 32 * 8 + 4 * 4;
pub const LOOK_FLOATS: usize = 20;

/// Rounds that spread the pressure. The last pressure is the first guess, so a few are enough.
const ROUNDS: usize = 16;
const NOISE: [u32; 2] = [128, 128];
const REACH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R16Float;
const PICTURE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const AIR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const NUMBER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::R32Float;

/// The air over an area. Of two textures, one is read while the other is written.
struct Air {
    cells: [u32; 2],
    walls: Vec<u8>,
    wall_texture: wgpu::Texture,
    wall_view: wgpu::TextureView,
    /// Speed and mist. The first is what is true between two steps.
    flow: [wgpu::TextureView; 2],
    ways: [wgpu::TextureView; 2],
    /// Which of the ways are true.
    newest: usize,
    pressure: [wgpu::TextureView; 2],
    gain: wgpu::TextureView,
}

/// Where lines of sight end, and the mist. They are larger than its dots, so that they seldom change.
struct Canvas {
    size: [u32; 2],
    reach: wgpu::TextureView,
    picture: wgpu::TextureView,
    over: wgpu::BindGroup,
}

/// Entry points of mist_air.wgsl.
struct AirPipelines {
    carry: wgpu::ComputePipeline,
    measure: wgpu::ComputePipeline,
    spread: wgpu::ComputePipeline,
    settle: wgpu::ComputePipeline,
    fill: wgpu::ComputePipeline,
    noise: wgpu::ComputePipeline,
}

/// Made with the first mist, so that other games pay nothing.
pub(super) struct MistPipeline {
    air_pipelines: AirPipelines,
    module: wgpu::ShaderModule,
    /// Draws sprites in space into `Canvas::reach`.
    reach: SpriteShader,
    picture: wgpu::RenderPipeline,
    picture_layout: wgpu::BindGroupLayout,
    over_layout: wgpu::BindGroupLayout,
    over_pipeline_layout: wgpu::PipelineLayout,
    /// Put the picture over a surface, by how its attachment is used.
    over: RefCell<HashMap<Stencil, wgpu::RenderPipeline>>,
    format: wgpu::TextureFormat,
    smooth: wgpu::Sampler,
    repeating: wgpu::Sampler,
    look: wgpu::Buffer,
    look_group: wgpu::BindGroup,
    camera: wgpu::Buffer,
    camera_group: wgpu::BindGroup,
    /// Lights of the mist, apart from those of the sprites, because a frame can have mist without them.
    pub space: wgpu::Buffer,
    pub space_layout: wgpu::BindGroupLayout,
    /// For groups that a pipeline has and its shader does not use.
    nothing: wgpu::BindGroup,
    noise: Option<wgpu::TextureView>,
    air: Option<Air>,
    canvas: Option<Canvas>,
}

/// What the mist needs of the renderer to draw the sprites that hide it.
pub(super) struct ReachSprites<'a> {
    pub textures: &'a TextureStore,
    pub sprites: &'a [SpriteCommand],
    /// Lights for group 2.
    pub lights: &'a wgpu::BindGroup,
    /// Vertices and indices of a square.
    pub quad: (&'a wgpu::Buffer, &'a wgpu::Buffer),
}

fn uniform(device: &wgpu::Device, label: &str, size: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size: size as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn bind(device: &wgpu::Device, layout: &wgpu::BindGroupLayout, entries: &[(u32, wgpu::BindingResource<'_>)]) -> wgpu::BindGroup {
    let entries: Vec<_> = entries.iter().map(|(binding, resource)| wgpu::BindGroupEntry { binding: *binding, resource: resource.clone() }).collect();
    device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("mist_bind_group"), layout, entries: &entries })
}

fn texture(device: &wgpu::Device, label: &str, format: wgpu::TextureFormat, [width, height]: [u32; 2], usage: wgpu::TextureUsages) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: usage | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

/// The bindings of mist.wgsl in group 3. They come after those of a material, which the same module has.
fn layout(device: &wgpu::Device, bindings: &[(u32, wgpu::BindingType)]) -> wgpu::BindGroupLayout {
    let entries: Vec<_> = bindings.iter().map(|&(binding, ty)| wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::VERTEX_FRAGMENT, ty, count: None,
    }).collect();
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some("mist_bind_group_layout"), entries: &entries })
}

const BUFFER: wgpu::BindingType = wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None };
const SAMPLER: wgpu::BindingType = wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering);
const TEXTURE: wgpu::BindingType = wgpu::BindingType::Texture {
    sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
};

impl MistPipeline {
    pub fn new(
        device: &wgpu::Device, format: wgpu::TextureFormat, camera_layout: &wgpu::BindGroupLayout, texture_layout: &wgpu::BindGroupLayout,
        space_size: u64,
    ) -> Self {
        let air = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mist_air_shader"), source: wgpu::ShaderSource::Wgsl(include_str!("shaders/mist_air.wgsl").into()),
        });
        let compute = |entry_point| device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some(entry_point), layout: None, module: &air, entry_point: Some(entry_point), compilation_options: Default::default(), cache: None,
        });
        let air_pipelines = AirPipelines {
            carry: compute("carry"), measure: compute("measure"), spread: compute("spread"), settle: compute("settle"),
            fill: compute("fill"), noise: compute("noise"),
        };

        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mist_shader"), source: wgpu::ShaderSource::Wgsl(wgsl!("sprite", "material", "space_light", "mist").into()),
        });
        let none = layout(device, &[]);
        let look_layout = layout(device, &[(8, BUFFER)]);
        let picture_layout = layout(device, &[(8, BUFFER), (9, SAMPLER), (10, SAMPLER), (11, TEXTURE), (12, TEXTURE), (13, TEXTURE), (14, TEXTURE)]);
        let over_layout = layout(device, &[(8, BUFFER), (9, SAMPLER), (15, TEXTURE)]);
        let space_layout = lighting_layout(device, true);
        let pipeline_layout = |groups: &[&wgpu::BindGroupLayout]| device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("mist_pipeline_layout"), bind_group_layouts: groups, push_constant_ranges: &[],
        });
        let reach = SpriteShader::with_places(
            "mist_reach", pipeline_layout(&[camera_layout, texture_layout, &space_layout, &look_layout]), module.clone(),
            ["vs_reach", "fs_reach", "fs_reach"], REACH_FORMAT,
        );
        let picture = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mist_picture_pipeline"),
            layout: Some(&pipeline_layout(&[&none, &none, &space_layout, &picture_layout])),
            vertex: wgpu::VertexState { module: &module, entry_point: Some("vs_mist"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("fs_mist"), targets: &[Some(PICTURE_FORMAT.into())], compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });

        let sampler = |address_mode| device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("mist_sampler"), address_mode_u: address_mode, address_mode_v: address_mode,
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default()
        });
        let look = uniform(device, "mist_look_buffer", LOOK_FLOATS * 4);
        let camera = uniform(device, "mist_camera_buffer", 64);
        Self {
            look_group: bind(device, &look_layout, &[(8, look.as_entire_binding())]),
            camera_group: bind(device, camera_layout, &[(0, camera.as_entire_binding())]),
            nothing: bind(device, &none, &[]),
            over_pipeline_layout: pipeline_layout(&[camera_layout, &none, &none, &over_layout]),
            space: uniform(device, "mist_light_buffer", space_size as usize),
            smooth: sampler(wgpu::AddressMode::ClampToEdge),
            repeating: sampler(wgpu::AddressMode::Repeat),
            over: RefCell::default(),
            air_pipelines, module, reach, picture, picture_layout, over_layout, format, look, camera, space_layout,
            noise: None, air: None, canvas: None,
        }
    }

    fn compute(
        &self, device: &wgpu::Device, pass: &mut wgpu::ComputePass<'_>, pipeline: &wgpu::ComputePipeline,
        resources: &[(u32, wgpu::BindingResource<'_>)], [w, h]: [u32; 2],
    ) {
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bind(device, &pipeline.get_bind_group_layout(0), resources), &[]);
        pass.dispatch_workgroups(w.div_ceil(8), h.div_ceil(8), 1);
    }

    fn create_air(&mut self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, cells: [u32; 2]) -> Air {
        let storage = |label, format, size| texture(device, label, format, size, wgpu::TextureUsages::STORAGE_BINDING).create_view(&Default::default());
        let pair = |label, format| [storage(label, format, cells), storage(label, format, cells)];
        let wall_texture = texture(device, "mist_walls", wgpu::TextureFormat::R8Unorm, cells, wgpu::TextureUsages::COPY_DST);
        let air = Air {
            cells,
            walls: Vec::new(),
            wall_view: wall_texture.create_view(&Default::default()),
            wall_texture,
            flow: pair("mist_flow", AIR_FORMAT),
            ways: pair("mist_ways", AIR_FORMAT),
            newest: 0,
            pressure: pair("mist_pressure", NUMBER_FORMAT),
            gain: storage("mist_gain", NUMBER_FORMAT, cells),
        };
        let first = self.noise.is_none();
        let noise = self.noise.take().unwrap_or_else(|| storage("mist_noise", wgpu::TextureFormat::Rgba8Unorm, NOISE));
        let mut pass = encoder.begin_compute_pass(&Default::default());
        self.compute(device, &mut pass, &self.air_pipelines.fill, &[(7, view(&air.flow[0]))], cells);
        if first {
            self.compute(device, &mut pass, &self.air_pipelines.noise, &[(10, view(&noise))], NOISE);
        }
        drop(pass);
        self.noise = Some(noise);
        air
    }

    fn advance(&self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, air: &mut Air, step: &[f32]) {
        let now = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("mist_step_buffer"), contents: bytemuck::cast_slice(step), usage: wgpu::BufferUsages::UNIFORM,
        });
        let now = || now.as_entire_binding();
        let AirPipelines { carry, measure, spread, settle, .. } = &self.air_pipelines;
        let Air { cells, flow, ways, pressure, gain, .. } = &*air;
        let walls = || (6, view(&air.wall_view));
        let mut pass = encoder.begin_compute_pass(&Default::default());
        self.compute(device, &mut pass, carry, &[
            (0, now()), (1, wgpu::BindingResource::Sampler(&self.smooth)), (2, view(&flow[0])), (3, view(&ways[air.newest])), walls(),
            (7, view(&flow[1])), (8, view(&ways[1 - air.newest])),
        ], *cells);
        self.compute(device, &mut pass, measure, &[(0, now()), (2, view(&flow[1])), walls(), (9, view(gain))], *cells);
        for round in 0..ROUNDS {
            let resources = [(4, view(&pressure[round % 2])), (5, view(gain)), walls(), (9, view(&pressure[1 - round % 2]))];
            self.compute(device, &mut pass, spread, &resources, *cells);
        }
        self.compute(device, &mut pass, settle, &[(0, now()), (2, view(&flow[1])), (4, view(&pressure[ROUNDS % 2])), walls(), (7, view(&flow[0]))], *cells);
        drop(pass);
        air.newest = 1 - air.newest;
    }

    fn create_canvas(&self, device: &wgpu::Device, dots: [u32; 2]) -> Canvas {
        let before = self.canvas.as_ref().map_or([0, 0], |canvas| canvas.size);
        let size = [0, 1].map(|i| dots[i].next_multiple_of(64).max(before[i]));
        let target = |label, format| texture(device, label, format, size, wgpu::TextureUsages::RENDER_ATTACHMENT).create_view(&Default::default());
        let picture = target("mist_picture", PICTURE_FORMAT);
        let over = bind(device, &self.over_layout, &[
            (8, self.look.as_entire_binding()), (9, wgpu::BindingResource::Sampler(&self.smooth)), (15, view(&picture)),
        ]);
        Canvas { size, reach: target("mist_reach", REACH_FORMAT), picture, over }
    }

    /// Let the air move, and draw the picture that [`over`](Self::over) shows.
    pub fn prepare(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, mist: &Mist, sprites: ReachSprites<'_>) {
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("mist_encoder") });
        let old = self.air.take().filter(|air| !mist.fresh && air.cells == mist.cells);
        let mut air = old.unwrap_or_else(|| self.create_air(device, &mut encoder, mist.cells));
        let [w, h] = mist.cells;
        if air.walls != mist.walls && mist.walls.len() == (w * h) as usize {
            air.walls.clone_from(&mist.walls);
            queue.write_texture(
                air.wall_texture.as_image_copy(), &mist.walls,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w), rows_per_image: None },
                wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            );
        }
        for step in &mist.steps {
            self.advance(device, &mut encoder, &mut air, step);
        }
        if mist.dots.iter().all(|dots| *dots > 0) {
            self.draw(device, queue, &mut encoder, mist, &air, sprites);
        }
        self.air = Some(air);
        queue.submit([encoder.finish()]);
    }

    fn draw(
        &mut self, device: &wgpu::Device, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, mist: &Mist, air: &Air, sprites: ReachSprites<'_>,
    ) {
        let [w, h] = mist.dots;
        if self.canvas.as_ref().is_none_or(|canvas| canvas.size[0] < w || canvas.size[1] < h) {
            self.canvas = Some(self.create_canvas(device, mist.dots));
        }
        let canvas = self.canvas.as_ref().unwrap();
        queue.write_buffer(&self.look, 0, bytemuck::cast_slice(&mist.look));
        let [x, y, dot] = [mist.look[0], mist.look[1], mist.look[2]];
        let camera = Camera2D { x, y, viewport_size: [w as f32 * dot, h as f32 * dot], ..Default::default() };
        queue.write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera.view_proj()));

        let mut reach = begin(encoder, "mist_reach_pass", &canvas.reach, mist.dots);
        reach.set_bind_group(0, &self.camera_group, &[]);
        reach.set_bind_group(2, sprites.lights, &[]);
        reach.set_bind_group(3, &self.look_group, &[]);
        self.draw_reach(device, &mut reach, mist.layer, &sprites);
        drop(reach);

        let picture = bind(device, &self.picture_layout, &[
            (8, self.look.as_entire_binding()), (9, wgpu::BindingResource::Sampler(&self.smooth)), (10, wgpu::BindingResource::Sampler(&self.repeating)),
            (11, view(&air.flow[0])), (12, view(&air.ways[air.newest])), (13, view(self.noise.as_ref().unwrap())), (14, view(&canvas.reach)),
        ]);
        let mut pass = begin(encoder, "mist_picture_pass", &canvas.picture, mist.dots);
        pass.set_pipeline(&self.picture);
        for (group, bindings) in [&self.nothing, &self.nothing, sprites.lights, &picture].into_iter().enumerate() {
            pass.set_bind_group(group as u32, bindings, &[]);
        }
        pass.draw(0..3, 0..1);
    }

    /// Draw the sprites in space that the mist goes over. Their order does not matter, so those with one texture come
    /// together. Masks hide a part of a sprite, which this cannot know, so sprites in them are left out.
    fn draw_reach(&self, device: &wgpu::Device, pass: &mut wgpu::RenderPass<'_>, layer: i32, sprites: &ReachSprites<'_>) {
        let hides = |c: &&SpriteCommand| {
            c.place.is_some() && c.layer <= layer && c.mask == 0 && c.shader_use == 0 && c.mesh.is_none() && c.blend_mode == BLEND_ALPHA
        };
        let mut found: Vec<_> = sprites.sprites.iter().filter(hides).collect();
        if found.is_empty() {
            return;
        }
        found.sort_by_key(|c| (c.texture_id, c.repeat));
        let buffer = |label, contents: &[u8]| device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(label), contents, usage: wgpu::BufferUsages::VERTEX,
        });
        let instances: Vec<_> = found.iter().map(|c| SpriteInstance::new(c, false)).collect();
        let places: Vec<_> = found.iter().filter_map(|c| c.place).map(PlaceInstance::from).collect();
        pass.set_pipeline(&self.reach.pipeline(device, BLEND_HIGHEST, Phase::Flat, Stencil::Absent, super::sprite::Shape::Quad));
        pass.set_vertex_buffer(0, sprites.quad.0.slice(..));
        pass.set_index_buffer(sprites.quad.1.slice(..), wgpu::IndexFormat::Uint16);
        pass.set_vertex_buffer(1, buffer("mist_instance_buffer", bytemuck::cast_slice(&instances)).slice(..));
        pass.set_vertex_buffer(2, buffer("mist_place_buffer", bytemuck::cast_slice(&places)).slice(..));
        let mut first = 0;
        for batch in found.chunk_by(|a, b| (a.texture_id, a.repeat) == (b.texture_id, b.repeat)) {
            let end = first + batch.len() as u32;
            // A texture may not be loaded yet
            if let Some(texture) = sprites.textures.get_bind_group(batch[0].texture_id, batch[0].repeat) {
                pass.set_bind_group(1, texture, &[]);
                pass.draw_indexed(0..6, 0, first..end);
            }
            first = end;
        }
    }

    /// Put the picture over the surface of a render pass, whose attachment is used as `stencil` says.
    pub fn over(&self, device: &wgpu::Device, pass: &mut wgpu::RenderPass<'_>, camera: &wgpu::BindGroup, stencil: Stencil) {
        let Some(canvas) = &self.canvas else { return };
        let mut pipelines = self.over.borrow_mut();
        pass.set_pipeline(pipelines.entry(stencil).or_insert_with(|| self.create_over(device, stencil)));
        for (group, bindings) in [camera, &self.nothing, &self.nothing, &canvas.over].into_iter().enumerate() {
            pass.set_bind_group(group as u32, bindings, &[]);
        }
        pass.draw(0..6, 0..1);
    }

    fn create_over(&self, device: &wgpu::Device, stencil: Stencil) -> wgpu::RenderPipeline {
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mist_over_pipeline"),
            layout: Some(&self.over_pipeline_layout),
            vertex: wgpu::VertexState { module: &self.module, entry_point: Some("vs_over"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &self.module,
                entry_point: Some("fs_over"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: self.format, blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: Default::default(),
            depth_stencil: stencil.state(Phase::Flat),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        })
    }
}

fn view(of: &wgpu::TextureView) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::TextureView(of)
}

/// Clear a picture and draw into a corner of it.
fn begin<'a>(encoder: &'a mut wgpu::CommandEncoder, label: &str, target: &wgpu::TextureView, [w, h]: [u32; 2]) -> wgpu::RenderPass<'a> {
    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some(label),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: target,
            resolve_target: None,
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: None,
        occlusion_query_set: None,
    });
    pass.set_viewport(0.0, 0.0, w as f32, h as f32, 0.0, 1.0);
    pass.set_scissor_rect(0, 0, w, h);
    pass
}
