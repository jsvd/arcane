mod gpu;
mod scene;
mod sprite;
mod texture;
pub mod camera;
mod tilemap;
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

pub use gpu::GpuContext;
pub use scene::Scene;
pub use sprite::{SpriteCommand, SpritePipeline};
pub use texture::{TextureId, TextureStore};
pub use camera::Camera2D;
pub use tilemap::{Tilemap, TilemapStore};
pub use lighting::{LightingState, LightingUniform, PointLight, LightData, MAX_LIGHTS};
pub use msdf::{MsdfFont, MsdfFontStore, MsdfGlyph};
pub use shader::ShaderStore;
pub use postprocess::PostProcessPipeline;
pub use radiance::{RadiancePipeline, RadianceState, EmissiveSurface, Occluder, DirectionalLight, SpotLight};
pub use geometry::GeometryBatch;
pub use rendertarget::RenderTargetStore;
pub use sdf::{SdfPipelineStore, SdfCommand, SdfFill};

use crate::scripting::geometry_ops::GeoCommand;
use crate::scripting::sdf_ops::SdfDrawCommand;
use anyhow::Result;

/// Convert a scripting-layer SdfDrawCommand to a rendering-layer SdfCommand.
fn convert_sdf_draw_command(c: SdfDrawCommand) -> SdfCommand {
    let fill = match c.fill_type {
        0 => SdfFill::Solid { color: c.color },
        1 => SdfFill::Outline { color: c.color, thickness: c.fill_param },
        2 => SdfFill::SolidWithOutline { fill: c.color, outline: c.color2, thickness: c.fill_param },
        3 => SdfFill::Gradient { from: c.color, to: c.color2, angle: c.fill_param, scale: c.gradient_scale },
        4 => SdfFill::Glow { color: c.color, intensity: c.fill_param },
        5 => SdfFill::CosinePalette {
            a: [c.palette_params[0], c.palette_params[1], c.palette_params[2]],
            b: [c.palette_params[3], c.palette_params[4], c.palette_params[5]],
            c: [c.palette_params[6], c.palette_params[7], c.palette_params[8]],
            d: [c.palette_params[9], c.palette_params[10], c.palette_params[11]],
        },
        _ => SdfFill::Solid { color: c.color },
    };
    SdfCommand {
        sdf_expr: c.sdf_expr,
        fill,
        x: c.x,
        y: c.y,
        bounds: c.bounds,
        layer: c.layer,
        rotation: c.rotation,
        scale: c.scale,
        opacity: c.opacity,
    }
}

/// Top-level renderer that owns the GPU context, sprite pipeline, and textures.
pub struct Renderer {
    pub gpu: GpuContext,
    pub sprites: SpritePipeline,
    pub geometry: GeometryBatch,
    pub shaders: ShaderStore,
    pub postprocess: PostProcessPipeline,
    pub textures: TextureStore,
    pub camera: Camera2D,
    pub lighting: LightingState,
    pub radiance: RadiancePipeline,
    pub radiance_state: RadianceState,
    /// Off-screen render targets (owns the GPU textures; bind groups in TextureStore).
    pub render_targets: RenderTargetStore,
    /// Sprite commands queued for the current frame.
    pub frame_commands: Vec<SpriteCommand>,
    /// Geometry commands queued for the current frame (drained from GeoState).
    pub geo_commands: Vec<GeoCommand>,
    /// SDF commands queued for the current frame (drained from SdfState).
    pub sdf_commands: Vec<SdfCommand>,
    /// SDF pipeline store for rendering signed distance field shapes.
    pub sdf_pipeline: SdfPipelineStore,
    /// Display scale factor (e.g. 2.0 on Retina). Used to convert physical → logical pixels.
    pub scale_factor: f32,
    /// Clear color for the render pass background. Default: dark blue-gray.
    pub clear_color: [f32; 4],
    /// Elapsed time in seconds (accumulated, for shader built-ins).
    pub elapsed_time: f32,
    /// Frame delta time in seconds (for shader built-ins).
    pub delta_time: f32,
    /// Mouse position in screen pixels (for shader built-ins).
    pub mouse_pos: [f32; 2],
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
        let gpu = GpuContext::new(window)?;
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
        Ok(Self {
            gpu,
            sprites,
            geometry,
            shaders,
            postprocess,
            radiance: radiance_pipeline,
            radiance_state: RadianceState::new(),
            textures,
            camera,
            lighting: LightingState::default(),
            render_targets: RenderTargetStore::new(),
            frame_commands: Vec::new(),
            geo_commands: Vec::new(),
            sdf_commands: Vec::new(),
            sdf_pipeline,
            scale_factor,
            clear_color: [0.1, 0.1, 0.15, 1.0],
            elapsed_time: 0.0,
            delta_time: 0.0,
            mouse_pos: [0.0, 0.0],
            capture_pending: false,
            capture_options: crate::agent::CaptureFrameOptions::default(),
            capture_result: None,
        })
    }

    /// Set geometry commands for the current frame (drained from GeoState in dev.rs).
    pub fn set_geo_commands(&mut self, cmds: Vec<GeoCommand>) {
        self.geo_commands = cmds;
    }

    /// Set SDF commands for the current frame.
    /// Converts SdfDrawCommand (from scripting ops) to SdfCommand (for rendering).
    pub fn set_sdf_commands(&mut self, cmds: Vec<SdfDrawCommand>) {
        self.sdf_commands = cmds.into_iter().map(convert_sdf_draw_command).collect();
    }

    /// Draw the queued commands (see [`Scene::render`]), apply post-processing and present.
    pub fn render_frame(&mut self) -> Result<()> {
        let output = self.gpu.surface.get_current_texture()?;
        let view = output.texture.create_view(&wgpu::TextureViewDescriptor::default());

        let mut encoder = self.gpu.device.create_command_encoder(
            &wgpu::CommandEncoderDescriptor { label: Some("frame_encoder") },
        );

        // Flush custom shader uniforms with auto-injected built-ins
        self.shaders.flush(
            &self.gpu.queue,
            self.elapsed_time,
            self.delta_time,
            self.camera.viewport_size,
            self.mouse_pos,
        );

        let lighting_uniform = self.lighting.to_uniform();
        let clear_color = wgpu::Color {
            r: self.clear_color[0] as f64,
            g: self.clear_color[1] as f64,
            b: self.clear_color[2] as f64,
            a: self.clear_color[3] as f64,
        };

        // Write camera + lighting uniforms once for the whole frame
        self.sprites.prepare(&self.gpu.device, &self.gpu.queue, &self.camera, &lighting_uniform);
        self.sdf_pipeline.prepare(&self.gpu.queue, &self.camera, 0.0);

        // Run radiance cascade GI compute pass (if enabled)
        let gi_active = self.radiance.compute(
            &self.gpu.device,
            &self.gpu.queue,
            &mut encoder,
            &self.radiance_state,
            &self.lighting,
            &self.camera,
        );

        let has_effects = self.postprocess.has_effects();
        let target = if has_effects { self.postprocess.sprite_target(&self.gpu) } else { &view };
        Scene {
            device: &self.gpu.device,
            queue: &self.gpu.queue,
            textures: &self.textures,
            shaders: &self.shaders,
            sprites: &self.sprites,
            geometry: &mut self.geometry,
            sdf: &mut self.sdf_pipeline,
            sprite_commands: &mut self.frame_commands,
            geo_commands: &mut self.geo_commands,
            sdf_commands: &mut self.sdf_commands,
        }
        .render(&mut encoder, target, clear_color, gi_active.then_some(&self.radiance));
        if has_effects {
            self.postprocess.apply(&self.gpu, &mut encoder, &view);
        }

        self.gpu.queue.submit(std::iter::once(encoder.finish()));

        // Capture the rendered frame if requested (before present consumes the surface)
        if self.capture_pending {
            self.capture_pending = false;
            let opts = self.capture_options.clone();
            self.capture_result = self.capture_surface(&output.texture, &opts);
        }

        output.present();

        self.frame_commands.clear();
        self.geo_commands.clear();
        self.sdf_commands.clear();
        Ok(())
    }

    /// Resize the surface when the window size changes.
    /// GPU surface uses physical pixels; camera viewport uses logical pixels.
    pub fn resize(&mut self, physical_width: u32, physical_height: u32, scale_factor: f32) {
        if physical_width > 0 && physical_height > 0 {
            self.scale_factor = scale_factor;
            self.gpu.config.width = physical_width;
            self.gpu.config.height = physical_height;
            self.gpu.surface.configure(&self.gpu.device, &self.gpu.config);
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
            let auto_scale = (ratio.sqrt() * opts.scale).clamp(0.1, 1.0);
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
            let scaled = image::imageops::resize(&img, scaled_w, scaled_h, image::imageops::FilterType::Gaussian);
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
    pub fn create_render_target(&mut self, id: u32, width: u32, height: u32) {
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
            );
        }
    }

    /// Free a render target's GPU resources and remove it from the texture store.
    pub fn destroy_render_target(&mut self, id: u32) {
        self.render_targets.destroy(id);
        self.textures.unregister_render_target(id);
    }

    /// Render sprite commands into each queued render target (off-screen pre-pass).
    ///
    /// Call this BEFORE `render_frame()` so targets are ready as sprite inputs.
    /// Uses a separate command encoder + GPU submit to avoid ordering conflicts.
    pub fn render_targets_prepass(
        &mut self,
        target_queues: std::collections::HashMap<u32, Vec<SpriteCommand>>,
    ) {
        if target_queues.is_empty() {
            return;
        }

        let mut encoder = self.gpu.device.create_command_encoder(
            &wgpu::CommandEncoderDescriptor { label: Some("rt_encoder") },
        );
        let lighting_uniform = self.lighting.to_uniform();

        for (target_id, mut cmds) in target_queues {
            let view = self.render_targets.get_view(target_id);
            let dims = self.render_targets.get_dims(target_id);
            if let (Some(view), Some((tw, th))) = (view, dims) {
                sprite::sort_sprites(&mut cmds);
                // Orthographic camera: (0,0) = top-left of the render target
                let target_camera = Camera2D {
                    x: tw as f32 / 2.0,
                    y: th as f32 / 2.0,
                    zoom: 1.0,
                    viewport_size: [tw as f32, th as f32],
                    ..Camera2D::default()
                };
                self.sprites.prepare(&self.gpu.device, &self.gpu.queue, &target_camera, &lighting_uniform);
                self.sprites.render(
                    &self.gpu.device,
                    &self.gpu.queue,
                    &self.textures,
                    &self.shaders,
                    &cmds,
                    view,
                    &mut encoder,
                    Some(wgpu::Color { r: 0.0, g: 0.0, b: 0.0, a: 0.0 }),
                );
            }
        }

        self.gpu.queue.submit(std::iter::once(encoder.finish()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sdf_draw(fill_type: u32) -> SdfDrawCommand {
        SdfDrawCommand {
            sdf_expr: "length(p) - 10.0".to_string(),
            fill_type,
            color: [1.0, 0.0, 0.0, 1.0],
            color2: [0.0, 1.0, 0.0, 1.0],
            fill_param: 2.0,
            palette_params: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 0.0, 0.33, 0.67],
            gradient_scale: 1.5,
            x: 10.0, y: 20.0, bounds: 30.0, layer: 5,
            rotation: 0.1, scale: 2.0, opacity: 0.8,
        }
    }

    // ── convert_sdf_draw_command tests ───────────────────────────────────

    #[test]
    fn test_convert_sdf_solid() {
        let cmd = convert_sdf_draw_command(sdf_draw(0));
        assert!(matches!(cmd.fill, SdfFill::Solid { color } if color == [1.0, 0.0, 0.0, 1.0]));
    }

    #[test]
    fn test_convert_sdf_outline() {
        let cmd = convert_sdf_draw_command(sdf_draw(1));
        assert!(matches!(cmd.fill, SdfFill::Outline { color, thickness }
            if color == [1.0, 0.0, 0.0, 1.0] && thickness == 2.0));
    }

    #[test]
    fn test_convert_sdf_solid_with_outline() {
        let cmd = convert_sdf_draw_command(sdf_draw(2));
        assert!(matches!(cmd.fill, SdfFill::SolidWithOutline { fill, outline, thickness }
            if fill == [1.0, 0.0, 0.0, 1.0] && outline == [0.0, 1.0, 0.0, 1.0] && thickness == 2.0));
    }

    #[test]
    fn test_convert_sdf_gradient() {
        let cmd = convert_sdf_draw_command(sdf_draw(3));
        assert!(matches!(cmd.fill, SdfFill::Gradient { from, to, angle, scale }
            if from == [1.0, 0.0, 0.0, 1.0] && to == [0.0, 1.0, 0.0, 1.0]
            && angle == 2.0 && scale == 1.5));
    }

    #[test]
    fn test_convert_sdf_glow() {
        let cmd = convert_sdf_draw_command(sdf_draw(4));
        assert!(matches!(cmd.fill, SdfFill::Glow { color, intensity }
            if color == [1.0, 0.0, 0.0, 1.0] && intensity == 2.0));
    }

    #[test]
    fn test_convert_sdf_cosine_palette() {
        let cmd = convert_sdf_draw_command(sdf_draw(5));
        assert!(matches!(cmd.fill, SdfFill::CosinePalette { a, b, c, d }
            if a == [0.5, 0.5, 0.5] && b == [0.5, 0.5, 0.5]
            && c == [1.0, 1.0, 1.0] && d == [0.0, 0.33, 0.67]));
    }

    #[test]
    fn test_convert_sdf_unknown_fallback() {
        let cmd = convert_sdf_draw_command(sdf_draw(99));
        assert!(matches!(cmd.fill, SdfFill::Solid { color } if color == [1.0, 0.0, 0.0, 1.0]));
    }

    #[test]
    fn test_convert_sdf_field_passthrough() {
        let cmd = convert_sdf_draw_command(sdf_draw(0));
        assert_eq!(cmd.sdf_expr, "length(p) - 10.0");
        assert_eq!(cmd.x, 10.0);
        assert_eq!(cmd.y, 20.0);
        assert_eq!(cmd.bounds, 30.0);
        assert_eq!(cmd.layer, 5);
        assert_eq!(cmd.rotation, 0.1);
        assert_eq!(cmd.scale, 2.0);
        assert_eq!(cmd.opacity, 0.8);
    }
}
