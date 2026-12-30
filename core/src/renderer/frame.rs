use super::lighting::LightingState;
use super::mist::Mist;
use super::radiance::RadianceState;
use super::sdf::SdfCommand;
use super::shader::SHADER_SLOTS;
use super::sprite::SpriteCommand;

/// Everything the renderer draws for one frame, as the game submitted it.
/// It mirrors `FrameOutput` in runtime/host/types.ts.
#[derive(Clone, Debug)]
pub struct Frame {
    /// Top-left corner of the view in world units.
    pub camera_x: f32,
    pub camera_y: f32,
    pub camera_zoom: f32,
    /// A color as the game gave it, like every other color in a frame. The shaders convert the others.
    pub clear_color: [f32; 4],
    pub lighting: LightingState,
    pub radiance: RadianceState,
    pub shader_uses: Vec<ShaderUse>,
    /// Effect ID, slot and value of each write.
    pub effect_params: Vec<(u32, u32, [f32; 4])>,
    /// In drawing order. The passes of a render target follow each other.
    pub passes: Vec<Pass>,
    /// The game asks for the whole screen, or to leave it.
    pub fullscreen: Option<bool>,
}

impl Default for Frame {
    fn default() -> Self {
        Self {
            camera_x: 0.0,
            camera_y: 0.0,
            camera_zoom: 1.0,
            clear_color: [0.35, 0.35, 0.425, 1.0],
            lighting: LightingState::default(),
            radiance: RadianceState::default(),
            shader_uses: Vec::new(),
            effect_params: Vec::new(),
            passes: Vec::new(),
            fullscreen: None,
        }
    }
}

impl Frame {
    /// The background as an amount of light, which is what a target is cleared with. As `to_linear` in shaders/color.wgsl.
    pub fn clear_light(&self) -> wgpu::Color {
        let [r, g, b, a] = self.clear_color.map(f64::from);
        let to_linear = |c: f64| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
        wgpu::Color { r: to_linear(r), g: to_linear(g), b: to_linear(b), a }
    }
}

/// A custom shader with what it reads. Sprites say which of these they are drawn with.
#[derive(Clone, Debug, PartialEq)]
pub struct ShaderUse {
    pub shader: u32,
    pub values: [[f32; 4]; SHADER_SLOTS],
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
    /// Goes over what is on its layer and those below. [`SpritePipeline::move_mist`](super::SpritePipeline::move_mist) comes first.
    pub mist: Option<Mist>,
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

/// A colored triangle, a thick line, or an ellipse.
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
    /// Around (x, y).
    Ellipse {
        x: f32, y: f32,
        rx: f32, ry: f32,
        r: f32, g: f32, b: f32, a: f32,
        layer: i32,
        /// Index into the masks of the pass, from 1. 0 for none.
        mask: u32,
    },
}

impl GeoCommand {
    pub fn layer(&self) -> i32 {
        match self {
            GeoCommand::Triangle { layer, .. } | GeoCommand::LineSeg { layer, .. } | GeoCommand::Ellipse { layer, .. } => *layer,
        }
    }

    pub fn mask(&self) -> u32 {
        match self {
            GeoCommand::Triangle { mask, .. } | GeoCommand::LineSeg { mask, .. } | GeoCommand::Ellipse { mask, .. } => *mask,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_background_is_cleared_with_the_light_that_shows_its_color() {
        // From the table of the sRGB standard, IEC 61966-2-1: 188 is half the light, 100 an eighth, and 5 is on the straight part
        let frame = Frame { clear_color: [188.0 / 255.0, 100.0 / 255.0, 5.0 / 255.0, 1.0], ..Default::default() };
        let light = frame.clear_light();
        for (got, want) in [(light.r, 0.50289), (light.g, 0.12744), (light.b, 0.00152), (light.a, 1.0)] {
            assert!((got - want).abs() < 0.00001, "{got}, want {want}");
        }
    }
}
