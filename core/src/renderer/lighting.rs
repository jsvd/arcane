use bytemuck::{Pod, Zeroable};

use super::space_light::SpaceLighting;

#[derive(Debug, Clone)]
pub struct PointLight {
    pub x: f32,
    pub y: f32,
    pub radius: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

/// Light that is the same everywhere, and shades normal maps from one side.
#[derive(Debug, Clone)]
pub struct DirectionalLight {
    /// Where it shines to.
    pub angle: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

/// A point light that shines into a cone.
#[derive(Debug, Clone)]
pub struct SpotLight {
    pub x: f32,
    pub y: f32,
    pub angle: f32,
    /// Angle from the middle of the cone to its edge.
    pub spread: f32,
    pub range: f32,
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub intensity: f32,
}

#[derive(Debug, Clone)]
pub struct LightingState {
    pub ambient: [f32; 3],
    pub lights: Vec<PointLight>,
    pub directional_lights: Vec<DirectionalLight>,
    pub spot_lights: Vec<SpotLight>,
    /// Lights with a height, for sprites that have a place. They replace the others there.
    pub space: Option<SpaceLighting>,
}

impl Default for LightingState {
    fn default() -> Self {
        Self {
            ambient: [1.0, 1.0, 1.0], // Full white = no darkening
            lights: Vec::new(),
            directional_lights: Vec::new(),
            spot_lights: Vec::new(),
            space: None,
        }
    }
}

/// Lights of all kinds together. As in runtime/host/layout.ts and shaders/sprite.wgsl. TypeScript reports what does not fit.
pub const MAX_LIGHTS: usize = 16;

/// Part of a cone that is fully bright. The rest fades towards the edge.
const BRIGHT_PART: f32 = 0.75;

/// GPU-aligned light data. `cone` has the direction, and the cosines of the angles where a cone ends and
/// where it begins to fade.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct LightData {
    pub pos_radius: [f32; 4],      // x, y, radius, and 1 for a directional light, which has none of them
    pub color_intensity: [f32; 4], // r, g, b, intensity
    pub cone: [f32; 4],
}

/// A cone that holds every direction.
const ALL_AROUND: [f32; 4] = [0.0, 0.0, -2.0, -1.0];

impl From<&PointLight> for LightData {
    fn from(l: &PointLight) -> Self {
        Self {
            pos_radius: [l.x, l.y, l.radius, 0.0],
            color_intensity: [l.r, l.g, l.b, l.intensity],
            cone: ALL_AROUND,
        }
    }
}

impl From<&DirectionalLight> for LightData {
    fn from(l: &DirectionalLight) -> Self {
        Self {
            pos_radius: [0.0, 0.0, 0.0, 1.0],
            color_intensity: [l.r, l.g, l.b, l.intensity],
            cone: [l.angle.cos(), l.angle.sin(), 0.0, 0.0],
        }
    }
}

impl From<&SpotLight> for LightData {
    fn from(l: &SpotLight) -> Self {
        // With no angle at all, both cosines would be the same
        let spread = l.spread.max(0.01);
        let cone = [l.angle.cos(), l.angle.sin(), spread.cos(), (spread * BRIGHT_PART).cos()];
        Self {
            pos_radius: [l.x, l.y, l.range, 0.0],
            color_intensity: [l.r, l.g, l.b, l.intensity],
            cone: if spread < std::f32::consts::PI { cone } else { ALL_AROUND },
        }
    }
}

/// GPU uniform for lighting. Must be 16-byte aligned.
#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct LightingUniform {
    pub ambient: [f32; 3],
    pub light_count: u32,
    pub lights: [LightData; MAX_LIGHTS],
}

impl LightingState {
    pub fn to_uniform(&self) -> LightingUniform {
        let mut uniform = LightingUniform { ambient: self.ambient, ..Zeroable::zeroed() };
        let all = self.directional_lights.iter().map(LightData::from)
            .chain(self.lights.iter().map(LightData::from))
            .chain(self.spot_lights.iter().map(LightData::from));
        for (slot, light) in uniform.lights.iter_mut().zip(all) {
            *slot = light;
            uniform.light_count += 1;
        }
        uniform
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_lighting_is_white_ambient() {
        let state = LightingState::default();
        assert_eq!(state.ambient, [1.0, 1.0, 1.0]);
        assert!(state.lights.is_empty());
    }

    #[test]
    fn test_uniform_construction() {
        let state = LightingState {
            ambient: [0.2, 0.2, 0.3],
            lights: vec![PointLight {
                x: 100.0,
                y: 200.0,
                radius: 150.0,
                r: 1.0,
                g: 0.8,
                b: 0.5,
                intensity: 1.5,
            }],
            ..LightingState::default()
        };
        let uniform = state.to_uniform();
        assert_eq!(uniform.light_count, 1);
        assert_eq!(uniform.ambient, [0.2, 0.2, 0.3]);
        assert_eq!(uniform.lights[0].pos_radius, [100.0, 200.0, 150.0, 0.0]);
        assert_eq!(uniform.lights[0].color_intensity, [1.0, 0.8, 0.5, 1.5]);
    }

    #[test]
    fn test_max_lights_capped() {
        let state = LightingState {
            ambient: [1.0; 3],
            lights: (0..20)
                .map(|i| PointLight {
                    x: i as f32,
                    y: 0.0,
                    radius: 10.0,
                    r: 1.0,
                    g: 1.0,
                    b: 1.0,
                    intensity: 1.0,
                })
                .collect(),
            ..LightingState::default()
        };
        let uniform = state.to_uniform();
        assert_eq!(uniform.light_count, 16);
    }

    #[test]
    fn test_gpu_alignment() {
        // LightingUniform must be properly aligned for GPU upload
        assert_eq!(std::mem::size_of::<LightData>(), 48);
        assert_eq!(std::mem::size_of::<LightingUniform>(), 784);
        assert_eq!(std::mem::align_of::<LightingUniform>(), 4);
    }

    #[test]
    fn test_empty_lights_uniform() {
        let state = LightingState {
            ambient: [0.5, 0.5, 0.5],
            lights: vec![],
            ..LightingState::default()
        };
        let uniform = state.to_uniform();
        assert_eq!(uniform.light_count, 0);
        assert_eq!(uniform.ambient, [0.5, 0.5, 0.5]);
        // All light slots should be zeroed
        for light in &uniform.lights {
            assert_eq!(light.pos_radius, [0.0; 4]);
            assert_eq!(light.color_intensity, [0.0; 4]);
        }
    }

    #[test]
    fn a_frame_has_lights_of_every_kind() {
        let half_turn = std::f32::consts::PI;
        let spot = SpotLight { x: 1.0, y: 2.0, angle: 0.0, spread: 1.0, range: 3.0, r: 0.1, g: 0.2, b: 0.3, intensity: 4.0 };
        let uniform = LightingState {
            spot_lights: vec![spot.clone(), SpotLight { spread: half_turn, ..spot }],
            directional_lights: vec![DirectionalLight { angle: half_turn / 2.0, r: 0.5, g: 0.6, b: 0.7, intensity: 0.8 }],
            ..LightingState::default()
        }
        .to_uniform();
        assert_eq!(uniform.light_count, 3);
        let [sun, spot, wide, ..] = uniform.lights;
        assert_eq!((sun.pos_radius[3], sun.color_intensity), (1.0, [0.5, 0.6, 0.7, 0.8]));
        assert!(sun.cone[0].abs() < 1e-6 && sun.cone[1] == 1.0, "a quarter turn from right is down");
        assert_eq!((spot.pos_radius, spot.color_intensity), ([1.0, 2.0, 3.0, 0.0], [0.1, 0.2, 0.3, 4.0]));
        // Cosines of 1 and of 0.75
        for (got, want) in spot.cone.into_iter().zip([1.0, 0.0, 0.540302, 0.731689]) {
            assert!((got - want).abs() < 1e-5, "{:?}", spot.cone);
        }
        // Even straight behind it, where the cosine is -1, this one is bright
        assert!(wide.cone[3] <= -1.0);
    }

    #[test]
    fn the_shader_has_room_for_as_many_lights() {
        assert!(include_str!("shaders/sprite.wgsl").contains(&format!("array<LightData, {MAX_LIGHTS}>")));
    }
}
