use super::geometry::GeometryBatch;
use super::radiance::RadiancePipeline;
use super::sdf::{SdfCommand, SdfPipelineStore};
use super::shader::ShaderStore;
use super::sprite::{sort_sprites, SpriteCommand, SpritePipeline};
use super::texture::TextureStore;
use crate::scripting::geometry_ops::GeoCommand;

/// The commands of one frame and the pipelines that draw them.
pub struct Scene<'a> {
    pub device: &'a wgpu::Device,
    pub queue: &'a wgpu::Queue,
    pub textures: &'a TextureStore,
    pub shaders: &'a ShaderStore,
    pub sprites: &'a SpritePipeline,
    pub geometry: &'a mut GeometryBatch,
    pub sdf: &'a mut SdfPipelineStore,
    pub sprite_commands: &'a mut [SpriteCommand],
    pub geo_commands: &'a mut [GeoCommand],
    /// Always in world space.
    pub sdf_commands: &'a mut [SdfCommand],
}

impl Scene<'_> {
    /// Draw the world, add global illumination to it, then draw screen space on top.
    /// Each of the two spaces is drawn in layer order. Lighting and GI only reach the world.
    pub fn render(
        mut self,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        clear_color: wgpu::Color,
        gi: Option<&RadiancePipeline>,
    ) {
        sort_sprites(self.sprite_commands);
        self.geo_commands.sort_by_key(|c| (c.screen_space(), c.layer()));
        self.sdf_commands.sort_by_key(|c| c.layer);

        self.render_space(false, encoder, target, Some(clear_color));
        if let Some(gi) = gi {
            gi.compose(encoder, target);
        }
        self.render_space(true, encoder, target, None);
    }

    fn render_space(
        &mut self,
        screen_space: bool,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        mut clear_color: Option<wgpu::Color>,
    ) {
        let sprite_split = self.sprite_commands.partition_point(|c| !c.screen_space);
        let geo_split = self.geo_commands.partition_point(|c| !c.screen_space());
        let (sprites, geo, sdf) = if screen_space {
            (&self.sprite_commands[sprite_split..], &self.geo_commands[geo_split..], &[][..])
        } else {
            (&self.sprite_commands[..sprite_split], &self.geo_commands[..geo_split], &*self.sdf_commands)
        };

        let mut schedule = build_render_schedule(sprites, geo, sdf);
        if schedule.is_empty() && clear_color.is_some() {
            // Nothing to draw, but the target still needs its clear.
            schedule.push(RenderOp::Sprites { start: 0, end: 0 });
        }
        for op in schedule {
            let clear = clear_color.take();
            match op {
                RenderOp::Sprites { start, end } => self.sprites.render(
                    self.device, self.queue, self.textures, self.shaders,
                    &sprites[start..end], target, encoder, clear,
                ),
                RenderOp::Geometry { start, end } => self.geometry.flush_commands(
                    self.device, encoder, target,
                    self.sprites.camera_bind_group(screen_space), &geo[start..end], clear,
                ),
                RenderOp::Sdf { start, end } => {
                    self.sdf.render(self.device, encoder, target, &sdf[start..end], clear)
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
            blend_mode: 0, shader_id: 0, screen_space: false,
        }
    }

    fn geo(layer: i32) -> GeoCommand {
        GeoCommand::Triangle {
            x1: 0.0, y1: 0.0, x2: 16.0, y2: 0.0, x3: 8.0, y3: 16.0,
            r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer, screen_space: false,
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
