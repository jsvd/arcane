/// The WGSL of files in shaders/, after that of color.wgsl.
macro_rules! wgsl {
    ($($name:literal),+) => {
        concat!(include_str!("shaders/color.wgsl"), $(include_str!(concat!("shaders/", $name, ".wgsl"))),+)
    };
}

mod depth_stencil;
mod frame;
mod gpu;
mod material;
mod mesh;
mod mist;
mod loader;
mod requests;
mod scene;
mod space_light;
mod sprite;
mod texture;
pub mod camera;
mod lighting;
pub mod font;
pub mod msdf;
pub mod shader;
pub mod postprocess;
pub mod radiance;
pub mod geometry;
pub mod rendertarget;
pub mod sdf;
// Test harness is always public for integration tests
pub mod test_harness;

pub use depth_stencil::Attachment;
pub use frame::{Area, Frame, GeoCommand, Mask, Pass, ShaderUse};
pub use gpu::GpuContext;
pub use material::Material;
pub use mesh::{MeshData, MeshUse};
pub use mist::{Mist, LOOK_FLOATS, STEP_FLOATS};
pub use requests::{Request, TextureSource};
pub use scene::{Cost, Scene, Surface};
pub use sprite::{sort_sprites, Phase, SpriteCommand, SpritePipeline, SpriteStats};
pub use texture::{Sampling, TextureId, TextureStore};
pub use camera::Camera2D;
pub use lighting::{DirectionalLight, LightingState, LightingUniform, PointLight, SpotLight, LightData, MAX_LIGHTS};
pub use space_light::{SpaceBox, SpaceLight, SpaceLighting, SpritePlace, MAX_SPACE_BOXES, MAX_SPACE_LIGHTS};
pub use shader::{ShaderStore, SHADER_SLOTS};
pub use postprocess::PostProcessPipeline;
pub use radiance::{RadiancePipeline, RadianceState, EmissiveSurface, Occluder};
pub use geometry::GeometryBatch;
pub use rendertarget::RenderTargetStore;
pub use sdf::{SdfPipelineStore, SdfCommand, SdfFill};

use anyhow::{Context, Result};

/// Top-level renderer that owns the GPU context, sprite pipeline, and textures.
pub struct Renderer {
    pub gpu: GpuContext,
    pub sprites: SpritePipeline,
    pub geometry: GeometryBatch,
    pub shaders: ShaderStore,
    pub postprocess: PostProcessPipeline,
    pub textures: TextureStore,
    /// Pictures that load in the background.
    loader: loader::Loader,
    /// See [`Self::take_arrived`].
    arrived: Vec<(TextureId, bool)>,
    pub camera: Camera2D,
    pub radiance: RadiancePipeline,
    /// Off-screen render targets (owns the GPU textures; bind groups in TextureStore).
    pub render_targets: RenderTargetStore,
    /// For masks and depth in the window, or in the texture that effects read. Both have one size.
    attachment: Attachment,
    /// SDF pipeline store for rendering signed distance field shapes.
    pub sdf_pipeline: SdfPipelineStore,
    /// Display scale factor (e.g. 2.0 on Retina). Used to convert physical → logical pixels.
    pub scale_factor: f32,
    /// Elapsed time in seconds (accumulated, for shader built-ins).
    pub elapsed_time: f32,
    /// Frame delta time in seconds (for shader built-ins).
    pub delta_time: f32,
    /// Mouse position in screen pixels (for shader built-ins).
    pub mouse_pos: [f32; 2],
    /// What the last frame took. The compute work of GI is not in it.
    pub cost: Cost,
    /// When true, the next render_frame() will capture the surface to a PNG.
    pub capture_pending: bool,
    /// Options for the pending frame capture (scale, region, etc.).
    pub capture_options: crate::agent::CaptureFrameOptions,
    /// PNG bytes from the last capture (taken by the frame callback).
    pub capture_result: Option<Vec<u8>>,
}

impl Renderer {
    /// Create a new renderer attached to a winit window.
    pub fn new(window: std::sync::Arc<winit::window::Window>) -> Result<Self> {
        let scale_factor = window.scale_factor() as f32;
        Ok(Self::on(GpuContext::new(window)?, scale_factor))
    }

    /// Create a renderer that only takes [pictures](Self::take_picture). It needs no display.
    pub fn without_window(width: u32, height: u32, scale_factor: f32) -> Result<Self> {
        Ok(Self::on(GpuContext::without_window(width, height)?, scale_factor))
    }

    fn on(gpu: GpuContext, scale_factor: f32) -> Self {
        let sprites = SpritePipeline::new(&gpu);
        let geometry = GeometryBatch::new(&gpu);
        let shaders = ShaderStore::new(&gpu);
        let postprocess = PostProcessPipeline::new(&gpu);
        let sdf_pipeline = SdfPipelineStore::new(&gpu);
        let radiance_pipeline = RadiancePipeline::new(&gpu);
        let textures = TextureStore::new();
        // Set camera viewport to logical pixels so world units are DPI-independent
        let logical_w = gpu.config.width as f32 / scale_factor;
        let logical_h = gpu.config.height as f32 / scale_factor;
        let camera = Camera2D {
            viewport_size: [logical_w, logical_h],
            ..Camera2D::default()
        };
        Self {
            gpu,
            sprites,
            geometry,
            shaders,
            postprocess,
            radiance: radiance_pipeline,
            textures,
            loader: Default::default(),
            arrived: Vec::new(),
            camera,
            render_targets: RenderTargetStore::new(),
            attachment: Attachment::default(),
            sdf_pipeline,
            scale_factor,
            elapsed_time: 0.0,
            delta_time: 0.0,
            mouse_pos: [0.0, 0.0],
            cost: Cost::default(),
            capture_pending: false,
            capture_options: crate::agent::CaptureFrameOptions::default(),
            capture_result: None,
        }
    }

    /// Why there can be no such picture.
    pub fn problem_with(&self, options: &crate::agent::CaptureFrameOptions) -> Option<String> {
        let (x, y, ..) = options.region?;
        let (width, height) = (self.gpu.config.width, self.gpu.config.height);
        (x >= width || y >= height).then(|| format!("The region begins at {x}, {y}, but the picture is {width} by {height} pixels"))
    }

    /// Draw a frame and return it as a PNG.
    pub fn take_picture(&mut self, frame: &mut Frame, options: crate::agent::CaptureFrameOptions) -> Result<Vec<u8>> {
        self.capture_options = options;
        self.capture_pending = true;
        self.render_frame(frame)?;
        self.capture_result.take().context("The picture could not be read from the GPU")
    }

    /// The size of the layer of shapes of the window, which is 0 by 0 while there is none.
    pub fn layer_size(&self) -> [u32; 2] {
        self.attachment.layer_size()
    }

    /// Draw a frame (see [`Scene`]), apply post-processing and present it. The frame is only sorted, so it
    /// can be drawn again.
    pub fn render_frame(&mut self, frame: &mut Frame) -> Result<()> {
        let (texture, output) = self.gpu.next_texture()?;
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());

        self.camera.x = frame.camera_x;
        self.camera.y = frame.camera_y;
        self.camera.zoom = frame.camera_zoom;
        for &(id, slot, [x, y, z, w]) in &frame.effect_params {
            self.postprocess.set_param(id, slot, x, y, z, w);
        }
        self.shaders.prepare(
            &self.gpu.device,
            &self.gpu.queue,
            &frame.shader_uses,
            self.elapsed_time,
            self.delta_time,
            self.camera.viewport_size,
            self.mouse_pos,
        );

        let clear = frame.clear_light();
        let lighting_uniform = frame.lighting.to_uniform();
        self.sprites.light_space(&self.gpu.device, &self.gpu.queue, frame.lighting.space.as_ref());
        let misty = frame.passes.iter().find(|pass| pass.mist.is_some());
        if let Some(pass) = misty {
            self.sprites.move_mist(&self.gpu.device, &self.gpu.queue, &self.textures, pass, frame.lighting.space.as_ref());
        }
        let mut scene = Scene {
            device: &self.gpu.device,
            queue: &self.gpu.queue,
            textures: &self.textures,
            shaders: &self.shaders,
            sprites: &self.sprites,
            geometry: &mut self.geometry,
            sdf: &mut self.sdf_pipeline,
            depth_stencil: self.gpu.depth_stencil,
        };
        let window_start = frame.passes.partition_point(|pass| pass.target.is_some());
        let (target_passes, window_passes) = frame.passes.split_at_mut(window_start);
        self.cost = scene.render_targets(&mut self.render_targets, target_passes, &lighting_uniform);

        let mut encoder = self.gpu.device.create_command_encoder(
            &wgpu::CommandEncoderDescriptor { label: Some("frame_encoder") },
        );
        scene.prepare(&self.camera, [self.gpu.config.width, self.gpu.config.height], &lighting_uniform);

        // Run radiance cascade GI compute pass (if enabled)
        let gi_active = self.radiance.compute(
            &self.gpu.device,
            &self.gpu.queue,
            &mut encoder,
            &frame.radiance,
            &frame.lighting,
            &self.camera,
        );

        let has_effects = self.postprocess.has_effects();
        let size = [self.gpu.config.width, self.gpu.config.height];
        let target = if has_effects { self.postprocess.sprite_target(&self.gpu.device, size) } else { &view };
        self.cost += scene.render(
            window_passes, &mut encoder, Surface { color: target, size, attachment: &mut self.attachment },
            clear, gi_active.then_some(&self.radiance),
        );
        if has_effects {
            let effects = self.postprocess.apply(&self.gpu.queue, size, &mut encoder, &view);
            self.cost += Cost { render_passes: effects, draws: effects };
        }

        self.gpu.queue.submit(std::iter::once(encoder.finish()));

        // Capture the rendered frame if requested (before present consumes the surface)
        if self.capture_pending {
            self.capture_pending = false;
            let opts = self.capture_options.clone();
            self.capture_result = self.capture_surface(&texture, &opts);
        }

        if let Some(output) = output {
            output.present();
        }
        Ok(())
    }

    /// Resize the surface when the window size changes.
    /// GPU surface uses physical pixels; camera viewport uses logical pixels.
    pub fn resize(&mut self, physical_width: u32, physical_height: u32, scale_factor: f32) {
        if physical_width > 0 && physical_height > 0 {
            self.scale_factor = scale_factor;
            self.gpu.resize(physical_width, physical_height);
            // Camera uses logical pixels so 1 world unit ≈ 1 logical pixel at zoom 1
            self.camera.viewport_size = [
                physical_width as f32 / scale_factor,
                physical_height as f32 / scale_factor,
            ];
        }
    }

    // ── Frame capture ─────────────────────────────────────────────────────

    /// Copy the surface texture to a CPU-side PNG with optional scaling. Returns None on failure.
    fn capture_surface(&self, texture: &wgpu::Texture, opts: &crate::agent::CaptureFrameOptions) -> Option<Vec<u8>> {
        let base_width = self.gpu.config.width;
        let base_height = self.gpu.config.height;

        // Apply region cropping first
        let (read_x, read_y, read_w, read_h) = if let Some((x, y, w, h)) = opts.region {
            // Clamp region to texture bounds
            let x = x.min(base_width);
            let y = y.min(base_height);
            let w = w.min(base_width - x);
            let h = h.min(base_height - y);
            (x, y, w, h)
        } else {
            (0, 0, base_width, base_height)
        };

        // Auto-downscale if capture would exceed 10MB hard limit
        let max_size_bytes = 10_000_000;
        let estimated = opts.estimate_size(read_w, read_h);
        let final_scale = if estimated > max_size_bytes {
            // Scale factor to fit within limit: new_size ≈ old_size * scale²
            let ratio = max_size_bytes as f32 / estimated as f32;
            let auto_scale = (ratio.sqrt() * opts.scale).clamp(0.1, opts.scale);
            eprintln!("[capture] Frame would be {:.1}MB, auto-downscaling from {:.1}x to {:.1}x",
                      estimated as f32 / 1_000_000.0, opts.scale, auto_scale);
            auto_scale
        } else {
            opts.scale
        };

        let width = read_w;
        let height = read_h;
        let bytes_per_pixel: u32 = 4;
        let unpadded_bytes_per_row = width * bytes_per_pixel;
        let padded_bytes_per_row = ((unpadded_bytes_per_row + 255) / 256) * 256;

        let buffer = self.gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("capture_readback"),
            size: (padded_bytes_per_row * height) as u64,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let mut encoder = self.gpu.device.create_command_encoder(
            &wgpu::CommandEncoderDescriptor { label: Some("capture_encoder") },
        );

        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture,
                mip_level: 0,
                origin: wgpu::Origin3d { x: read_x, y: read_y, z: 0 },
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &buffer,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_bytes_per_row),
                    rows_per_image: Some(height),
                },
            },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );

        self.gpu.queue.submit(std::iter::once(encoder.finish()));

        // Map the buffer synchronously
        let buffer_slice = buffer.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        buffer_slice.map_async(wgpu::MapMode::Read, move |result| {
            let _ = tx.send(result);
        });
        self.gpu.device.poll(wgpu::Maintain::Wait);

        if rx.recv().ok()?.ok().is_none() {
            return None;
        }

        let data = buffer_slice.get_mapped_range();

        // Strip row padding and handle BGRA→RGBA if needed
        let is_bgra = format!("{:?}", self.gpu.config.format).contains("Bgra");
        let mut pixels = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            let start = (y * padded_bytes_per_row) as usize;
            let end = start + (width * 4) as usize;
            let row = &data[start..end];
            if is_bgra {
                // Swap B↔R for each pixel
                for chunk in row.chunks_exact(4) {
                    pixels.extend_from_slice(&[chunk[2], chunk[1], chunk[0], chunk[3]]);
                }
            } else {
                pixels.extend_from_slice(row);
            }
        }

        drop(data);
        buffer.unmap();

        // Apply scaling if requested (or auto-downscaled)
        let (final_pixels, final_width, final_height) = if (final_scale - 1.0).abs() > 0.01 {
            // Use the `image` crate to load, scale, and extract pixels
            let img = image::ImageBuffer::<image::Rgba<u8>, _>::from_raw(width, height, pixels.clone())?;
            let scaled_w = (width as f32 * final_scale).ceil() as u32;
            let scaled_h = (height as f32 * final_scale).ceil() as u32;
            if scaled_w == 0 || scaled_h == 0 {
                return None;
            }
            // Larger to see each pixel, smaller to see the whole
            let filter = if final_scale > 1.0 { image::imageops::FilterType::Nearest } else { image::imageops::FilterType::Gaussian };
            let scaled = image::imageops::resize(&img, scaled_w, scaled_h, filter);
            let scaled_pixels = scaled.into_raw();
            (scaled_pixels, scaled_w, scaled_h)
        } else {
            (pixels, width, height)
        };

        // Encode to PNG using the `image` crate
        use image::ImageEncoder;
        let mut png_bytes = Vec::new();
        let encoder = image::codecs::png::PngEncoder::new(&mut png_bytes);
        if encoder.write_image(&final_pixels, final_width, final_height, image::ExtendedColorType::Rgba8).is_err() {
            return None;
        }

        Some(png_bytes)
    }

    // ── Render target helpers ──────────────────────────────────────────────

    /// Allocate a new off-screen render target and register it as a samplable texture.
    pub fn create_render_target(&mut self, id: u32, width: u32, height: u32, smooth: bool) {
        let surface_format = self.gpu.config.format;
        self.render_targets.create(&self.gpu.device, id, width, height, surface_format);
        if let Some(view) = self.render_targets.get_view(id) {
            self.textures.register_render_target(
                &self.gpu.device,
                &self.sprites.texture_bind_group_layout,
                id,
                view,
                width,
                height,
                smooth,
            );
        }
    }

    /// Free a render target's GPU resources and remove it from the texture store.
    pub fn destroy_render_target(&mut self, id: u32) {
        self.render_targets.destroy(id);
        self.textures.unregister_render_target(id);
    }
}
