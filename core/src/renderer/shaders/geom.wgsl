// Geometry pipeline shader: triangles, lines and ellipses in one color, without textures.
//
// Where no two shapes touch, vs_cover and fs_cover draw each line and ellipse as one rectangle, and work out how much of a
// pixel it covers. All others come as triangles and go into a layer with four samples per pixel, so that no seam is open
// between them: vs_part and fs_main draw them there, and vs_layer and fs_layer put it over the surface. The layer is only as
// large as the shapes, so it is a part of the surface. The area of a mask is drawn with vs_main and fs_area.
//
// Bind groups:
// @group(0) — Camera uniform (vertex), as in sprite.wgsl group 0. For vs_layer and fs_layer, the layer

struct CameraUniform {
    view_proj: mat4x4<f32>,
    /// Size of the surface in pixels.
    surface: vec2<f32>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

struct VertexInput {
    /// A corner of a triangle, or the middle of an ellipse.
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
    /// From the middle of an ellipse to this corner of its rectangle, in a mask. 0 for a triangle, also for those of an ellipse.
    @location(2) reach: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) color: vec4<f32>,
    /// Where it is in an ellipse, whose edge is 1 from the middle. 0 everywhere in a triangle.
    @location(1) at: vec2<f32>,
};

@vertex
fn vs_main(vertex: VertexInput) -> VertexOutput {
    return on_surface(vertex);
}

fn on_surface(vertex: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.clip_position = camera.view_proj * vec4<f32>(vertex.position + vertex.reach, 0.0, 1.0);
    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a);
    out.at = sign(vertex.reach);
    return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return in.color;
}

// The area of a mask. Nothing is shown, so only whether the pixel counts matters.
@fragment
fn fs_area(in: VertexOutput) -> @location(0) vec4<f32> {
    if in.color.a < 0.5 || dot(in.at, in.at) > 1.0 {
        discard;
    }
    return in.color;
}

/// A part of a surface, in pixels.
struct Part {
    /// Its corner and its size.
    @location(3) place: vec4<f32>,
    /// The size of the whole surface.
    @location(4) surface: vec2<f32>,
};

@vertex
fn vs_part(vertex: VertexInput, part: Part) -> VertexOutput {
    var out = on_surface(vertex);
    let scale = part.surface / part.place.zw;
    let corner = part.place.xy / part.place.zw;
    let at = out.clip_position.xy;
    out.clip_position.x = (at.x + 1.0) * scale.x - 2.0 * corner.x - 1.0;
    out.clip_position.y = (at.y - 1.0) * scale.y + 2.0 * corner.y + 1.0;
    return out;
}

/// As the game packs it: its kind, its layer, its color, and then the numbers of its kind. See runtime/host/layout.ts.
struct Shape {
    @location(0) kind_layer_red_green: vec4<f32>,
    @location(1) blue_alpha_from: vec4<f32>,
    @location(2) to_thickness: vec4<f32>,
};

struct CoverVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    /// Half of its length and thickness in pixels, or its radii. Then 1 for a line.
    @location(1) @interpolate(flat) size: vec3<f32>,
    /// Pixels from its middle, along it and across it.
    @location(2) at: vec2<f32>,
};

@vertex
fn vs_cover(@builtin(vertex_index) corner: u32, shape: Shape) -> CoverVertex {
    let is_line = shape.kind_layer_red_green.x < 1.5;
    let color = vec3<f32>(shape.kind_layer_red_green.zw, shape.blue_alpha_from.x);
    // The ends of a line, or the middle of an ellipse and its radii
    let first = shape.blue_alpha_from.zw;
    let second = shape.to_thickness.xy;
    let scale = vec2<f32>(camera.view_proj[0][0], -camera.view_proj[1][1]) * camera.surface * 0.5;
    let way = (second - first) * scale;
    let long = length(way);
    let along = select(vec2<f32>(1.0, 0.0), way / max(long, 1e-6), is_line && long > 1e-6);
    let size = select(abs(second) * scale, vec2<f32>(long, abs(shape.to_thickness.z) * scale.y) * 0.5, is_line);
    // What is thinner than a pixel is a pixel wide and lighter, so that it does not flicker
    let shown = max(size, vec2<f32>(0.5));
    let side = vec2<f32>(select(-1.0, 1.0, corner == 1u || corner == 2u || corner == 4u), select(-1.0, 1.0, corner == 2u || corner > 3u));
    let at = side * (shown + 1.0);
    let middle = camera.view_proj * vec4<f32>(select(first, (first + second) * 0.5, is_line), 0.0, 1.0);
    let moved = along * at.x + vec2<f32>(-along.y, along.x) * at.y;
    var out: CoverVertex;
    out.clip_position = vec4<f32>(middle.xy + moved * vec2<f32>(2.0, -2.0) / camera.surface, middle.zw);
    out.color = vec4<f32>(to_linear(color), shape.blue_alpha_from.y * (size.x / shown.x) * (size.y / shown.y));
    out.size = vec3<f32>(shown, select(0.0, 1.0, is_line));
    out.at = at;
    return out;
}

@fragment
fn fs_cover(in: CoverVertex) -> @location(0) vec4<f32> {
    // A line covers what lies between its sides and between its ends, as if the pixel were turned like the line
    let between = max(min(in.size.xy, in.at + 0.5) - max(-in.size.xy, in.at - 0.5), vec2<f32>(0.0));
    return vec4<f32>(in.color.rgb, in.color.a * select(ellipse(in.at, in.size.xy), between.x * between.y, in.size.z > 0.5));
}

/// How much of a pixel an ellipse covers: in four slices, across the way that the edge goes. In each, the ellipse covers
/// what lies between two heights.
fn ellipse(place: vec2<f32>, size: vec2<f32>) -> f32 {
    var at = abs(place);
    var radii = size;
    let slope = at / (radii * radii);
    if slope.x > slope.y {
        at = at.yx;
        radii = radii.yx;
    }
    let x = at.x + vec4<f32>(-0.375, -0.125, 0.125, 0.375);
    let height = radii.y / radii.x * sqrt(max((radii.x - x) * (radii.x + x), vec4<f32>(0.0)));
    let covered = min(height, vec4<f32>(at.y + 0.5)) - max(-height, vec4<f32>(at.y - 0.5));
    return dot(max(covered, vec4<f32>(0.0)), vec4<f32>(0.25));
}

// Shapes that were drawn with four samples per pixel, as their mean. Colors are multiplied by their alpha.
@group(0) @binding(0)
var layer: texture_2d<f32>;

struct LayerVertex {
    @builtin(position) at: vec4<f32>,
    /// Where the layer begins on the surface.
    @location(0) @interpolate(flat) corner: vec2<f32>,
};

@vertex
fn vs_layer(@builtin(vertex_index) corner: u32, part: Part) -> LayerVertex {
    let side = vec2<f32>(select(0.0, 1.0, corner == 1u || corner == 2u || corner == 4u), select(0.0, 1.0, corner == 2u || corner > 3u));
    let at = (part.place.xy + part.place.zw * side) / part.surface;
    return LayerVertex(vec4<f32>(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0), part.place.xy);
}

@fragment
fn fs_layer(in: LayerVertex) -> @location(0) vec4<f32> {
    return textureLoad(layer, vec2<i32>(in.at.xy - in.corner), 0);
}
