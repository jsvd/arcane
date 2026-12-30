use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::HashMap;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use super::camera::Camera2D;
use super::depth_stencil::Stencil;
use super::gpu::GpuContext;
use super::lighting::LightingUniform;
use super::material::{Material, Materials};
use super::frame::Pass;
use super::mesh::{Mesh, MeshData, MeshUse};
use super::mist::{MistPipeline, ReachSprites};
use super::space_light::{PlaceInstance, SpaceLighting, SpaceLights, SpritePlace};
use super::texture::TextureStore;

/// Blend mode constants. Matches TS enum order.
pub const BLEND_ALPHA: u8 = 0;
pub const BLEND_ADDITIVE: u8 = 1;
pub const BLEND_MULTIPLY: u8 = 2;
pub const BLEND_SCREEN: u8 = 3;
/// Keeps the larger number. For [`MistPipeline`], and no sprite can ask for it.
pub(super) const BLEND_HIGHEST: u8 = 4;

/// A sprite draw command queued from TypeScript.
/// `x, y, w, h` are in the units of its [`Pass`](super::Pass).
#[derive(Debug, Clone)]
pub struct SpriteCommand {
    pub texture_id: u32,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub layer: i32,
    pub uv_x: f32,
    pub uv_y: f32,
    pub uv_w: f32,
    pub uv_h: f32,
    /// Repeat the texture where the UVs go beyond 0 to 1, instead of the pixels at its edge.
    pub repeat: bool,
    pub tint_r: f32,
    pub tint_g: f32,
    pub tint_b: f32,
    pub tint_a: f32,
    pub rotation: f32,
    pub origin_x: f32,
    pub origin_y: f32,
    pub flip_x: bool,
    pub flip_y: bool,
    pub opacity: f32,
    pub blend_mode: u8,
    /// Which of the frame's `shader_uses` it is drawn with, from 1. 0 for none.
    pub shader_use: u32,
    /// 0 for none. A sprite with a custom shader ignores it.
    pub material_id: u32,
    /// Orders sprites within the layer. Greater is nearer.
    pub depth: Option<f32>,
    /// With a depth, blend instead of cutting out. [`Scene`](super::Scene) fills it in from the texture.
    pub soft: bool,
    /// Index into the masks of the [`Pass`](super::Pass), from 1. 0 for none.
    pub mask: u32,
    /// Draw this instead of a quad. `x` and `y` are where its origin is, `w` and `h` scale it, and the UVs,
    /// flips and rotation origin have to be the neutral ones.
    pub mesh: Option<MeshUse>,
    /// Where it is in space. Only [`SpritePipeline::light_space`] reads it. A mesh or a custom shader ignores it.
    pub place: Option<SpritePlace>,
}

/// How a sprite takes part in its layer. The phases follow each other.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Phase {
    /// No depth.
    Flat,
    /// A pixel is opaque or absent, so the order of these does not matter.
    Cutout,
    /// Drawn from far to near. It hides nothing.
    Translucent,
}

impl SpriteCommand {
    pub fn phase(&self) -> Phase {
        if self.depth.is_none() {
            Phase::Flat
        } else if self.soft || self.blend_mode != BLEND_ALPHA || self.shader_use != 0
            || self.tint_a * self.opacity < 1.0 || self.mesh.is_some_and(|mesh| mesh.first_color.is_some())
        {
            Phase::Translucent
        } else {
            Phase::Cutout
        }
    }
}

/// What drawing some sprites took.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SpriteStats {
    /// Batches, one draw call each.
    pub draws: u32,
    pub pipelines: u32,
    pub bind_groups: u32,
    /// Vertices of deformed meshes, uploaded for this.
    pub vertex_bytes: u64,
}

/// Sort for drawing by layer, then by phase and translucent sprites by depth. Sprites of one kind and one
/// depth keep the order of the calls. The depth buffer orders cutouts, so they are grouped to share batches.
pub fn sort_sprites(commands: &mut [SpriteCommand]) {
    commands.sort_by(|a, b| {
        let phase = a.phase();
        a.layer
            .cmp(&b.layer)
            .then(phase.cmp(&b.phase()))
            .then_with(|| if phase == Phase::Translucent { by_depth(a, b) } else { Ordering::Equal })
            .then(a.mask.cmp(&b.mask))
            .then_with(|| if phase == Phase::Cutout { by_state(a, b) } else { Ordering::Equal })
    });
}

/// Sort so that a frame looks the same without a depth buffer. This makes more batches.
pub fn sort_sprites_by_depth(commands: &mut [SpriteCommand]) {
    commands.sort_by(|a, b| a.layer.cmp(&b.layer).then_with(|| by_depth(a, b)).then(a.mask.cmp(&b.mask)));
}

fn by_depth(a: &SpriteCommand, b: &SpriteCommand) -> Ordering {
    match (a.depth, b.depth) {
        (Some(a), Some(b)) => a.total_cmp(&b),
        (a, b) => a.is_some().cmp(&b.is_some()),
    }
}

/// Nothing with another shader or blend mode is a cutout.
fn by_state(a: &SpriteCommand, b: &SpriteCommand) -> Ordering {
    a.texture_id
        .cmp(&b.texture_id)
        .then(a.material_id.cmp(&b.material_id))
        .then(a.repeat.cmp(&b.repeat))
        .then(a.place.is_some().cmp(&b.place.is_some()))
}

/// Per-vertex data for the unit quad. Those of a mesh are in two buffers, so that the positions can change alone.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct QuadVertex {
    position: [f32; 2],
    uv: [f32; 2],
}

/// Per-instance data for each sprite.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub(super) struct SpriteInstance {
    world_pos: [f32; 2],
    size: [f32; 2],
    uv_offset: [f32; 2],
    uv_size: [f32; 2],
    tint: [f32; 4],
    /// [rotation_radians, origin_x (0-1), origin_y (0-1), depth]
    rotation_origin: [f32; 4],
}

impl SpriteInstance {
    /// Without a depth in the area of a mask, which has none.
    pub fn new(cmd: &SpriteCommand, has_depth: bool) -> Self {
        // A flip negates the UV and shifts the offset
        let (uv_x, uv_w) = if cmd.flip_x { (cmd.uv_x + cmd.uv_w, -cmd.uv_w) } else { (cmd.uv_x, cmd.uv_w) };
        let (uv_y, uv_h) = if cmd.flip_y { (cmd.uv_y + cmd.uv_h, -cmd.uv_h) } else { (cmd.uv_y, cmd.uv_h) };
        let depth = cmd.depth.filter(|_| has_depth).unwrap_or(0.0);
        Self {
            world_pos: [cmd.x, cmd.y],
            size: [cmd.w, cmd.h],
            uv_offset: [uv_x, uv_y],
            uv_size: [uv_w, uv_h],
            tint: [cmd.tint_r, cmd.tint_g, cmd.tint_b, cmd.tint_a * cmd.opacity],
            rotation_origin: [cmd.rotation, cmd.origin_x, cmd.origin_y, depth],
        }
    }
}

/// Camera uniform buffer data.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct CameraUniform {
    view_proj: [f32; 16],
    /// Size of the surface in pixels, for the edges of ellipses in geom.wgsl. Sprites do not read it.
    surface: [f32; 2],
    _pad: [f32; 2],
}

impl CameraUniform {
    /// For a surface with one pixel for each unit of the viewport. [`SpritePipeline::set_surface`] knows better.
    fn new(camera: &Camera2D) -> Self {
        Self { view_proj: camera.view_proj(), surface: camera.viewport_size, _pad: [0.0; 2] }
    }
}

// Unit quad: two triangles forming a 1x1 square at origin
const QUAD_VERTICES: &[QuadVertex] = &[
    QuadVertex { position: [0.0, 0.0], uv: [0.0, 0.0] }, // top-left
    QuadVertex { position: [1.0, 0.0], uv: [1.0, 0.0] }, // top-right
    QuadVertex { position: [1.0, 1.0], uv: [1.0, 1.0] }, // bottom-right
    QuadVertex { position: [0.0, 1.0], uv: [0.0, 1.0] }, // bottom-left
];

const QUAD_INDICES: &[u16] = &[0, 1, 2, 0, 2, 3];

/// Get the wgpu BlendState for each blend mode.
fn blend_state_for(mode: u8) -> wgpu::BlendState {
    use wgpu::{BlendComponent, BlendFactor, BlendOperation};
    match mode {
        BLEND_ALPHA => wgpu::BlendState::ALPHA_BLENDING,
        BLEND_ADDITIVE => wgpu::BlendState {
            color: BlendComponent {
                src_factor: BlendFactor::SrcAlpha,
                dst_factor: BlendFactor::One,
                operation: BlendOperation::Add,
            },
            alpha: BlendComponent {
                src_factor: BlendFactor::One,
                dst_factor: BlendFactor::One,
                operation: BlendOperation::Add,
            },
        },
        BLEND_MULTIPLY => wgpu::BlendState {
            color: BlendComponent {
                src_factor: BlendFactor::Dst,
                dst_factor: BlendFactor::OneMinusSrcAlpha,
                operation: BlendOperation::Add,
            },
            alpha: BlendComponent {
                src_factor: BlendFactor::DstAlpha,
                dst_factor: BlendFactor::OneMinusSrcAlpha,
                operation: BlendOperation::Add,
            },
        },
        BLEND_SCREEN => wgpu::BlendState {
            color: BlendComponent {
                src_factor: BlendFactor::One,
                dst_factor: BlendFactor::OneMinusSrc,
                operation: BlendOperation::Add,
            },
            alpha: BlendComponent {
                src_factor: BlendFactor::One,
                dst_factor: BlendFactor::OneMinusSrcAlpha,
                operation: BlendOperation::Add,
            },
        },
        BLEND_HIGHEST => {
            let highest = BlendComponent { src_factor: BlendFactor::One, dst_factor: BlendFactor::One, operation: BlendOperation::Max };
            wgpu::BlendState { color: highest, alpha: highest }
        }
        _ => wgpu::BlendState::ALPHA_BLENDING, // unknown → default to alpha
    }
}

/// What the vertices of a draw are.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(super) enum Shape {
    Quad,
    Mesh,
    /// With the colors of its vertices in slot 3.
    ColoredMesh,
}

/// A fragment shader for instanced sprites with its pipelines.
pub(super) struct SpriteShader {
    name: &'static str,
    layout: wgpu::PipelineLayout,
    module: wgpu::ShaderModule,
    /// Vertex function, fragment function, and the fragment function of cutouts and masks.
    functions: [&'static str; 3],
    /// Fragment functions for meshes, in the same order.
    mesh_functions: [&'static str; 2],
    /// Vertex function of meshes with colors.
    colored_vertex: &'static str,
    format: wgpu::TextureFormat,
    /// Whether slot 2 has a [`PlaceInstance`] for every sprite. Meshes have their UVs there.
    places: bool,
    /// By blend mode, phase, use of the stencil, and shape. Each is made when it is first needed.
    pipelines: RefCell<HashMap<(u8, Phase, Stencil, Shape), wgpu::RenderPipeline>>,
}

impl SpriteShader {
    /// The pipelines for `blend_modes` without masks and depth are made at once.
    pub fn new(
        device: &wgpu::Device,
        name: &'static str,
        layout: wgpu::PipelineLayout,
        module: wgpu::ShaderModule,
        functions: [&'static str; 3],
        mesh_functions: [&'static str; 2],
        format: wgpu::TextureFormat,
        blend_modes: std::ops::RangeInclusive<u8>,
    ) -> Self {
        let colored_vertex = if functions[0] == "vs_material" { "vs_material_colored" } else { "vs_colored" };
        let shader = Self { name, layout, module, functions, mesh_functions, colored_vertex, format, places: false, pipelines: RefCell::default() };
        for blend in blend_modes {
            shader.pipeline(device, blend, Phase::Flat, Stencil::Absent, Shape::Quad);
        }
        shader
    }

    /// A shader that also takes the place of each sprite. It draws no meshes, and no pipeline is made before it is needed.
    pub fn with_places(
        name: &'static str, layout: wgpu::PipelineLayout, module: wgpu::ShaderModule, functions: [&'static str; 3],
        format: wgpu::TextureFormat,
    ) -> Self {
        let mesh_functions = [functions[1], functions[2]];
        Self { name, layout, module, functions, mesh_functions, colored_vertex: functions[0], format, places: true, pipelines: RefCell::default() }
    }

    pub fn pipeline(
        &self, device: &wgpu::Device, blend: u8, phase: Phase, stencil: Stencil, shape: Shape,
    ) -> wgpu::RenderPipeline {
        let mut pipelines = self.pipelines.borrow_mut();
        let create = || self.create(device, blend, phase, stencil, shape);
        pipelines.entry((blend, phase, stencil, shape)).or_insert_with(create).clone()
    }

    fn create(
        &self, device: &wgpu::Device, blend: u8, phase: Phase, stencil: Stencil, shape: Shape,
    ) -> wgpu::RenderPipeline {
        let [vertex, plain, cutout] = self.functions;
        let [plain, cutout] = if shape == Shape::Quad { [plain, cutout] } else { self.mesh_functions };
        let vertex = if shape == Shape::ColoredMesh { self.colored_vertex } else { vertex };
        let fragment = if phase == Phase::Cutout || stencil.is_area() { cutout } else { plain };
        // Vertex buffer layouts
        let vertex_layout = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<QuadVertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x2,
                },
                wgpu::VertexAttribute {
                    offset: 8,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x2,
                },
            ],
        };

        let instance_layout = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<SpriteInstance>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32x2, // world_pos
                },
                wgpu::VertexAttribute {
                    offset: 8,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Float32x2, // size
                },
                wgpu::VertexAttribute {
                    offset: 16,
                    shader_location: 4,
                    format: wgpu::VertexFormat::Float32x2, // uv_offset
                },
                wgpu::VertexAttribute {
                    offset: 24,
                    shader_location: 5,
                    format: wgpu::VertexFormat::Float32x2, // uv_size
                },
                wgpu::VertexAttribute {
                    offset: 32,
                    shader_location: 6,
                    format: wgpu::VertexFormat::Float32x4, // tint
                },
                wgpu::VertexAttribute {
                    offset: 48,
                    shader_location: 7,
                    format: wgpu::VertexFormat::Float32x4, // rotation_origin
                },
            ],
        };

        // A mesh has its positions in slot 0 and its UVs in slot 2
        let mesh_stream = |attributes| wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<[f32; 2]>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes,
        };
        let places = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<PlaceInstance>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &wgpu::vertex_attr_array![8 => Float32x4, 9 => Float32x4],
        };
        let (streams, positions, uvs, colors);
        let buffers: &[wgpu::VertexBufferLayout] = if shape != Shape::Quad {
            positions = wgpu::vertex_attr_array![0 => Float32x2];
            uvs = wgpu::vertex_attr_array![1 => Float32x2];
            colors = wgpu::vertex_attr_array![8 => Float32x4];
            let colors = wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<[f32; 4]>() as wgpu::BufferAddress,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &colors,
            };
            streams = [mesh_stream(&positions), instance_layout, mesh_stream(&uvs), colors];
            &streams[..if shape == Shape::ColoredMesh { 4 } else { 3 }]
        } else if self.places {
            &[vertex_layout, instance_layout, places]
        } else {
            &[vertex_layout, instance_layout]
        };

        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(&format!("{}_pipeline_{blend}_{phase:?}_{stencil:?}_{shape:?}", self.name)),
            layout: Some(&self.layout),
            vertex: wgpu::VertexState {
                module: &self.module,
                entry_point: Some(vertex),
                buffers,
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &self.module,
                entry_point: Some(fragment),
                targets: &[Some(wgpu::ColorTargetState {
                    format: self.format,
                    blend: Some(blend_state_for(blend)),
                    write_mask: stencil.color_writes(),
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: None,
                polygon_mode: wgpu::PolygonMode::Fill,
                unclipped_depth: false,
                conservative: false,
            },
            depth_stencil: stencil.state(phase),
            multisample: wgpu::MultisampleState::default(),
            multiview: None,
            cache: None,
        })
    }
}

pub struct SpritePipeline {
    shader: SpriteShader,
    vertex_buffer: wgpu::Buffer,
    index_buffer: wgpu::Buffer,
    world: SpaceBindings,
    screen: SpaceBindings,
    pub texture_bind_group_layout: wgpu::BindGroupLayout,
    camera_bind_group_layout: wgpu::BindGroupLayout,
    format: wgpu::TextureFormat,
    materials: Option<Materials>,
    space_lights: Option<SpaceLights>,
    mist: Option<MistPipeline>,
    meshes: HashMap<u32, Mesh>,
}

/// The shader that is set in a render pass.
#[derive(Clone, Copy, PartialEq)]
enum Shader {
    Plain,
    Material,
    Space,
    /// With the parameters of one of the frame's `shader_uses`.
    Custom(u32),
}

/// Camera and lighting uniforms for one coordinate space.
struct SpaceBindings {
    camera_buffer: wgpu::Buffer,
    camera_bind_group: wgpu::BindGroup,
    lighting_buffer: wgpu::Buffer,
    lighting_bind_group: wgpu::BindGroup,
}

impl SpritePipeline {
    /// Create a sprite pipeline for headless testing.
    /// Takes raw GPU components instead of GpuContext (which requires a surface).
    pub fn new_headless(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
    ) -> Self {
        Self::new_internal(device, queue, format)
    }

    pub fn new(gpu: &GpuContext) -> Self {
        Self::new_internal(&gpu.device, &gpu.queue, gpu.config.format)
    }

    fn new_internal(
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        surface_format: wgpu::TextureFormat,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sprite_shader"),
            source: wgpu::ShaderSource::Wgsl(
                wgsl!("sprite").into(),
            ),
        });

        // Camera uniform bind group layout (group 0)
        let camera_bind_group_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("camera_bind_group_layout"),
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

        // Texture bind group layout (group 1)
        let texture_bind_group_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("texture_bind_group_layout"),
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

        // Lighting uniform bind group layout (group 2)
        let lighting_bind_group_layout =
            device
                .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label: Some("lighting_bind_group_layout"),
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

        let pipeline_layout =
            device
                .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                    label: Some("sprite_pipeline_layout"),
                    bind_group_layouts: &[
                        &camera_bind_group_layout,
                        &texture_bind_group_layout,
                        &lighting_bind_group_layout,
                    ],
                    push_constant_ranges: &[],
                });

        let shader = SpriteShader::new(
            device, "sprite", pipeline_layout, shader, ["vs_main", "fs_main", "fs_cutout"],
            ["fs_main", "fs_cutout"], surface_format, BLEND_ALPHA..=BLEND_SCREEN,
        );

        let vertex_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("quad_vertex_buffer"),
            contents: bytemuck::cast_slice(QUAD_VERTICES),
            usage: wgpu::BufferUsages::VERTEX,
        });

        let index_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("quad_index_buffer"),
            contents: bytemuck::cast_slice(QUAD_INDICES),
            usage: wgpu::BufferUsages::INDEX,
        });

        // Default lighting is full white. Screen space never changes it.
        let default_lighting = super::lighting::LightingState::default().to_uniform();
        let default_camera = CameraUniform::new(&Camera2D::default());
        let space_bindings = || {
            let camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("camera_uniform_buffer"),
                contents: bytemuck::cast_slice(&[default_camera]),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let lighting_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("lighting_uniform_buffer"),
                contents: bytemuck::cast_slice(&[default_lighting]),
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            });
            let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("camera_bind_group"),
                layout: &camera_bind_group_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: camera_buffer.as_entire_binding(),
                }],
            });
            let lighting_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("lighting_bind_group"),
                layout: &lighting_bind_group_layout,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: lighting_buffer.as_entire_binding(),
                }],
            });
            SpaceBindings { camera_buffer, camera_bind_group, lighting_buffer, lighting_bind_group }
        };

        Self {
            shader,
            vertex_buffer,
            index_buffer,
            world: space_bindings(),
            screen: space_bindings(),
            texture_bind_group_layout,
            camera_bind_group_layout,
            format: surface_format,
            materials: None,
            space_lights: None,
            mist: None,
            meshes: HashMap::new(),
        }
    }

    /// Make a material for sprites. Its textures have to be loaded before. `id` is not 0.
    pub fn create_material(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        textures: &TextureStore,
        id: u32,
        material: Material,
    ) {
        self.materials(device, queue).create(device, textures, id, material);
    }

    fn materials(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> &mut Materials {
        self.materials.get_or_insert_with(|| {
            Materials::new(device, queue, self.format, &self.camera_bind_group_layout, &self.texture_bind_group_layout)
        })
    }

    /// See [`Materials::forget`].
    pub fn forget_in_materials(&mut self, device: &wgpu::Device, textures: &TextureStore, texture: u32) {
        if let Some(materials) = &mut self.materials {
            materials.forget(device, textures, texture);
        }
    }

    pub fn clear_materials(&mut self) {
        self.materials = None;
        self.space_lights = None;
        self.mist = None;
    }

    /// Light sprites that have a place with these lights, until the next call. `None` lights them like the others.
    pub fn light_space(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, lighting: Option<&SpaceLighting>) {
        let Some(lighting) = lighting else {
            if let Some(lights) = &mut self.space_lights {
                lights.on = false;
            }
            return;
        };
        if self.space_lights.is_none() {
            let materials = self.materials(device, queue);
            materials.create_empty(device);
            let materials = self.materials.as_ref().unwrap();
            self.space_lights = Some(SpaceLights::new(
                device, self.format, materials, &self.camera_bind_group_layout, &self.texture_bind_group_layout,
            ));
        }
        let lights = self.space_lights.as_mut().unwrap();
        lights.on = true;
        lights.write(queue, lighting);
    }

    /// Let the air in the mist of a pass move, and draw its picture. It is one of the draws of the pass afterwards. It takes
    /// the light of `space`, or else its ambient light.
    pub fn move_mist(
        &mut self, device: &wgpu::Device, queue: &wgpu::Queue, textures: &TextureStore, pass: &Pass, space: Option<&SpaceLighting>,
    ) {
        let Some(mist) = &pass.mist else { return };
        let lighting = space.cloned().unwrap_or(SpaceLighting { rays: true, ambient: mist.ambient, ..Default::default() });
        let lighting = SpaceLighting { view: mist.view, ..lighting }.to_uniform();
        self.materials(device, queue);
        let (materials, camera, texture) = (self.materials.as_ref().unwrap(), &self.camera_bind_group_layout, &self.texture_bind_group_layout);
        let size = std::mem::size_of_val(&lighting) as u64;
        let pipeline = self.mist.get_or_insert_with(|| MistPipeline::new(device, self.format, camera, texture, size));
        queue.write_buffer(&pipeline.space, 0, bytemuck::bytes_of(&lighting));
        let lights = materials.bind_lighting(device, &pipeline.space_layout, &self.world.lighting_buffer, None, Some(&pipeline.space));
        pipeline.prepare(device, queue, mist, ReachSprites {
            textures, sprites: &pass.sprites, lights: &lights, quad: (&self.vertex_buffer, &self.index_buffer),
        });
    }

    /// Put the mist over the world in a render pass. Returns the draw calls.
    pub(super) fn draw_mist(&self, device: &wgpu::Device, render_pass: &mut wgpu::RenderPass<'_>, stencil: Stencil) -> u32 {
        let Some(mist) = &self.mist else { return 0 };
        mist.over(device, render_pass, &self.world.camera_bind_group, stencil);
        1
    }

    /// Upload a mesh once. Sprites draw it by its ID.
    pub fn create_mesh(&mut self, device: &wgpu::Device, id: u32, mesh: &MeshData) {
        self.meshes.insert(id, Mesh::new(device, mesh));
    }

    pub fn clear_meshes(&mut self) {
        self.meshes.clear();
    }

    /// Return the camera uniform bind group (group 0).
    /// Used by other pipelines (e.g. GeometryBatch) that share the same view-proj matrix.
    /// The screen-space one maps viewport pixels and ignores the camera.
    pub fn camera_bind_group(&self, screen_space: bool) -> &wgpu::BindGroup {
        &self.space(screen_space).camera_bind_group
    }

    fn space(&self, screen_space: bool) -> &SpaceBindings {
        if screen_space { &self.screen } else { &self.world }
    }

    /// Say how many pixels the surface has that comes next, for shapes that are drawn with the same camera. After
    /// [`prepare`](Self::prepare).
    pub(super) fn set_surface(&self, queue: &wgpu::Queue, size: [u32; 2]) {
        let offset = std::mem::offset_of!(CameraUniform, surface) as wgpu::BufferAddress;
        for space in [&self.world, &self.screen] {
            queue.write_buffer(&space.camera_buffer, offset, bytemuck::cast_slice(&size.map(|n| n as f32)));
        }
    }

    /// Write camera and lighting uniforms to GPU buffers. Call once per frame
    /// before any `render()` calls to avoid redundant buffer writes.
    pub fn prepare(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        camera: &Camera2D,
        lighting: &LightingUniform,
    ) {
        let _ = device; // device not needed for buffer writes, but kept for consistency
        let screen_camera = Camera2D { viewport_size: camera.viewport_size, ..Default::default() };
        for (space, camera) in [(&self.world, camera), (&self.screen, &screen_camera)] {
            queue.write_buffer(&space.camera_buffer, 0, bytemuck::cast_slice(&[CameraUniform::new(camera)]));
        }
        queue.write_buffer(&self.world.lighting_buffer, 0, bytemuck::cast_slice(&[*lighting]));
    }

    /// Render a sorted list of sprite commands.
    /// Commands should be sorted with [`sort_sprites`]. With `screen_space`, their coordinates
    /// are viewport pixels and they are unlit.
    ///
    /// `clear_color`: `Some(color)` → `LoadOp::Clear(color)` (first pass),
    ///                 `None` → `LoadOp::Load` (subsequent passes).
    ///
    /// `vertices` are those of the [`Pass`](super::Pass). `gi_light` is the light that GI will multiply the target by
    /// afterwards, if any.
    pub fn render(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        textures: &TextureStore,
        shaders: &super::shader::ShaderStore,
        commands: &[SpriteCommand],
        vertices: &[[f32; 2]],
        screen_space: bool,
        target: &wgpu::TextureView,
        encoder: &mut wgpu::CommandEncoder,
        clear_color: Option<wgpu::Color>,
        gi_light: Option<&wgpu::TextureView>,
    ) -> SpriteStats {
        let load_op = match clear_color {
            Some(color) => wgpu::LoadOp::Clear(color),
            None => wgpu::LoadOp::Load,
        };

        let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sprite_render_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: load_op,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
        });

        self.draw(
            device, textures, shaders, commands, vertices, screen_space, &mut render_pass, Stencil::Absent, gi_light,
        )
    }

    /// Draw a sorted list of sprites in a render pass whose attachment they use as `stencil` says.
    /// The area of a mask takes neither materials nor custom shaders.
    pub(super) fn draw(
        &self,
        device: &wgpu::Device,
        textures: &TextureStore,
        shaders: &super::shader::ShaderStore,
        commands: &[SpriteCommand],
        vertices: &[[f32; 2]],
        screen_space: bool,
        render_pass: &mut wgpu::RenderPass<'_>,
        stencil: Stencil,
        gi_light: Option<&wgpu::TextureView>,
    ) -> SpriteStats {
        self.set_quad(render_pass);
        let space = self.space(screen_space);
        render_pass.set_bind_group(0, &space.camera_bind_group, &[]);
        render_pass.set_bind_group(2, &space.lighting_bind_group, &[]);

        let mut stats = SpriteStats { bind_groups: 2, ..Default::default() };

        let space_lights = self.space_lights.as_ref().filter(|lights| lights.on && !screen_space && !stencil.is_area());

        // Batch by everything that needs another pipeline or binding (commands pre-sorted)
        let state = |c: &SpriteCommand| {
            if stencil.is_area() {
                return (0, BLEND_ALPHA, c.texture_id, c.repeat, 0, Phase::Flat, c.mesh, false);
            }
            let in_space = space_lights.is_some() && c.place.is_some() && c.shader_use == 0 && c.mesh.is_none();
            (c.shader_use, c.blend_mode.min(3), c.texture_id, c.repeat, c.material_id, c.phase(), c.mesh, in_space)
        };
        let mut current: Option<(Shader, u8, Phase, Shape)> = None;
        let mut quad_is_set = true;
        // Group 2 of sprites with a material and of those in space, made for the first of them
        let mut material_lighting: Option<wgpu::BindGroup> = None;
        let mut space_lighting: Option<wgpu::BindGroup> = None;
        // One buffer for all, because sprites that are drawn in turn make many batches
        let instances: Vec<SpriteInstance> = commands.iter().map(|c| SpriteInstance::new(c, !stencil.is_area())).collect();
        let instance_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sprite_instance_buffer"),
            contents: bytemuck::cast_slice(&instances),
            usage: wgpu::BufferUsages::VERTEX,
        });
        let mut next = 0;
        for batch in commands.chunk_by(|a, b| state(a) == state(b)) {
            let first = next;
            next += batch.len();
            let (shader, blend, tex_id, repeat, material_id, phase, mesh, in_space) = state(&batch[0]);
            let shape = match mesh {
                None => Shape::Quad,
                Some(MeshUse { first_color: None, .. }) => Shape::Mesh,
                Some(_) => Shape::ColoredMesh,
            };
            let mesh = match mesh {
                None => None,
                Some(used) => match self.meshes.get(&used.id).and_then(|mesh| mesh.find(used, vertices)) {
                    Some(found) => Some(found),
                    None => continue, // skip a mesh that is not loaded, or whose vertices are not all there
                },
            };
            let material = self.materials.as_ref()
                .filter(|_| shader == 0 && (material_id != 0 || in_space))
                .and_then(|materials| {
                    let found = materials.get(material_id).or_else(|| if in_space { materials.get(0) } else { None });
                    Some((materials, found?))
                });

            let wanted = match (shader, material) {
                (0, _) if in_space => (Shader::Space, blend, phase, shape),
                (0, None) => (Shader::Plain, blend, phase, shape),
                (0, Some(_)) => (Shader::Material, blend, phase, shape),
                _ => (Shader::Custom(shader), blend, phase, shape),
            };
            if current != Some(wanted) {
                let source = match wanted.0 {
                    Shader::Plain => &self.shader,
                    Shader::Material => &material.unwrap().0.shader,
                    Shader::Space => &space_lights.unwrap().shader,
                    Shader::Custom(_) => match shaders.get_shader(shader) {
                        Some(custom) => custom,
                        None => continue, // skip batch if shader not loaded
                    },
                };
                render_pass.set_pipeline(&source.pipeline(device, wanted.1, phase, stencil, shape));
                stats.pipelines += 1;

                // Group 2 has another layout for materials, and one more for sprites in space
                let kind = |shader| match shader {
                    Shader::Plain | Shader::Custom(_) => 0,
                    Shader::Material => 1,
                    Shader::Space => 2,
                };
                if kind(wanted.0) != current.map_or(0, |(shader, ..)| kind(shader)) {
                    let lighting = match (wanted.0, material) {
                        (Shader::Material, Some((materials, _))) => &*material_lighting.get_or_insert_with(|| {
                            materials.lighting(device, &space.lighting_buffer, gi_light)
                        }),
                        (Shader::Space, Some((materials, _))) => &*space_lighting.get_or_insert_with(|| {
                            space_lights.unwrap().lighting(device, materials, &space.lighting_buffer, gi_light)
                        }),
                        _ => &space.lighting_bind_group,
                    };
                    render_pass.set_bind_group(2, lighting, &[]);
                    stats.bind_groups += 1;
                }
                if let Some((params, offset)) = shaders.params(shader) {
                    render_pass.set_bind_group(3, params, &[offset]);
                    stats.bind_groups += 1;
                }
                current = Some(wanted);
            }

            // Get texture bind group
            let bind_group = match textures.get_bind_group(tex_id, repeat) {
                Some(bg) => bg,
                None => continue, // skip if texture not loaded
            };

            render_pass.set_bind_group(1, bind_group, &[]);
            stats.bind_groups += 1;
            if let Some((_, bind_group)) = material {
                render_pass.set_bind_group(3, bind_group, &[]);
                stats.bind_groups += 1;
            }
            let size = std::mem::size_of::<SpriteInstance>() as u64;
            render_pass.set_vertex_buffer(1, instance_buffer.slice(first as u64 * size..));
            if in_space {
                let places: Vec<PlaceInstance> = batch.iter().filter_map(|c| c.place).map(PlaceInstance::from).collect();
                let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                    label: Some("sprite_place_buffer"),
                    contents: bytemuck::cast_slice(&places),
                    usage: wgpu::BufferUsages::VERTEX,
                });
                render_pass.set_vertex_buffer(2, buffer.slice(..));
            }
            let count = batch.len() as u32;
            if let Some(mesh) = mesh {
                let mut upload = |label, pairs: Option<&[[f32; 2]]>| pairs.map(|pairs| {
                    let contents = bytemuck::cast_slice(pairs);
                    stats.vertex_bytes += contents.len() as u64;
                    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                        label: Some(label),
                        contents,
                        usage: wgpu::BufferUsages::VERTEX,
                    })
                });
                let positions = upload("mesh_position_buffer", mesh.positions);
                let colors = upload("mesh_color_buffer", mesh.colors);
                mesh.draw(render_pass, positions.as_ref(), colors.as_ref(), count);
                quad_is_set = false;
            } else {
                if !quad_is_set {
                    self.set_quad(render_pass);
                    quad_is_set = true;
                }
                render_pass.draw_indexed(0..6, 0, 0..count);
            }
            stats.draws += 1;
        }
        stats
    }

    fn set_quad(&self, render_pass: &mut wgpu::RenderPass<'_>) {
        render_pass.set_vertex_buffer(0, self.vertex_buffer.slice(..));
        render_pass.set_index_buffer(self.index_buffer.slice(..), wgpu::IndexFormat::Uint16);
    }
}
