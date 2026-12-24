//! Radiance Cascades 2D Global Illumination
//!
//! Implements Alexander Sannikov's Radiance Cascades algorithm using wgpu compute shaders.
//! Provides real-time 2D GI with emissive surfaces, occluders, and light propagation.
//!
//! Architecture:
//! 1. Scene pass: CPU writes emissive/occluder data to a scene texture
//! 2. Ray-march pass (per cascade): probes cast rays through the scene
//! 3. Merge passes: upper cascades merge into lower (propagates far-field radiance)
//! 4. Finalize pass: cascade 0 probes sum rays, produces light texture
//! 5. Composition: sprite shader reads light texture to modulate output

use bytemuck::{Pod, Zeroable};

use super::gpu::GpuContext;
use super::lighting::LightingState;

/// Default base ray count for cascade 0 (4 rays = 2x2 block per probe).
const DEFAULT_BASE_RAYS: u32 = 4;

/// Default probe spacing in pixels for cascade 0.
const DEFAULT_PROBE_SPACING: f32 = 8.0;

/// Default ray march interval length in pixels.
const DEFAULT_INTERVAL: f32 = 4.0;

/// Maximum cascade levels.
const MAX_CASCADES: usize = 5;

/// Lets tests read back the output of each pass.
const TRACE_USAGE: wgpu::TextureUsages = if cfg!(test) {
    wgpu::TextureUsages::COPY_SRC
} else {
    wgpu::TextureUsages::empty()
};

/// GPU uniform data for radiance cascade compute passes.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
struct RadianceParams {
    /// [scene_width, scene_height, cascade_index, cascade_count]
    scene_dims: [f32; 4],
    /// [probe_spacing, ray_count, interval_length, gi_intensity]
    cascade_params: [f32; 4],
    /// [camera_x, camera_y, viewport_w, viewport_h]
    camera: [f32; 4],
    /// [ambient_r, ambient_g, ambient_b, _pad]
    ambient: [f32; 4],
}

const PARAMS_SIZE: u64 = std::mem::size_of::<RadianceParams>() as u64;

/// An emissive surface that radiates light.
#[derive(Clone, Debug)]
pub struct EmissiveSurface {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

/// A rectangular occluder that blocks light.
#[derive(Clone, Debug)]
pub struct Occluder {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

/// A directional light (infinite distance, parallel rays).
#[derive(Clone, Debug)]
pub struct DirectionalLight {
    pub angle: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

/// A spot light with position, direction, and spread.
#[derive(Clone, Debug)]
pub struct SpotLight {
    pub x: f32,
    pub y: f32,
    pub angle: f32,
    pub spread: f32,
    pub range: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

/// Radiance state gathered from TypeScript each frame.
#[derive(Clone, Debug)]
pub struct RadianceState {
    pub enabled: bool,
    pub emissives: Vec<EmissiveSurface>,
    pub occluders: Vec<Occluder>,
    pub directional_lights: Vec<DirectionalLight>,
    pub spot_lights: Vec<SpotLight>,
    pub gi_intensity: f32,
    /// Probe spacing in pixels (smaller = smoother but slower). Default: 8.
    pub probe_spacing: Option<f32>,
    /// Ray march interval length in pixels. Default: 4.
    pub interval: Option<f32>,
    /// Number of cascade levels (more = longer light reach). Default: 4.
    pub cascade_count: Option<u32>,
}

impl Default for RadianceState {
    fn default() -> Self {
        Self::new()
    }
}

impl RadianceState {
    pub fn new() -> Self {
        Self {
            enabled: false,
            emissives: Vec::new(),
            occluders: Vec::new(),
            directional_lights: Vec::new(),
            spot_lights: Vec::new(),
            gi_intensity: 1.0,
            probe_spacing: None,
            interval: None,
            cascade_count: None,
        }
    }
}

/// The radiance cascade compute pipeline.
pub struct RadiancePipeline {
    // Compute pipelines
    ray_march_pipeline: wgpu::ComputePipeline,
    merge_pipeline: wgpu::ComputePipeline,
    finalize_pipeline: wgpu::ComputePipeline,

    // Composition render pipeline (fullscreen quad that multiplies light texture onto sprites)
    compose_pipeline: wgpu::RenderPipeline,
    compose_bind_group_layout: wgpu::BindGroupLayout,

    // Bind group layout (shared across passes)
    compute_bind_group_layout: wgpu::BindGroupLayout,

    // Uniform buffer: one RadianceParams per cascade, params_stride bytes apart
    params_buffer: wgpu::Buffer,
    params_stride: u64,

    // Scene texture: emissive (RGB) + occluder (A)
    scene_texture: Option<SceneTexture>,

    cascade_textures: Option<CascadeTextures>,

    // Light output texture (scene resolution)
    light_texture: Option<LightTexture>,

    // Configuration
    pub base_rays: u32,
    pub probe_spacing: f32,
    pub interval: f32,
    pub cascade_count: u32,

    // Sampler for the composition pass
    sampler: wgpu::Sampler,
    #[allow(dead_code)]
    surface_format: wgpu::TextureFormat,

    /// Copy of each pass's output, in dispatch order.
    #[cfg(test)]
    trace: std::cell::RefCell<Vec<gpu_tests::TracedPass>>,
}

struct SceneTexture {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
}

/// A texture that a compute pass writes.
struct PassTexture {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

struct CascadeTextures {
    /// The interval that was just ray-marched, before merging.
    rays: PassTexture,
    /// Merged cascades. One holds the upper cascade while the next lower one goes to the other.
    merged: [PassTexture; 2],
}

struct LightTexture {
    output: PassTexture,
    bind_group: wgpu::BindGroup,
}

impl RadiancePipeline {
    pub fn new(gpu: &GpuContext) -> Self {
        Self::new_headless(&gpu.device, gpu.config.format)
    }

    /// Create for headless testing (no window/surface required).
    pub fn new_headless(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        Self::with_shader(device, format, include_str!("shaders/radiance.wgsl"))
    }

    fn with_shader(
        device: &wgpu::Device,
        surface_format: wgpu::TextureFormat,
        wgsl: &str,
    ) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("radiance_compute_shader"),
            source: wgpu::ShaderSource::Wgsl(wgsl.into()),
        });

        // Bind group layout for compute passes
        let compute_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("radiance_compute_bind_group_layout"),
                entries: &[
                    // binding 0: uniform params
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: true,
                            min_binding_size: wgpu::BufferSize::new(PARAMS_SIZE),
                        },
                        count: None,
                    },
                    // binding 1: scene texture (read)
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::Texture {
                            multisampled: false,
                            view_dimension: wgpu::TextureViewDimension::D2,
                            sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        },
                        count: None,
                    },
                    // binding 2: cascade input texture (read)
                    wgpu::BindGroupLayoutEntry {
                        binding: 2,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::Texture {
                            multisampled: false,
                            view_dimension: wgpu::TextureViewDimension::D2,
                            sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        },
                        count: None,
                    },
                    // binding 3: cascade output (storage write)
                    wgpu::BindGroupLayoutEntry {
                        binding: 3,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::StorageTexture {
                            access: wgpu::StorageTextureAccess::WriteOnly,
                            format: wgpu::TextureFormat::Rgba16Float,
                            view_dimension: wgpu::TextureViewDimension::D2,
                        },
                        count: None,
                    },
                    // binding 4: upper cascade (read, merge pass only)
                    wgpu::BindGroupLayoutEntry {
                        binding: 4,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::Texture {
                            multisampled: false,
                            view_dimension: wgpu::TextureViewDimension::D2,
                            sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        },
                        count: None,
                    },
                ],
            });

        let compute_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("radiance_compute_layout"),
                bind_group_layouts: &[&compute_bind_group_layout],
                push_constant_ranges: &[],
            });

        let ray_march_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("radiance_ray_march"),
                layout: Some(&compute_layout),
                module: &shader,
                entry_point: Some("ray_march"),
                compilation_options: Default::default(),
                cache: None,
            });

        let merge_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("radiance_merge"),
                layout: Some(&compute_layout),
                module: &shader,
                entry_point: Some("merge_cascades"),
                compilation_options: Default::default(),
                cache: None,
            });

        let finalize_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("radiance_finalize"),
                layout: Some(&compute_layout),
                module: &shader,
                entry_point: Some("finalize"),
                compilation_options: Default::default(),
                cache: None,
            });

        // One parameter slot per cascade. All passes of a frame go into one submission,
        // and a buffer write takes effect before any of them, so they cannot share a slot.
        let params_stride =
            PARAMS_SIZE.next_multiple_of(device.limits().min_uniform_buffer_offset_alignment as u64);
        let params_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("radiance_params_buffer"),
            size: params_stride * MAX_CASCADES as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        // Composition pass: renders light texture over the sprite output
        let compose_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("radiance_compose_bind_group_layout"),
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

        let compose_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("radiance_compose_layout"),
                bind_group_layouts: &[&compose_bind_group_layout],
                push_constant_ranges: &[],
            });

        let compose_shader =
            device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("radiance_compose_shader"),
                source: wgpu::ShaderSource::Wgsl(COMPOSE_WGSL.into()),
            });

        let compose_pipeline =
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("radiance_compose_pipeline"),
                layout: Some(&compose_layout),
                vertex: wgpu::VertexState {
                    module: &compose_shader,
                    entry_point: Some("vs_main"),
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                fragment: Some(wgpu::FragmentState {
                    module: &compose_shader,
                    entry_point: Some("fs_main"),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: surface_format,
                        blend: Some(wgpu::BlendState {
                            // Additive: result = src * dst + dst * 1
                            // = dst * (1 + src) — GI adds light without darkening
                            color: wgpu::BlendComponent {
                                src_factor: wgpu::BlendFactor::Dst,
                                dst_factor: wgpu::BlendFactor::One,
                                operation: wgpu::BlendOperation::Add,
                            },
                            alpha: wgpu::BlendComponent::OVER,
                        }),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                    compilation_options: Default::default(),
                }),
                primitive: wgpu::PrimitiveState {
                    topology: wgpu::PrimitiveTopology::TriangleList,
                    ..Default::default()
                },
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview: None,
                cache: None,
            });

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("radiance_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });

        Self {
            ray_march_pipeline,
            merge_pipeline,
            finalize_pipeline,
            compose_pipeline,
            compose_bind_group_layout,
            compute_bind_group_layout,
            params_buffer,
            params_stride,
            scene_texture: None,
            cascade_textures: None,
            light_texture: None,
            base_rays: DEFAULT_BASE_RAYS,
            probe_spacing: DEFAULT_PROBE_SPACING,
            interval: DEFAULT_INTERVAL,
            cascade_count: 4,
            sampler,
            surface_format,
            #[cfg(test)]
            trace: Default::default(),
        }
    }

    /// Texture size that holds every cascade: one square block of rays per probe.
    /// Upper cascades can need more than cascade 0, because their probe grid is rounded up.
    fn cascade_size(&self, scene_w: u32, scene_h: u32) -> (u32, u32) {
        let rays_per_side = (self.base_rays as f32).sqrt().ceil() as u32;
        let extent = |scene: u32| {
            (0..self.cascade_count)
                .map(|c| {
                    let probes = (scene as f32 / (self.probe_spacing * (1 << c) as f32)).ceil();
                    probes as u32 * (rays_per_side << c)
                })
                .max()
                .unwrap()
        };
        (extent(scene_w), extent(scene_h))
    }

    /// Ensure textures exist and match the scene size and quality settings.
    fn ensure_textures(&mut self, device: &wgpu::Device, scene_w: u32, scene_h: u32) {
        let (cascade_w, cascade_h) = self.cascade_size(scene_w, scene_h);
        if let (Some(scene), Some(cascades)) = (&self.scene_texture, &self.cascade_textures) {
            let rays = &cascades.rays.texture;
            if (scene.width, scene.height) == (scene_w, scene_h)
                && (rays.width(), rays.height()) == (cascade_w, cascade_h)
            {
                return;
            }
        }

        // Scene texture
        let scene_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("radiance_scene_texture"),
            size: wgpu::Extent3d {
                width: scene_w,
                height: scene_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });

        let scene_view = scene_tex.create_view(&wgpu::TextureViewDescriptor::default());
        self.scene_texture = Some(SceneTexture {
            texture: scene_tex,
            view: scene_view,
            width: scene_w,
            height: scene_h,
        });

        let pass_texture = |label: &str, width: u32, height: u32| {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::STORAGE_BINDING
                    | TRACE_USAGE,
                view_formats: &[],
            });
            let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
            PassTexture { texture, view }
        };

        self.cascade_textures = Some(CascadeTextures {
            rays: pass_texture("radiance_rays", cascade_w, cascade_h),
            merged: [
                pass_texture("radiance_merged_a", cascade_w, cascade_h),
                pass_texture("radiance_merged_b", cascade_w, cascade_h),
            ],
        });

        // Light texture: scene resolution
        let light = pass_texture("radiance_light_texture", scene_w, scene_h);

        let light_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("radiance_light_bind_group"),
            layout: &self.compose_bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&light.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        });

        self.light_texture = Some(LightTexture { output: light, bind_group: light_bind_group });
    }

    fn build_scene_data(
        &self,
        scene_w: u32,
        scene_h: u32,
        radiance: &RadianceState,
        lighting: &LightingState,
        camera_x: f32,
        camera_y: f32,
        viewport_w: f32,
        viewport_h: f32,
    ) -> Vec<u8> {
        build_scene_data(scene_w, scene_h, radiance, lighting, camera_x, camera_y, viewport_w, viewport_h)
    }
}

/// Build the scene texture data from emissives, occluders, point lights,
/// directional lights, and spot lights.
fn build_scene_data(
    scene_w: u32,
    scene_h: u32,
    radiance: &RadianceState,
    lighting: &LightingState,
    camera_x: f32,
    camera_y: f32,
    viewport_w: f32,
    viewport_h: f32,
) -> Vec<u8> {
        let w = scene_w as usize;
        let h = scene_h as usize;
        // Rgba32Float: 4 channels × 4 bytes = 16 bytes per pixel
        let mut pixels = vec![0.0f32; w * h * 4];

        // World-space origin for the scene texture (camera-centered)
        let world_left = camera_x - viewport_w / 2.0;
        let world_top = camera_y - viewport_h / 2.0;

        // Rasterize emissive surfaces (HDR — intensity is preserved)
        for em in &radiance.emissives {
            let px0 = ((em.x - world_left) as i32).max(0) as usize;
            let py0 = ((em.y - world_top) as i32).max(0) as usize;
            let px1 = ((em.x + em.width - world_left) as i32).max(0).min(w as i32) as usize;
            let py1 = ((em.y + em.height - world_top) as i32).max(0).min(h as i32) as usize;

            let er = em.r * em.intensity;
            let eg = em.g * em.intensity;
            let eb = em.b * em.intensity;

            for py in py0..py1 {
                for px in px0..px1 {
                    let idx = (py * w + px) * 4;
                    pixels[idx] += er;
                    pixels[idx + 1] += eg;
                    pixels[idx + 2] += eb;
                }
            }
        }

        // Rasterize point lights as emissive circles
        for light in &lighting.lights {
            let cx = (light.x - world_left) as i32;
            let cy = (light.y - world_top) as i32;
            let r_px = (light.radius * 0.1).max(2.0) as i32;

            let er = light.r * light.intensity;
            let eg = light.g * light.intensity;
            let eb = light.b * light.intensity;

            for dy in -r_px..=r_px {
                for dx in -r_px..=r_px {
                    if dx * dx + dy * dy <= r_px * r_px {
                        let px = (cx + dx) as usize;
                        let py = (cy + dy) as usize;
                        if px < w && py < h {
                            let idx = (py * w + px) * 4;
                            pixels[idx] += er;
                            pixels[idx + 1] += eg;
                            pixels[idx + 2] += eb;
                        }
                    }
                }
            }
        }

        // Rasterize spot lights as emissive spots
        for spot in &radiance.spot_lights {
            let cx = (spot.x - world_left) as i32;
            let cy = (spot.y - world_top) as i32;
            let r_px = 3i32;

            let er = spot.r * spot.intensity;
            let eg = spot.g * spot.intensity;
            let eb = spot.b * spot.intensity;

            for dy in -r_px..=r_px {
                for dx in -r_px..=r_px {
                    if dx * dx + dy * dy <= r_px * r_px {
                        let px = (cx + dx) as usize;
                        let py = (cy + dy) as usize;
                        if px < w && py < h {
                            let idx = (py * w + px) * 4;
                            pixels[idx] += er;
                            pixels[idx + 1] += eg;
                            pixels[idx + 2] += eb;
                        }
                    }
                }
            }
        }

        // Rasterize occluders (alpha = 1.0)
        for occ in &radiance.occluders {
            let px0 = ((occ.x - world_left) as i32).max(0) as usize;
            let py0 = ((occ.y - world_top) as i32).max(0) as usize;
            let px1 = ((occ.x + occ.width - world_left) as i32).max(0).min(w as i32) as usize;
            let py1 = ((occ.y + occ.height - world_top) as i32).max(0).min(h as i32) as usize;

            for py in py0..py1 {
                for px in px0..px1 {
                    let idx = (py * w + px) * 4;
                    pixels[idx + 3] = 1.0; // occluder flag
                }
            }
        }

        // Return as raw bytes (f32 → bytemuck cast)
        bytemuck::cast_slice(&pixels).to_vec()
    }

impl RadiancePipeline {
    /// Execute the full radiance cascade pipeline for one frame.
    /// Returns true if the light texture was computed and the compose pass should run.
    pub fn compute(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        radiance: &RadianceState,
        lighting: &LightingState,
        camera_x: f32,
        camera_y: f32,
        viewport_w: f32,
        viewport_h: f32,
    ) -> bool {
        if !radiance.enabled {
            return false;
        }

        // Apply quality overrides from game code
        if let Some(ps) = radiance.probe_spacing {
            self.probe_spacing = ps;
        }
        if let Some(iv) = radiance.interval {
            self.interval = iv;
        }
        if let Some(cc) = radiance.cascade_count {
            self.cascade_count = cc;
        }
        self.cascade_count = self.cascade_count.clamp(1, MAX_CASCADES as u32);

        // Scene resolution is the viewport size (in logical pixels)
        let scene_w = viewport_w.ceil() as u32;
        let scene_h = viewport_h.ceil() as u32;
        if scene_w == 0 || scene_h == 0 {
            return false;
        }

        self.ensure_textures(device, scene_w, scene_h);

        let scene_tex = self.scene_texture.as_ref().unwrap();
        let cascades = self.cascade_textures.as_ref().unwrap();
        let light_tex = self.light_texture.as_ref().unwrap();

        // Upload scene data to GPU
        let scene_data = self.build_scene_data(
            scene_w, scene_h, radiance, lighting, camera_x, camera_y, viewport_w, viewport_h,
        );

        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &scene_tex.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &scene_data,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(scene_w * 16), // Rgba32Float: 16 bytes per pixel
                rows_per_image: Some(scene_h),
            },
            wgpu::Extent3d {
                width: scene_w,
                height: scene_h,
                depth_or_array_layers: 1,
            },
        );

        let cascade_count = self.cascade_count;
        let mut params = vec![0u8; self.params_stride as usize * cascade_count as usize];
        for (c, slot) in params.chunks_mut(self.params_stride as usize).enumerate() {
            slot[..PARAMS_SIZE as usize].copy_from_slice(bytemuck::bytes_of(&RadianceParams {
                scene_dims: [scene_w as f32, scene_h as f32, c as f32, cascade_count as f32],
                cascade_params: [
                    self.probe_spacing,
                    self.base_rays as f32,
                    self.interval,
                    radiance.gi_intensity,
                ],
                camera: [camera_x, camera_y, viewport_w, viewport_h],
                ambient: [
                    lighting.ambient[0],
                    lighting.ambient[1],
                    lighting.ambient[2],
                    0.0,
                ],
            }));
        }
        queue.write_buffer(&self.params_buffer, 0, &params);

        // Highest cascade first. Each lower one is ray-marched on its own, then the merge pass
        // adds what arrives from the cascade above, which already holds everything beyond it.
        let CascadeTextures { rays, merged: [first, second] } = cascades;
        let (mut upper, mut spare) = (first, second);
        let top = cascade_count - 1;
        self.run_pass(device, encoder, &format!("radiance_ray_march_{top}"), top, &self.ray_march_pipeline, [&rays.view, &rays.view], upper);
        for c in (0..top).rev() {
            self.run_pass(device, encoder, &format!("radiance_ray_march_{c}"), c, &self.ray_march_pipeline, [&upper.view, &upper.view], rays);
            self.run_pass(device, encoder, &format!("radiance_merge_{c}"), c, &self.merge_pipeline, [&rays.view, &upper.view], spare);
            std::mem::swap(&mut upper, &mut spare);
        }
        self.run_pass(device, encoder, "radiance_finalize", 0, &self.finalize_pipeline, [&upper.view, &rays.view], &light_tex.output);

        true
    }

    /// Record one compute pass with the parameters of `cascade`. It covers every texel of `output`.
    /// `inputs` are the shader's `cascade_in` and `upper_in`. A pass that does not read one
    /// still needs a texture bound there, and it cannot be `output`.
    #[allow(clippy::too_many_arguments)]
    fn run_pass(
        &self,
        device: &wgpu::Device,
        encoder: &mut wgpu::CommandEncoder,
        label: &str,
        cascade: u32,
        pipeline: &wgpu::ComputePipeline,
        inputs: [&wgpu::TextureView; 2],
        output: &PassTexture,
    ) {
        let scene = &self.scene_texture.as_ref().unwrap().view;
        let view = |binding, view| wgpu::BindGroupEntry {
            binding,
            resource: wgpu::BindingResource::TextureView(view),
        };
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(label),
            layout: &self.compute_bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer: &self.params_buffer,
                        offset: 0,
                        size: wgpu::BufferSize::new(PARAMS_SIZE),
                    }),
                },
                view(1, scene),
                view(2, inputs[0]),
                view(3, &output.view),
                view(4, inputs[1]),
            ],
        });

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some(label),
            timestamp_writes: None,
        });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &bind_group, &[cascade * self.params_stride as u32]);
        let (width, height) = (output.texture.width(), output.texture.height());
        pass.dispatch_workgroups(width.div_ceil(8), height.div_ceil(8), 1);
        drop(pass);

        #[cfg(test)]
        self.trace
            .borrow_mut()
            .push(gpu_tests::TracedPass::record(device, encoder, label, &output.texture));
    }

    /// Compose the light texture onto the sprite output.
    /// Call this after sprites have been rendered to the target view.
    /// This applies additive blending: sprite_color + light_contribution.
    /// The sprite shader already handles ambient + point lights via multiplication.
    /// GI adds indirect illumination on top.
    pub fn compose(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
    ) {
        let Some(ref light_tex) = self.light_texture else {
            return;
        };

        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("radiance_compose_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load, // keep existing sprite output
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
        });

        pass.set_pipeline(&self.compose_pipeline);
        pass.set_bind_group(0, &light_tex.bind_group, &[]);
        pass.draw(0..3, 0..1); // fullscreen triangle
    }
}

/// Composition shader: fullscreen pass that samples the light texture
/// and multiplies it with existing pixel values.
const COMPOSE_WGSL: &str = r#"
@group(0) @binding(0)
var t_light: texture_2d<f32>;

@group(0) @binding(1)
var s_light: sampler;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let light = textureSample(t_light, s_light, in.uv);
    // Output the light color — blend state does the multiplication with dst
    return light;
}
"#;

#[cfg(test)]
mod gpu_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_radiance_params_size() {
        assert_eq!(std::mem::size_of::<RadianceParams>(), 64);
    }

    #[test]
    fn test_emissive_surface_clone() {
        let em = EmissiveSurface {
            x: 10.0,
            y: 20.0,
            width: 32.0,
            height: 32.0,
            r: 1.0,
            g: 0.5,
            b: 0.0,
            intensity: 2.0,
        };
        let em2 = em.clone();
        assert_eq!(em2.x, 10.0);
        assert_eq!(em2.intensity, 2.0);
    }

    #[test]
    fn test_occluder_clone() {
        let occ = Occluder {
            x: 50.0,
            y: 60.0,
            width: 100.0,
            height: 20.0,
        };
        let occ2 = occ.clone();
        assert_eq!(occ2.width, 100.0);
    }

    #[test]
    fn test_radiance_state_default() {
        let state = RadianceState::default();
        assert!(!state.enabled);
        assert!(state.emissives.is_empty());
        assert!(state.occluders.is_empty());
        assert!(state.directional_lights.is_empty());
        assert!(state.spot_lights.is_empty());
        assert_eq!(state.gi_intensity, 1.0);
    }

    #[test]
    fn test_directional_light() {
        let dl = DirectionalLight {
            angle: 1.5,
            r: 1.0,
            g: 0.9,
            b: 0.7,
            intensity: 0.8,
        };
        assert_eq!(dl.angle, 1.5);
    }

    #[test]
    fn test_spot_light() {
        let sl = SpotLight {
            x: 100.0,
            y: 200.0,
            angle: 0.0,
            spread: 0.5,
            range: 300.0,
            r: 1.0,
            g: 1.0,
            b: 0.8,
            intensity: 1.5,
        };
        assert_eq!(sl.range, 300.0);
    }

    // Regression: off-screen occluders/emissives caused index-out-of-bounds panic
    // because negative pixel coordinates wrapped to huge usize values.

    fn empty_lighting() -> LightingState {
        LightingState::default()
    }

    #[test]
    fn test_build_scene_data_occluder_offscreen_left() {
        let mut radiance = RadianceState::default();
        // Occluder entirely to the left of the viewport
        radiance.occluders.push(Occluder {
            x: -200.0,
            y: 100.0,
            width: 50.0,
            height: 50.0,
        });
        // Camera at (400,300) with 800x600 viewport → world_left=0, world_top=0
        // Occluder right edge at -150, which is left of viewport
        let data = build_scene_data(800, 600, &radiance, &empty_lighting(), 400.0, 300.0, 800.0, 600.0);
        assert_eq!(data.len(), 800 * 600 * 4 * 4); // w*h*4 channels * 4 bytes per f32
    }

    #[test]
    fn test_build_scene_data_occluder_offscreen_above() {
        let mut radiance = RadianceState::default();
        // Occluder entirely above the viewport
        radiance.occluders.push(Occluder {
            x: 100.0,
            y: -300.0,
            width: 50.0,
            height: 50.0,
        });
        let data = build_scene_data(800, 600, &radiance, &empty_lighting(), 400.0, 300.0, 800.0, 600.0);
        assert_eq!(data.len(), 800 * 600 * 4 * 4);
    }

    #[test]
    fn test_build_scene_data_emissive_offscreen_left() {
        let mut radiance = RadianceState::default();
        // Emissive entirely to the left of the viewport
        radiance.emissives.push(EmissiveSurface {
            x: -500.0,
            y: 100.0,
            width: 100.0,
            height: 100.0,
            r: 1.0, g: 1.0, b: 1.0,
            intensity: 1.0,
        });
        let data = build_scene_data(800, 600, &radiance, &empty_lighting(), 400.0, 300.0, 800.0, 600.0);
        assert_eq!(data.len(), 800 * 600 * 4 * 4);
    }

    #[test]
    fn test_build_scene_data_occluder_partially_onscreen() {
        let mut radiance = RadianceState::default();
        // Occluder that straddles the bottom-right edge of the viewport
        radiance.occluders.push(Occluder {
            x: 750.0,
            y: 550.0,
            width: 200.0,
            height: 200.0,
        });
        // Camera at (400,300) → viewport covers (0,0)-(800,600)
        // Occluder covers (750,550)-(950,750), clipped to (750,550)-(800,600)
        let data = build_scene_data(800, 600, &radiance, &empty_lighting(), 400.0, 300.0, 800.0, 600.0);
        let pixels: &[f32] = bytemuck::cast_slice(&data);
        // Check that an occluder pixel inside the viewport is set
        let idx = (560 * 800 + 760) * 4; // py=560, px=760 — inside the clipped region
        assert_eq!(pixels[idx + 3], 1.0);
    }

    #[test]
    fn test_build_scene_data_occluder_far_offscreen() {
        let mut radiance = RadianceState::default();
        // Occluder very far off-screen in all negative directions
        radiance.occluders.push(Occluder {
            x: -10000.0,
            y: -10000.0,
            width: 50.0,
            height: 50.0,
        });
        radiance.emissives.push(EmissiveSurface {
            x: -10000.0,
            y: -10000.0,
            width: 50.0,
            height: 50.0,
            r: 1.0, g: 1.0, b: 1.0,
            intensity: 5.0,
        });
        // Should not panic
        let data = build_scene_data(800, 600, &radiance, &empty_lighting(), 400.0, 300.0, 800.0, 600.0);
        assert_eq!(data.len(), 800 * 600 * 4 * 4);
    }
}
