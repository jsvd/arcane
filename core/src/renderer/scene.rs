use super::camera::Camera2D;
use super::frame::{GeoCommand, Pass};
use super::geometry::GeometryBatch;
use super::lighting::LightingUniform;
use super::radiance::RadiancePipeline;
use super::rendertarget::RenderTargetStore;
use super::sdf::{SdfCommand, SdfPipelineStore};
use super::shader::ShaderStore;
use super::sprite::{sort_sprites, SpriteCommand, SpritePipeline};
use super::texture::TextureStore;

/// The pipelines that draw the passes of a frame.
pub struct Scene<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub textures: &'a TextureStore,
    pub shaders: &'a ShaderStore,
    pub sprites: &'a SpritePipeline,
    pub geometry: &'a mut GeometryBatch,
    pub sdf: &'a mut SdfPipelineStore,
}

impl Scene<'_> {
    /// Point the camera and set the lights for the next [`render`](Self::render). This writes to
    /// buffers that all pending work shares, so submit the encoder of the last one first.
    pub fn prepare(&self, camera: &Camera2D, lighting: &LightingUniform) {
        self.sprites.prepare(self.device, self.queue, camera, lighting);
        self.sdf.prepare(self.queue, camera, 0.0);
    }

    /// Draw the passes that go into render targets. Each target starts out transparent and shows
    /// its whole area from the corner, whatever the window's camera does.
    pub fn render_targets(&mut self, targets: &RenderTargetStore, passes: &mut [Pass], lighting: &LightingUniform) {
        for passes in passes.chunk_by_mut(|a, b| a.target == b.target) {
            let Some(id) = passes[0].target else { continue };
            let (Some(view), Some((width, height))) = (targets.get_view(id), targets.get_dims(id)) else { continue };
            self.prepare(&Camera2D::for_target(width, height), lighting);
            let mut encoder = self.device.create_command_encoder(
                &wgpu::CommandEncoderDescriptor { label: Some("render_target_encoder") },
            );
            self.render(passes, &mut encoder, view, wgpu::Color::TRANSPARENT, None);
            self.queue.submit([encoder.finish()]);
        }
    }

    /// Clear a surface and draw its passes in order. Global illumination is added to the world,
    /// so it goes in before the first pass in screen space. Lighting never reaches screen space.
    pub fn render(
        &mut self,
        passes: &mut [Pass],
        encoder: &mut wgpu::CommandEncoder,
        surface: &wgpu::TextureView,
        clear_color: wgpu::Color,
        mut gi: Option<&RadiancePipeline>,
    ) {
        let mut clear_color = Some(clear_color);
        if passes.first().is_none_or(|pass| pass.screen_space) {
            // Without a world the surface still needs its clear, also for GI to light it.
            self.render_pass(&mut Pass::default(), encoder, surface, &mut clear_color, None);
        }
        for pass in passes {
            if pass.screen_space {
                if let Some(gi) = gi.take() {
                    gi.compose(encoder, surface);
                }
            }
            self.render_pass(pass, encoder, surface, &mut clear_color, gi);
        }
        if let Some(gi) = gi {
            gi.compose(encoder, surface);
        }
    }

    /// Draw one pass in layer order. `gi` is what will be composed over it afterwards.
    fn render_pass(
        &mut self,
        pass: &mut Pass,
        encoder: &mut wgpu::CommandEncoder,
        surface: &wgpu::TextureView,
        clear_color: &mut Option<wgpu::Color>,
        gi: Option<&RadiancePipeline>,
    ) {
        sort_sprites(&mut pass.sprites);
        pass.shapes.sort_by_key(|c| c.layer());
        pass.sdf.sort_by_key(|c| c.layer);

        let mut schedule = build_render_schedule(&pass.sprites, &pass.shapes, &pass.sdf);
        if schedule.is_empty() && clear_color.is_some() {
            schedule.push(RenderOp::Sprites { start: 0, end: 0 });
        }
        for op in schedule {
            let clear = clear_color.take();
            match op {
                RenderOp::Sprites { start, end } => {
                    self.sprites.render(
                        self.device, self.queue, self.textures, self.shaders,
                        &pass.sprites[start..end], pass.screen_space, surface, encoder, clear,
                        gi.and_then(RadiancePipeline::light),
                    );
                }
                RenderOp::Geometry { start, end } => self.geometry.flush_commands(
                    self.device, encoder, surface,
                    self.sprites.camera_bind_group(pass.screen_space), &pass.shapes[start..end], clear,
                ),
                RenderOp::Sdf { start, end } => {
                    self.sdf.render(self.device, encoder, surface, &pass.sdf[start..end], clear)
                }
            }
        }
    }
}

/// A single step in the interleaved render schedule.
/// Sprites, geometry, and SDF commands are merged by layer so that layer ordering
/// is respected across all pipeline types.
#[derive(Debug, PartialEq)]
enum RenderOp {
    /// Render a contiguous range of sorted sprite commands.
    Sprites { start: usize, end: usize },
    /// Render a contiguous range of sorted geometry commands.
    Geometry { start: usize, end: usize },
    /// Render a contiguous range of sorted SDF commands.
    Sdf { start: usize, end: usize },
}

/// Build an interleaved render schedule from sorted sprite, geometry, and SDF commands.
///
/// All input slices must be pre-sorted by layer. The schedule merges them so that
/// lower layers render first. At the same layer, the order is: sprites, then geometry, then SDF.
fn build_render_schedule(
    sprites: &[SpriteCommand],
    geo: &[GeoCommand],
    sdf: &[SdfCommand],
) -> Vec<RenderOp> {
    let mut schedule = Vec::new();
    let mut si = 0;
    let mut gi = 0;
    let mut di = 0;

    while si < sprites.len() || gi < geo.len() || di < sdf.len() {
        // Get current layer for each type (MAX if exhausted)
        let sprite_layer = if si < sprites.len() { sprites[si].layer } else { i32::MAX };
        let geo_layer = if gi < geo.len() { geo[gi].layer() } else { i32::MAX };
        let sdf_layer = if di < sdf.len() { sdf[di].layer } else { i32::MAX };

        // Find minimum layer
        let min_layer = sprite_layer.min(geo_layer).min(sdf_layer);

        // At the same layer: sprites first, then geo, then SDF
        if sprite_layer == min_layer {
            let start = si;
            // Consume all sprites at or before the next geo/sdf layer
            let bound = geo_layer.min(sdf_layer);
            while si < sprites.len() && sprites[si].layer <= bound {
                si += 1;
            }
            schedule.push(RenderOp::Sprites { start, end: si });
        } else if geo_layer == min_layer {
            let start = gi;
            // Consume geo commands at layers < next sprite layer and <= next sdf layer
            // (sprites come before geo at same layer, but geo comes before sdf)
            let sprite_bound = if si < sprites.len() { sprites[si].layer } else { i32::MAX };
            let sdf_bound = if di < sdf.len() { sdf[di].layer } else { i32::MAX };
            while gi < geo.len() && geo[gi].layer() < sprite_bound && geo[gi].layer() <= sdf_bound {
                gi += 1;
            }
            schedule.push(RenderOp::Geometry { start, end: gi });
        } else {
            let start = di;
            // Consume SDF commands at layers < next sprite/geo layer
            let sprite_bound = if si < sprites.len() { sprites[si].layer } else { i32::MAX };
            let geo_bound = if gi < geo.len() { geo[gi].layer() } else { i32::MAX };
            while di < sdf.len() && sdf[di].layer < sprite_bound && sdf[di].layer < geo_bound {
                di += 1;
            }
            schedule.push(RenderOp::Sdf { start, end: di });
        }
    }

    schedule
}

#[cfg(test)]
mod tests {
    use super::super::sdf::SdfFill;
    use super::*;

    // ── Test helpers ─────────────────────────────────────────────────────

    fn sprite(layer: i32) -> SpriteCommand {
        SpriteCommand {
            texture_id: 1, x: 0.0, y: 0.0, w: 16.0, h: 16.0, layer,
            uv_x: 0.0, uv_y: 0.0, uv_w: 1.0, uv_h: 1.0,
            tint_r: 1.0, tint_g: 1.0, tint_b: 1.0, tint_a: 1.0,
            rotation: 0.0, origin_x: 0.5, origin_y: 0.5,
            flip_x: false, flip_y: false, opacity: 1.0,
            blend_mode: 0, shader_id: 0, material_id: 0,
        }
    }

    fn geo(layer: i32) -> GeoCommand {
        GeoCommand::Triangle {
            x1: 0.0, y1: 0.0, x2: 16.0, y2: 0.0, x3: 8.0, y3: 16.0,
            r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer,
        }
    }

    fn sdf(layer: i32) -> SdfCommand {
        SdfCommand {
            sdf_expr: "length(p) - 10.0".to_string(),
            fill: SdfFill::Solid { color: [1.0, 0.0, 0.0, 1.0] },
            x: 32.0, y: 32.0, bounds: 15.0, layer,
            rotation: 0.0, scale: 1.0, opacity: 1.0,
        }
    }

    // ── build_render_schedule tests ──────────────────────────────────────

    #[test]
    fn test_schedule_empty_inputs() {
        let schedule = build_render_schedule(&[], &[], &[]);
        assert!(schedule.is_empty());
    }

    #[test]
    fn test_schedule_sprites_only() {
        let sprites = vec![sprite(0), sprite(1)];
        let schedule = build_render_schedule(&sprites, &[], &[]);
        assert_eq!(schedule, vec![RenderOp::Sprites { start: 0, end: 2 }]);
    }

    #[test]
    fn test_schedule_geo_only() {
        let geo_cmds = vec![geo(0), geo(1)];
        let schedule = build_render_schedule(&[], &geo_cmds, &[]);
        assert_eq!(schedule, vec![RenderOp::Geometry { start: 0, end: 2 }]);
    }

    #[test]
    fn test_schedule_sdf_only() {
        let sdf_cmds = vec![sdf(0), sdf(1)];
        let schedule = build_render_schedule(&[], &[], &sdf_cmds);
        assert_eq!(schedule, vec![RenderOp::Sdf { start: 0, end: 2 }]);
    }

    #[test]
    fn test_schedule_same_layer_order() {
        // All at layer 0: sprites first, then geo, then sdf
        let sprites = vec![sprite(0)];
        let geo_cmds = vec![geo(0)];
        let sdf_cmds = vec![sdf(0)];
        let schedule = build_render_schedule(&sprites, &geo_cmds, &sdf_cmds);
        assert_eq!(schedule.len(), 3);
        assert_eq!(schedule[0], RenderOp::Sprites { start: 0, end: 1 });
        assert_eq!(schedule[1], RenderOp::Geometry { start: 0, end: 1 });
        assert_eq!(schedule[2], RenderOp::Sdf { start: 0, end: 1 });
    }

    #[test]
    fn test_schedule_interleaved_layers() {
        // sprites at 0, geo at 1, sdf at 2
        let sprites = vec![sprite(0)];
        let geo_cmds = vec![geo(1)];
        let sdf_cmds = vec![sdf(2)];
        let schedule = build_render_schedule(&sprites, &geo_cmds, &sdf_cmds);
        assert_eq!(schedule.len(), 3);
        assert_eq!(schedule[0], RenderOp::Sprites { start: 0, end: 1 });
        assert_eq!(schedule[1], RenderOp::Geometry { start: 0, end: 1 });
        assert_eq!(schedule[2], RenderOp::Sdf { start: 0, end: 1 });
    }

    #[test]
    fn test_schedule_mixed_layers() {
        // sprites at 0 and 2, geo at 1
        let sprites = vec![sprite(0), sprite(2)];
        let geo_cmds = vec![geo(1)];
        let schedule = build_render_schedule(&sprites, &geo_cmds, &[]);
        // Sprite at layer 0 first, then geo at layer 1, then sprite at layer 2
        assert!(schedule.len() >= 2);
        assert!(matches!(schedule[0], RenderOp::Sprites { .. }));
    }

    #[test]
    fn test_schedule_all_consumed() {
        // Verify all commands are consumed (no gaps in ranges)
        let sprites = vec![sprite(0), sprite(0), sprite(1)];
        let geo_cmds = vec![geo(0), geo(2)];
        let sdf_cmds = vec![sdf(1)];
        let schedule = build_render_schedule(&sprites, &geo_cmds, &sdf_cmds);

        let mut sprite_count = 0;
        let mut geo_count = 0;
        let mut sdf_count = 0;
        for op in &schedule {
            match op {
                RenderOp::Sprites { start, end } => sprite_count += end - start,
                RenderOp::Geometry { start, end } => geo_count += end - start,
                RenderOp::Sdf { start, end } => sdf_count += end - start,
            }
        }
        assert_eq!(sprite_count, 3, "all sprites consumed");
        assert_eq!(geo_count, 2, "all geo consumed");
        assert_eq!(sdf_count, 1, "all sdf consumed");
    }
}
