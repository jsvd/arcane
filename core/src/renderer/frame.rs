use super::lighting::LightingState;
use super::radiance::RadianceState;
use super::sdf::SdfCommand;
use super::sprite::SpriteCommand;

/// Everything the renderer draws for one frame, as the game submitted it.
/// It mirrors `FrameOutput` in runtime/host/types.ts.
#[derive(Clone, Debug)]
pub struct Frame {
    /// Top-left corner of the view in world units.
    pub camera_x: f32,
    pub camera_y: f32,
    pub camera_zoom: f32,
    pub clear_color: [f32; 4],
    pub lighting: LightingState,
    pub radiance: RadianceState,
    /// Shader ID, slot and value of each write.
    pub shader_params: Vec<(u32, u32, [f32; 4])>,
    /// Effect ID, slot and value of each write.
    pub effect_params: Vec<(u32, u32, [f32; 4])>,
    /// In drawing order. The passes of a render target follow each other.
    pub passes: Vec<Pass>,
}

impl Default for Frame {
    fn default() -> Self {
        Self {
            camera_x: 0.0,
            camera_y: 0.0,
            camera_zoom: 1.0,
            clear_color: [0.1, 0.1, 0.15, 1.0],
            lighting: LightingState::default(),
            radiance: RadianceState::default(),
            shader_params: Vec::new(),
            effect_params: Vec::new(),
            passes: Vec::new(),
        }
    }
}

/// Things drawn together. Their layers order them, and a later pass covers an earlier one.
#[derive(Clone, Debug, Default)]
pub struct Pass {
    /// The render target to draw into. `None` is the window.
    pub target: Option<u32>,
    /// Coordinates are viewport pixels and nothing is lit. Otherwise they are world units.
    pub screen_space: bool,
    pub sprites: Vec<SpriteCommand>,
    pub shapes: Vec<GeoCommand>,
    pub sdf: Vec<SdfCommand>,
    /// Draws refer to these by their `mask`. Layers order masked draws like any other.
    pub masks: Vec<Mask>,
    /// Positions of deformed meshes. Sprites say where theirs begin.
    pub vertices: Vec<[f32; 2]>,
}

/// An area that limits draws. What it shows does not matter, only which pixels are covered with an
/// alpha of at least 0.5.
#[derive(Clone, Debug, Default)]
pub struct Mask {
    /// An earlier mask that this one lies in, from 1. 0 for none.
    pub within: u32,
    /// Draw outside of the area.
    pub inverted: bool,
    pub world: Area,
    pub screen: Area,
}

#[derive(Clone, Debug, Default)]
pub struct Area {
    pub sprites: Vec<SpriteCommand>,
    pub shapes: Vec<GeoCommand>,
    /// As in [`Pass`].
    pub vertices: Vec<[f32; 2]>,
}

impl Pass {
    pub fn has_depth(&self) -> bool {
        self.sprites.iter().any(|sprite| sprite.depth.is_some())
    }
}

/// A colored triangle or a thick line.
#[derive(Clone, Debug, PartialEq)]
pub enum GeoCommand {
    Triangle {
        x1: f32, y1: f32,
        x2: f32, y2: f32,
        x3: f32, y3: f32,
        r: f32, g: f32, b: f32, a: f32,
        layer: i32,
        /// Index into the masks of the pass, from 1. 0 for none.
        mask: u32,
    },
    LineSeg {
        x1: f32, y1: f32,
        x2: f32, y2: f32,
        thickness: f32,
        r: f32, g: f32, b: f32, a: f32,
        layer: i32,
        /// Index into the masks of the pass, from 1. 0 for none.
        mask: u32,
    },
}

impl GeoCommand {
    pub fn layer(&self) -> i32 {
        match self {
            GeoCommand::Triangle { layer, .. } => *layer,
            GeoCommand::LineSeg { layer, .. } => *layer,
        }
    }

    pub fn mask(&self) -> u32 {
        match self {
            GeoCommand::Triangle { mask, .. } | GeoCommand::LineSeg { mask, .. } => *mask,
        }
    }
}
