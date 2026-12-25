/**
 * Lamps that light the room, instead of laying a color over it: where a lamp shines, the painted room is drawn once more, as
 * bright as it is there. So the stone gets bright, and what is between the stones stays dark.
 *
 * A shader does that. It works out from each pixel which point of the floor or of a wall it shows, how far that is from the
 * lamp, and how the lamp falls on it. What things and walls keep dark is not its business: for that it draws inside of a mask.
 */
import { createShaderFromSource, setShaderParam, withMask } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { VIEW, T } from "./config.ts";
import type { Area, Direction } from "./level.ts";
import { drawFrame } from "./pictures.ts";

export type Lamp = Readonly<{
  x: number;
  y: number;
  z: number;
  /** How far it shines. Beyond that is nothing. */
  reach: number;
  /** For the lamp of a guard: where it looks, and the cosine and the sine of its angle to each side. On a wall its edge is soft. */
  cone?: Direction & Readonly<{ cos: number; sin: number }>;
  /** How many times brighter than at night the stone gets, for red, green and blue. */
  gain: readonly [number, number, number];
  /** What a wall gets at least, from 0 to 1: the light that comes back from everything else in a bright room. */
  fill?: number;
  /** From 0 to 1, near the lamp and where it ends. */
  near: number;
  far: number;
  /** A line of light where it ends, because that matters to the player. */
  edge?: number;
  /** It ends softly at these sides, where no wall is. */
  within?: Area;
}>;

const SOURCE = `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let tex = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    let what = shader_params.values[0];
    let lamp = shader_params.values[1];
    let cone = shader_params.values[2];
    let gain = shader_params.values[3];
    let light = shader_params.values[4];
    let area = shader_params.values[5];
    // Back from the picture to space. VIEW in config.ts is the way there.
    let across = (in.world_position.x - what.z) / ${VIEW.tileW / 2}.0;
    let down = (in.world_position.y - what.w) / ${VIEW.tileH / 2}.0;
    var at = vec3<f32>((down + across) * ${T / 2}.0, (down - across) * ${T / 2}.0, 0.0);
    var normal = vec3<f32>(0.0, 0.0, 1.0);
    // What would be behind the edge of the floor is on one of the two walls: on the right of their corner on the north one.
    let wall = min(at.x, at.y) < what.x;
    if (wall) {
        if (across > 0.0) {
            at = vec3<f32>(across * ${T}.0 + what.x, what.x, 0.0);
            normal = vec3<f32>(0.0, 1.0, 0.0);
        } else {
            at = vec3<f32>(what.x, what.x - across * ${T}.0, 0.0);
            normal = vec3<f32>(1.0, 0.0, 0.0);
        }
        at.z = ((at.x + at.y) / ${T}.0 - down) * ${VIEW.tileH / 2}.0 * ${(T / VIEW.tileZ).toFixed(3)};
    }
    let way = lamp.xyz - at;
    let flat_way = at.xy - lamp.xy;
    let far = length(flat_way) / lamp.w;
    var strength = mix(light.x, light.y, sqrt(clamp(far, 0.0, 1.0)));
    var ring = 0.0;
    if (wall) {
        // A wall gets less of it, the more it stands along the light and the further away it is.
        strength = strength * clamp(dot(normalize(way), normal) * 1.5, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, length(way) / lamp.w));
        strength = max(strength, gain.w);
    } else {
        ring = light.z * smoothstep(0.95, 0.985, far);
        strength = strength * (1.0 - smoothstep(0.988, 1.0, far));
    }
    if (cone.z > -1.5) {
        // On the floor only so soft that the edge has no steps.
        let aside = abs(flat_way.x * cone.y - flat_way.y * cone.x) * cone.z - (flat_way.x * cone.x + flat_way.y * cone.y) * cone.w;
        strength = strength * (1.0 - smoothstep(select(-3.0, -16.0, wall), 0.5, aside));
        // A line along both sides too, or nobody sees where the light ends in a room that is bright already.
        if (!wall) { ring = max(ring, light.z * smoothstep(-8.0, -4.5, aside) * smoothstep(0.1, 0.3, far)); }
    }
    if (area.z > area.x) {
        let inside = min(min(at.x - area.x, area.z - at.x), min(at.y - area.y, area.w - at.y));
        strength = strength * smoothstep(0.0, select(6.0, 40.0, wall), inside);
    }
    // Stone that is bright already, under the lamp of a vase, does not get much brighter.
    let before = dot(tex.rgb, vec3<f32>(0.3, 0.5, 0.2));
    let shown = tex.rgb * mix(gain.rgb, vec3<f32>(1.9, 1.7, 1.4), smoothstep(0.05, 0.3, before)) * (1.0 + ring);
    return vec4<f32>(shown, tex.a * min(1.0, strength * (1.0 + ring)) * light.w * in.tint.a);
}
`;

let shader: number | null = null;
/** Makes the shader before the first frame that needs it, so that it does not wait. */
export const loadLights = (): number => (shader ??= createShaderFromSource("light", SOURCE));

const ORIGIN = spaceToPixels(0, 0, 0, VIEW);

/** Lights a painted room, all of it or inside of a mask. */
export function relight(room: string, lamp: Lamp, strength: number, layer: number, mask?: () => void): void {
  const shaderId = loadLights();
  const { cone, within, gain } = lamp;
  setShaderParam(shaderId, 0, T, 0, ORIGIN.x, ORIGIN.y);
  setShaderParam(shaderId, 1, lamp.x, lamp.y, lamp.z, lamp.reach);
  setShaderParam(shaderId, 2, cone?.dx ?? 0, cone?.dy ?? 0, cone?.cos ?? -2, cone?.sin ?? 0);
  setShaderParam(shaderId, 3, ...gain, lamp.fill ?? 0);
  setShaderParam(shaderId, 4, lamp.near, lamp.far, lamp.edge ?? 0, strength);
  setShaderParam(shaderId, 5, within?.x0 ?? 0, within?.y0 ?? 0, within?.x1 ?? 0, within?.y1 ?? 0);
  const draw = (): void => drawFrame(`room.${room}`, ORIGIN.x, ORIGIN.y, { layer, shaderId });
  if (mask) withMask(mask, draw);
  else draw();
}
