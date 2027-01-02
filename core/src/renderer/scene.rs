use super::camera::Camera2D;
use super::depth_stencil::{rank_depths, Attachment, Stencil, STENCIL_START};
use super::frame::{GeoCommand, Mask, Pass};
use super::geometry::{needs_layer, GeometryBatch};
use super::lighting::LightingUniform;
use super::radiance::RadiancePipeline;
use super::rendertarget::RenderTargetStore;
use super::sdf::{SdfCommand, SdfPipelineStore};
use super::shader::ShaderStore;
use super::sprite::{sort_sprites, sort_sprites_by_depth, SpriteCommand, SpritePipeline, SpriteStats};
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
    /// Whether the device has depth-stencil attachments. Without them a depth sorts sprites, which looks
    /// the same, and masks have no effect.
    pub depth_stencil: bool,
}

/// What passes draw into.
pub struct Surface<'a> {
    pub color: &'a wgpu::TextureView,
    /// In device pixels.
    pub size: [u32; 2],
    pub attachment: &'a mut Attachment,
}

/// What it took to draw something.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Cost {
    pub render_passes: u32,
    pub draws: u32,
}

impl std::ops::AddAssign for Cost {
    fn add_assign(&mut self, other: Self) {
        self.render_passes += other.render_passes;
        self.draws += other.draws;
    }
}

impl Scene<'_> {
    /// Point the camera and set the lights for the next [`render`](Self::render). This writes to
    /// buffers that all pending work shares, so submit the encoder of the last one first.
    /// `size` is that of the surface, in device pixels.
    pub fn prepare(&mut self, camera: &Camera2D, size: [u32; 2], lighting: &LightingUniform) {
        self.geometry.set_views(camera);
        self.sprites.prepare(self.device, self.queue, camera, lighting);
        self.sprites.set_surface(self.queue, size);
        self.sdf.prepare(self.queue, camera, 0.0);
    }

    /// Draw the passes that go into render targets. Each target starts out transparent and shows
    /// its whole area from the corner, whatever the window's camera does.
    pub fn render_targets(&mut self, targets: &mut RenderTargetStore, passes: &mut [Pass], lighting: &LightingUniform) -> Cost {
        let mut cost = Cost::default();
        for passes in passes.chunk_by_mut(|a, b| a.target == b.target) {
            let Some(id) = passes[0].target else { continue };
            let Some(target) = targets.targets.get_mut(&id) else { continue };
            let (width, height) = (target.width, target.height);
            self.prepare(&Camera2D::for_target(width, height), [width, height], lighting);
            let mut encoder = self.device.create_command_encoder(
                &wgpu::CommandEncoderDescriptor { label: Some("render_target_encoder") },
            );
            let surface = Surface { color: &target.view, size: [width, height], attachment: &mut target.attachment };
            cost += self.render(passes, &mut encoder, surface, wgpu::Color::TRANSPARENT, None);
            self.queue.submit([encoder.finish()]);
        }
        cost
    }

    /// Clear a surface and draw its passes in order. Global illumination is added to the world,
    /// so it goes in before the first pass in screen space. Lighting never reaches screen space.
    pub fn render(
        &mut self,
        passes: &mut [Pass],
        encoder: &mut wgpu::CommandEncoder,
        mut surface: Surface<'_>,
        clear_color: wgpu::Color,
        mut gi: Option<&RadiancePipeline>,
    ) -> Cost {
        surface.attachment.shapes.next_frame();
        // What GI is composed with is one draw in a pass of its own
        let mut cost = if gi.is_some() { Cost { render_passes: 1, draws: 1 } } else { Cost::default() };
        let mut clear_color = Some(clear_color);
        if passes.first().is_none_or(|pass| pass.screen_space) {
            // Without a world the surface still needs its clear, also for GI to light it.
            cost += self.render_pass(&mut Pass::default(), encoder, &mut surface, &mut clear_color, None);
        }
        for pass in passes {
            if pass.screen_space {
                if let Some(gi) = gi.take() {
                    gi.compose(encoder, surface.color);
                }
            }
            cost += self.render_pass(pass, encoder, &mut surface, &mut clear_color, gi);
        }
        if let Some(gi) = gi {
            gi.compose(encoder, surface.color);
        }
        cost
    }

    /// Draw one pass in layer order. `gi` is what will be composed over it afterwards.
    fn render_pass(
        &mut self,
        pass: &mut Pass,
        encoder: &mut wgpu::CommandEncoder,
        surface: &mut Surface<'_>,
        clear_color: &mut Option<wgpu::Color>,
        gi: Option<&RadiancePipeline>,
    ) -> Cost {
        let has_depth = pass.has_depth();
        let attached = self.depth_stencil && (has_depth || !pass.masks.is_empty());
        if !self.depth_stencil && !pass.masks.is_empty() {
            static ONCE: std::sync::Once = std::sync::Once::new();
            ONCE.call_once(|| eprintln!("[arcane] This GPU has no stencil buffer, so masks have no effect"));
        }
        if has_depth {
            for sprite in &mut pass.sprites {
                sprite.soft = self.textures.is_soft(sprite.texture_id);
            }
            rank_depths(&mut pass.sprites);
        }
        if has_depth && !attached {
            sort_sprites_by_depth(&mut pass.sprites);
        } else {
            sort_sprites(&mut pass.sprites);
        }
        pass.shapes.sort_by_key(|c| (c.layer(), c.mask()));
        pass.sdf.sort_by_key(|c| (c.layer, c.mask));

        let mist = pass.mist.as_ref().filter(|mist| mist.dots[0] > 0).map(|mist| mist.layer);
        let mut schedule = schedule_with_mist(&pass.sprites, &pass.shapes, &pass.sdf, mist);
        if schedule.is_empty() && clear_color.is_some() {
            schedule.push(RenderOp::Sprites { start: 0, end: 0 });
        }
        if attached {
            return self.render_attached(pass, &schedule, encoder, surface, clear_color, gi);
        }
        let mut cost = Cost::default();
        for op in schedule {
            let clear = clear_color.take();
            cost += match op {
                RenderOp::Sprites { start, end } => {
                    let SpriteStats { draws, .. } = self.sprites.render(
                        self.device, self.queue, self.textures, self.shaders,
                        &pass.sprites[start..end], &pass.vertices, pass.screen_space, surface.color, encoder, clear,
                        gi.and_then(RadiancePipeline::light),
                    );
                    Cost { render_passes: 1, draws }
                }
                RenderOp::Geometry { start, end } => {
                    let shapes = &pass.shapes[start..end];
                    let mut cost = if needs_layer(shapes) { self.draw_shape_layer(pass.screen_space, shapes, encoder, surface) } else { Cost::default() };
                    let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("shapes_render_pass"),
                        color_attachments: &[Some(color_attachment(surface.color, clear))],
                        depth_stencil_attachment: None,
                        timestamp_writes: None,
                        occlusion_query_set: None,
                    });
                    let camera = self.sprites.camera_bind_group(pass.screen_space);
                    let draws = self.geometry.draw_shapes(
                        self.device, &mut render_pass, camera, shapes, &surface.attachment.shapes, Stencil::Absent,
                    );
                    cost += Cost { render_passes: 1, draws };
                    cost
                }
                RenderOp::Sdf { start, end } => {
                    self.sdf.render(self.device, encoder, surface.color, &pass.sdf[start..end], clear)
                }
                RenderOp::Mist => {
                    let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                        label: Some("mist_render_pass"),
                        color_attachments: &[Some(color_attachment(surface.color, clear))],
                        depth_stencil_attachment: None,
                        timestamp_writes: None,
                        occlusion_query_set: None,
                    });
                    Cost { render_passes: 1, draws: self.sprites.draw_mist(self.device, &mut render_pass, Stencil::Absent) }
                }
            };
        }
        cost
    }

    /// Draw shapes into the layer of the surface, for a render pass that comes next.
    fn draw_shape_layer(
        &mut self, screen_space: bool, shapes: &[GeoCommand], encoder: &mut wgpu::CommandEncoder, surface: &mut Surface<'_>,
    ) -> Cost {
        self.geometry.draw_layer(
            self.device, encoder, self.sprites.camera_bind_group(screen_space), screen_space, shapes, surface.size,
            &mut surface.attachment.shapes,
        )
    }

    /// Draw a sorted pass that has masks or depth. The depth buffer lasts for the pass. The stencil
    /// lasts for one render pass, which holds one mask, so nothing can leak out of it. So does the layer of shapes.
    fn render_attached(
        &mut self,
        pass: &mut Pass,
        schedule: &[RenderOp],
        encoder: &mut wgpu::CommandEncoder,
        surface: &mut Surface<'_>,
        clear_color: &mut Option<wgpu::Color>,
        gi: Option<&RadiancePipeline>,
    ) -> Cost {
        let mut cost = Cost::default();
        for mask in &mut pass.masks {
            sort_sprites(&mut mask.world.sprites);
            sort_sprites(&mut mask.screen.sprites);
        }
        let steps = split_by_mask(schedule, pass);
        let mut depth = wgpu::LoadOp::Clear(0.0);
        for (mask, steps) in group_steps(&steps, &pass.shapes) {
            for (_, op) in steps {
                if let Some(shapes) = layer_of(op, &pass.shapes) {
                    cost += self.draw_shape_layer(pass.screen_space, shapes, encoder, surface);
                }
            }
            let mut render_pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("masked_render_pass"),
                color_attachments: &[Some(color_attachment(surface.color, clear_color.take()))],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: surface.attachment.view(self.device, surface.size),
                    depth_ops: Some(wgpu::Operations { load: depth, store: wgpu::StoreOp::Store }),
                    stencil_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(STENCIL_START),
                        store: wgpu::StoreOp::Discard,
                    }),
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            depth = wgpu::LoadOp::Load;
            cost += Cost { render_passes: 1, draws: self.draw_mask(&mut render_pass, &pass.masks, mask) };
            for (mask, op) in steps {
                let stencil = if *mask == 0 { Stencil::Ignore } else { Stencil::Inside };
                cost.draws += match *op {
                    RenderOp::Sprites { start, end } => {
                        let stats = self.sprites.draw(
                            self.device, self.textures, self.shaders, &pass.sprites[start..end], &pass.vertices,
                            pass.screen_space, &mut render_pass, stencil, gi.and_then(RadiancePipeline::light),
                        );
                        stats.draws
                    }
                    RenderOp::Geometry { start, end } => {
                        let camera = self.sprites.camera_bind_group(pass.screen_space);
                        self.geometry.draw_shapes(
                            self.device, &mut render_pass, camera, &pass.shapes[start..end], &surface.attachment.shapes, stencil,
                        )
                    }
                    RenderOp::Sdf { start, end } => {
                        self.sdf.draw(self.device, &mut render_pass, &pass.sdf[start..end], stencil)
                    }
                    RenderOp::Mist => self.sprites.draw_mist(self.device, &mut render_pass, stencil),
                };
            }
        }
        cost
    }

    /// Put a mask and those around it into a fresh stencil, and set the reference of a pixel inside.
    /// Returns the draw calls.
    fn draw_mask(&mut self, render_pass: &mut wgpu::RenderPass<'_>, masks: &[Mask], id: u32) -> u32 {
        let mut draws = 0;
        let mut nested = Vec::new();
        let mut at = id;
        while at != 0 {
            let mask = &masks[at as usize - 1];
            nested.push(mask);
            at = mask.within;
        }
        let mut reference = STENCIL_START;
        for mask in nested.into_iter().rev() {
            render_pass.set_stencil_reference(reference);
            let stencil = if mask.inverted { Stencil::Remove } else { Stencil::Add };
            for (screen_space, area) in [(false, &mask.world), (true, &mask.screen)] {
                draws += self.sprites.draw(
                    self.device, self.textures, self.shaders, &area.sprites, &area.vertices, screen_space, render_pass,
                    stencil, None,
                ).draws;
                let camera = self.sprites.camera_bind_group(screen_space);
                draws += self.geometry.draw_area(self.device, render_pass, camera, &area.shapes, stencil);
            }
            if !mask.inverted {
                reference += 1;
            }
        }
        render_pass.set_stencil_reference(reference);
        draws
    }
}

/// Cut the steps of a sorted pass where the mask changes.
fn split_by_mask(schedule: &[RenderOp], pass: &Pass) -> Vec<(u32, RenderOp)> {
    fn cut<T>(
        items: &[T], start: usize, end: usize, mask: impl Fn(&T) -> u32, op: impl Fn(usize, usize) -> RenderOp,
        steps: &mut Vec<(u32, RenderOp)>,
    ) {
        let mut at = start;
        for run in items[start..end].chunk_by(|a, b| mask(a) == mask(b)) {
            steps.push((mask(&run[0]), op(at, at + run.len())));
            at += run.len();
        }
    }
    let mut steps = Vec::new();
    for op in schedule {
        match *op {
            RenderOp::Sprites { start, end } => {
                cut(&pass.sprites, start, end, |c| c.mask, |start, end| RenderOp::Sprites { start, end }, &mut steps)
            }
            RenderOp::Geometry { start, end } => {
                cut(&pass.shapes, start, end, GeoCommand::mask, |start, end| RenderOp::Geometry { start, end }, &mut steps)
            }
            RenderOp::Sdf { start, end } => {
                cut(&pass.sdf, start, end, |c| c.mask, |start, end| RenderOp::Sdf { start, end }, &mut steps)
            }
            RenderOp::Mist => steps.push((0, RenderOp::Mist)),
        }
    }
    steps
}

/// Draw over what a surface shows, or clear it first.
fn color_attachment(view: &wgpu::TextureView, clear: Option<wgpu::Color>) -> wgpu::RenderPassColorAttachment<'_> {
    wgpu::RenderPassColorAttachment {
        view,
        resolve_target: None,
        ops: wgpu::Operations {
            load: clear.map_or(wgpu::LoadOp::Load, wgpu::LoadOp::Clear),
            store: wgpu::StoreOp::Store,
        },
    }
}

/// The shapes of a step that go into a layer first, if any do.
fn layer_of<'a>(op: &RenderOp, shapes: &'a [GeoCommand]) -> Option<&'a [GeoCommand]> {
    match *op {
        RenderOp::Geometry { start, end } => Some(&shapes[start..end]).filter(|shapes| needs_layer(shapes)),
        _ => None,
    }
}

/// Group steps so that each group needs at most one mask, which comes first, and one layer of shapes. Always at
/// least one group.
fn group_steps<'a>(mut steps: &'a [(u32, RenderOp)], shapes: &[GeoCommand]) -> Vec<(u32, &'a [(u32, RenderOp)])> {
    let mut groups = Vec::new();
    while groups.is_empty() || !steps.is_empty() {
        let (mut mask, mut has_layer) = (0, false);
        let mut fits = |(other, op): &(u32, RenderOp)| {
            let is_layer = layer_of(op, shapes).is_some();
            if (*other != 0 && mask != 0 && *other != mask) || (is_layer && has_layer) {
                return false;
            }
            mask = mask.max(*other);
            has_layer |= is_layer;
            true
        };
        let end = steps.iter().take_while(|step| fits(step)).count();
        let (group, rest) = steps.split_at(end);
        groups.push((mask, group));
        steps = rest;
    }
    groups
}

/// A single step in the interleaved render schedule.
/// Sprites, geometry, and SDF commands are merged by layer so that layer ordering
/// is respected across all pipeline types.
#[derive(Clone, Copy, Debug, PartialEq)]
enum RenderOp {
    /// Render a contiguous range of sorted sprite commands.
    Sprites { start: usize, end: usize },
    /// Render a contiguous range of sorted geometry commands.
    Geometry { start: usize, end: usize },
    /// Render a contiguous range of sorted SDF commands.
    Sdf { start: usize, end: usize },
    /// Put the mist over what came before.
    Mist,
}

/// [`build_render_schedule`], with the mist after everything on its layer.
fn schedule_with_mist(sprites: &[SpriteCommand], geo: &[GeoCommand], sdf: &[SdfCommand], mist: Option<i32>) -> Vec<RenderOp> {
    let Some(layer) = mist else { return build_render_schedule(sprites, geo, sdf) };
    let [s, g, d] = [
        sprites.partition_point(|c| c.layer <= layer), geo.partition_point(|c| c.layer() <= layer), sdf.partition_point(|c| c.layer <= layer),
    ];
    let mut schedule = build_render_schedule(&sprites[..s], &geo[..g], &sdf[..d]);
    schedule.push(RenderOp::Mist);
    schedule.extend(build_render_schedule(&sprites[s..], &geo[g..], &sdf[d..]).into_iter().map(|op| match op {
        RenderOp::Sprites { start, end } => RenderOp::Sprites { start: start + s, end: end + s },
        RenderOp::Geometry { start, end } => RenderOp::Geometry { start: start + g, end: end + g },
        RenderOp::Sdf { start, end } => RenderOp::Sdf { start: start + d, end: end + d },
        RenderOp::Mist => op,
    }));
    schedule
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
            uv_x: 0.0, uv_y: 0.0, uv_w: 1.0, uv_h: 1.0, repeat: false,
            tint_r: 1.0, tint_g: 1.0, tint_b: 1.0, tint_a: 1.0,
            rotation: 0.0, origin_x: 0.5, origin_y: 0.5,
            flip_x: false, flip_y: false, opacity: 1.0,
            blend_mode: 0, shader_use: 0, material_id: 0, depth: None, soft: false, mask: 0, mesh: None, place: None,
        }
    }

    fn geo(layer: i32) -> GeoCommand {
        GeoCommand::Triangle {
            x1: 0.0, y1: 0.0, x2: 16.0, y2: 0.0, x3: 8.0, y3: 16.0,
            r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer, mask: 0,
        }
    }

    fn sdf(layer: i32) -> SdfCommand {
        SdfCommand {
            sdf_expr: "length(p) - 10.0".to_string(),
            fill: SdfFill::Solid { color: [1.0, 0.0, 0.0, 1.0] },
            x: 32.0, y: 32.0, bounds: 15.0, layer,
            rotation: 0.0, scale: 1.0, opacity: 1.0, mask: 0,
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
                RenderOp::Mist => panic!("nobody drew mist"),
            }
        }
        assert_eq!(sprite_count, 3, "all sprites consumed");
        assert_eq!(geo_count, 2, "all geo consumed");
        assert_eq!(sdf_count, 1, "all sdf consumed");
    }

    #[test]
    fn mist_goes_over_all_kinds_on_its_layer_and_those_below() {
        let sprites = |start, end| RenderOp::Sprites { start, end };
        let layers = [sprite(0), sprite(1), sprite(2)];
        assert_eq!(schedule_with_mist(&layers, &[], &[], None), [sprites(0, 3)]);
        assert_eq!(schedule_with_mist(&layers, &[], &[], Some(1)), [sprites(0, 2), RenderOp::Mist, sprites(2, 3)]);
        let shapes = RenderOp::Geometry { start: 0, end: 1 };
        let sdfs = |start| RenderOp::Sdf { start, end: start + 1 };
        assert_eq!(
            schedule_with_mist(&layers, &[geo(1)], &[sdf(1), sdf(5)], Some(1)),
            [sprites(0, 2), shapes, sdfs(0), RenderOp::Mist, sprites(2, 3), sdfs(1)]
        );
        assert_eq!(schedule_with_mist(&[], &[], &[], Some(-3)), [RenderOp::Mist]);
    }

    #[test]
    fn a_mask_is_drawn_again_only_when_another_one_was_in_between() {
        let sprites = |start| RenderOp::Sprites { start, end: start + 1 };
        let steps = |masks: &[u32]| masks.iter().enumerate().map(|(i, m)| (*m, sprites(i))).collect::<Vec<_>>();
        let groups = |masks: &[u32]| {
            group_steps(&steps(masks), &[]).iter().map(|(mask, steps)| (*mask, steps.len())).collect::<Vec<_>>()
        };
        assert_eq!(groups(&[]), [(0, 0)]);
        assert_eq!(groups(&[0, 0]), [(0, 2)]);
        assert_eq!(groups(&[0, 2, 0, 2]), [(2, 4)]);
        assert_eq!(groups(&[1, 0, 2, 1, 0]), [(1, 2), (2, 1), (1, 2)]);
    }

    #[test]
    fn a_group_has_one_layer_of_shapes_and_only_the_mask_that_it_uses() {
        let sprites = |mask| (mask, RenderOp::Sprites { start: 0, end: 1 });
        let shapes = |mask| (mask, RenderOp::Geometry { start: 0, end: 1 });
        let ellipses = |mask| (mask, RenderOp::Geometry { start: 1, end: 2 });
        let ellipse = GeoCommand::Ellipse { x: 0.0, y: 0.0, rx: 1.0, ry: 1.0, r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer: 0, mask: 0 };
        let all = [geo(0), ellipse];
        let groups = |steps: &[(u32, RenderOp)]| {
            group_steps(steps, &all).iter().map(|(mask, steps)| (*mask, steps.len())).collect::<Vec<_>>()
        };
        assert_eq!(groups(&[sprites(1), shapes(0), sprites(1)]), [(1, 3)]);
        assert_eq!(groups(&[shapes(0), shapes(1), sprites(0)]), [(0, 1), (1, 2)]);
        assert_eq!(groups(&[shapes(1), sprites(1), shapes(1)]), [(1, 2), (1, 1)]);
        assert_eq!(groups(&[ellipses(1), sprites(1), shapes(1), sprites(0), ellipses(0)]), [(1, 5)]);
    }
}
