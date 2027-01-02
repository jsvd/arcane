//! Masks and depth. A pass that uses either draws with a depth-stencil attachment.
//!
//! The stencil holds the area of one mask at a time. It starts at 1. A mask adds 1 to the pixels
//! inside, and an inverted one puts 0 there. The reference counts the masks that added, so a pixel
//! is in all of them if it equals the reference. 0 never does.

use super::geometry::ShapeLayer;
use super::sprite::{Phase, SpriteCommand};

/// WebGPU asks every device for this format. [`supported`] says whether the driver has it.
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth24PlusStencil8;

/// What the stencil starts at, and the reference of the first mask.
pub const STENCIL_START: u32 = 1;

/// Sprites with a depth in one pass. Each of them has a value of its own in 24 bits.
const DEPTH_STEPS: f32 = (1 << 23) as f32;

pub fn supported(adapter: &wgpu::Adapter) -> bool {
    adapter.get_texture_format_features(FORMAT).allowed_usages.contains(wgpu::TextureUsages::RENDER_ATTACHMENT)
}

/// What drawing into one surface takes besides its colors: the depth-stencil attachment and the layer of its shapes.
/// Each is made when a pass first needs it, and again when the surface has another size. Every pass clears
/// it before use, so nothing in it lasts.
#[derive(Default)]
pub struct Attachment {
    depth_stencil: Option<([u32; 2], wgpu::TextureView)>,
    pub(super) shapes: ShapeLayer,
}

impl Attachment {
    pub fn view(&mut self, device: &wgpu::Device, size: [u32; 2]) -> &wgpu::TextureView {
        if self.depth_stencil.as_ref().is_some_and(|(old, _)| *old != size) {
            self.depth_stencil = None; // Free the old one first
        }
        let (_, view) = self.depth_stencil.get_or_insert_with(|| {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("depth_stencil"),
                size: wgpu::Extent3d { width: size[0], height: size[1], depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: FORMAT,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            (size, texture.create_view(&Default::default()))
        });
        view
    }

    /// The size of the layer of shapes, which is 0 by 0 while there is none.
    pub fn layer_size(&self) -> [u32; 2] {
        self.shapes.size()
    }

    /// The size of the depth-stencil attachment, if there is one.
    pub fn size(&self) -> Option<[u32; 2]> {
        self.depth_stencil.as_ref().map(|(size, _)| *size)
    }
}

/// How a draw uses the attachment of its render pass.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Stencil {
    /// The render pass has none.
    Absent,
    /// Draw everywhere.
    Ignore,
    /// Draw only inside the mask.
    Inside,
    /// Show nothing, and keep only these pixels in the mask.
    Add,
    /// Show nothing, and take these pixels out of the mask.
    Remove,
}

impl Stencil {
    /// Whether this draws the area of a mask, and not something to see.
    pub fn is_area(self) -> bool {
        matches!(self, Stencil::Add | Stencil::Remove)
    }

    pub fn color_writes(self) -> wgpu::ColorWrites {
        if self.is_area() { wgpu::ColorWrites::empty() } else { wgpu::ColorWrites::ALL }
    }

    pub fn state(self, phase: Phase) -> Option<wgpu::DepthStencilState> {
        use wgpu::{CompareFunction, StencilOperation};
        let (compare, pass_op) = match self {
            Stencil::Absent => return None,
            Stencil::Ignore => (CompareFunction::Always, StencilOperation::Keep),
            Stencil::Inside => (CompareFunction::Equal, StencilOperation::Keep),
            Stencil::Add => (CompareFunction::Equal, StencilOperation::IncrementClamp),
            Stencil::Remove => (CompareFunction::Equal, StencilOperation::Zero),
        };
        let face = wgpu::StencilFaceState {
            compare, fail_op: StencilOperation::Keep, depth_fail_op: StencilOperation::Keep, pass_op,
        };
        Some(wgpu::DepthStencilState {
            format: FORMAT,
            depth_write_enabled: phase == Phase::Cutout,
            depth_compare: if phase == Phase::Flat { CompareFunction::Always } else { CompareFunction::GreaterEqual },
            stencil: wgpu::StencilState { front: face, back: face, read_mask: 0xff, write_mask: 0xff },
            bias: Default::default(),
        })
    }
}

/// Replace the depths of sprites by values for the depth buffer, which starts at 0. They only say
/// which comes first, so any two depths stay apart and there is no range to choose. A higher layer
/// is in front of all depths of a lower one. Of equal depths, the sprite that was drawn later is in front.
pub fn rank_depths(sprites: &mut [SpriteCommand]) {
    // Adding 0 makes -0 equal to 0
    let depth = |s: &SpriteCommand| s.depth.map(|depth| depth + 0.0);
    let mut order: Vec<usize> = (0..sprites.len()).filter(|&i| sprites[i].depth.is_some()).collect();
    order.sort_by(|&a, &b| {
        let (a, b) = (&sprites[a], &sprites[b]);
        a.layer.cmp(&b.layer).then_with(|| depth(a).unwrap().total_cmp(&depth(b).unwrap()))
    });
    for (rank, index) in order.into_iter().enumerate() {
        sprites[index].depth = Some((rank + 1) as f32 / DEPTH_STEPS);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sprite(layer: i32, depth: Option<f32>) -> SpriteCommand {
        SpriteCommand {
            texture_id: 1, x: 0.0, y: 0.0, w: 1.0, h: 1.0, layer, uv_x: 0.0, uv_y: 0.0, uv_w: 1.0, uv_h: 1.0, repeat: false,
            tint_r: 1.0, tint_g: 1.0, tint_b: 1.0, tint_a: 1.0, rotation: 0.0, origin_x: 0.5, origin_y: 0.5,
            flip_x: false, flip_y: false, opacity: 1.0, blend_mode: 0, shader_use: 0, material_id: 0,
            depth, soft: false, mask: 0, mesh: None, place: None,
        }
    }

    #[test]
    fn any_two_depths_stay_apart_and_layers_come_first() {
        // From far to near. Neighbours differ by the last bit, or by 60 powers of ten.
        let near_one = f32::from_bits(1.0f32.to_bits() + 1);
        let order = [
            (-1, 1e30), (0, f32::MIN), (0, -1e-30), (0, 0.0), (0, 1e-30), (0, 1.0), (0, near_one), (0, 1e30), (1, -5.0),
        ];
        let mut sprites: Vec<_> = order.iter().rev().map(|&(layer, depth)| sprite(layer, Some(depth))).collect();
        sprites.extend([sprite(0, None), sprite(0, Some(-0.0)), sprite(1, Some(-5.0))]);
        rank_depths(&mut sprites);
        let depths: Vec<f32> = sprites[..9].iter().rev().map(|s| s.depth.unwrap()).collect();
        assert!(depths.windows(2).all(|pair| pair[0] < pair[1]), "{depths:?}");
        assert!(depths[0] > 0.0 && depths[8] < 1.0, "{depths:?}");
        assert_eq!(sprites[9].depth, None);
        // Equal to one of them and drawn later, so right in front of it. -0 is 0
        let ranks = [&sprites[5], &sprites[10], &sprites[4], &sprites[0], &sprites[11]].map(|s| s.depth.unwrap() * DEPTH_STEPS);
        assert_eq!(ranks, [4.0, 5.0, 6.0, 10.0, 11.0]);
    }

    #[test]
    fn neighbours_differ_in_24_bits_up_to_the_last_rank() {
        let stored = |rank: u32| (f64::from(rank as f32 / DEPTH_STEPS) * f64::from((1 << 24) - 1)).round() as u32;
        for rank in [1, 2, 1000, 1 << 22, (1 << 23) - 2] {
            assert!(stored(rank + 1) > stored(rank) && stored(rank) > 0, "rank {rank}");
        }
    }
}
