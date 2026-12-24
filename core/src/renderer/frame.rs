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
    },
    LineSeg {
        x1: f32, y1: f32,
        x2: f32, y2: f32,
        thickness: f32,
        r: f32, g: f32, b: f32, a: f32,
        layer: i32,
    },
}

impl GeoCommand {
    pub fn layer(&self) -> i32 {
        match self {
            GeoCommand::Triangle { layer, .. } => *layer,
            GeoCommand::LineSeg { layer, .. } => *layer,
        }
    }
}
