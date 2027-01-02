import type { AudioBusName, AudioCommand, Draws, FrameOutput, Host, Mist, SdfShape, TextureState } from "./types.ts";

/** In the order of `ImageState` in Rust. */
const TEXTURE_STATES: TextureState[] = ["loading", "loaded", "failed"];

/** The operations of core/src/scripting/render_ops.rs, by name. */
type Ops = Record<string, (...args: any[]) => any>;

/** The host that `arcane dev` provides: a window, a GPU, sound and files, all behind Rust. */
export function createNativeHost(ops: Ops): Host {
  return {
    readFrame: () => ops.op_read_frame(),
    submitFrame: (frame) => submitFrame(ops, frame),
    load(asset) {
      switch (asset.type) {
        case "image": return ops.op_load_texture(asset.path, asset.filtering === "linear", !!asset.raw, !!asset.red, !!asset.background);
        case "color": return ops.op_create_solid_texture(asset.name, asset.r, asset.g, asset.b, asset.a);
        case "pixels":
          return ops.op_upload_rgba_texture(asset.name, asset.width, asset.height, asset.rgba, asset.filtering === "linear", !!asset.raw);
        case "material": return ops.op_create_material(asset.normal, asset.emissive, asset.emissiveIntensity);
        case "mesh": return ops.op_create_mesh(bytes(asset.positions), bytes(asset.uvs), bytes(asset.indices));
        case "bitmap-font": return ops.op_create_font_texture();
        case "msdf-atlas":
          return asset.path === undefined ? ops.op_create_msdf_builtin_atlas() : ops.op_load_msdf_atlas(asset.path);
        case "target": return ops.op_create_render_target(asset.width, asset.height, asset.filtering === "linear");
        case "shader": return ops.op_create_shader(asset.name, asset.source);
        case "msdf-shader": return ops.op_create_msdf_shader();
        case "effect": return ops.op_add_effect(asset.effect);
        case "sound": return ops.op_load_sound(asset.path);
        case "sound-bytes": return ops.op_upload_sound(asset.name, asset.bytes);
      }
    },
    textureState: (id) => TEXTURE_STATES[ops.op_texture_state(id)],
    release(kind, id) {
      if (kind === "texture") ops.op_unload_texture(id);
      else if (kind === "target") ops.op_destroy_render_target(id);
      else if (kind === "sound") ops.op_unload_sound(id);
      else ops.op_remove_effect(id);
    },
    readText: ops.op_read_text,
    storage: {
      write: (key, value) => { named(() => ops.op_save_file(key, value)); },
      read: (key) => named(() => ops.op_load_file(key)),
      remove: (key) => { named(() => ops.op_delete_file(key)); },
      list: () => ops.op_list_save_files(),
    },
  };
}

/** Rust rejects a key with a TypeError. Name it, so that a save store can tell it from a failed disk. */
function named<T>(call: () => T): T {
  try {
    return call();
  } catch (error) {
    if (error instanceof TypeError) error.name = "InvalidKeyError";
    throw error;
  }
}

function submitFrame(ops: Ops, frame: FrameOutput): void {
  const { camera, background, shaderUses, effectParams } = frame;
  ops.op_set_camera(camera.x, camera.y, camera.zoom);
  ops.op_set_background_color(background.r, background.g, background.b);

  if (frame.fullscreen !== undefined) ops.op_set_fullscreen(frame.fullscreen);

  const { ambient, gi, pointLights, directionalLights, spotLights, emissives, occluders, space } = frame.lighting;
  ops.op_set_ambient_light(ambient.r, ambient.g, ambient.b);
  ops.op_set_gi(gi.enabled, gi.intensity, gi.probeSpacing, gi.interval, gi.cascadeCount);
  for (const l of pointLights) ops.op_add_point_light(l.x, l.y, l.radius, l.r, l.g, l.b, l.intensity);
  for (const l of directionalLights) ops.op_add_directional_light(l.angle, l.r, l.g, l.b, l.intensity);
  for (const l of spotLights) ops.op_add_spot_light(l.x, l.y, l.angle, l.spread, l.range, l.r, l.g, l.b, l.intensity);
  for (const e of emissives) ops.op_add_emissive(e.x, e.y, e.width, e.height, e.r, e.g, e.b, e.intensity);
  for (const o of occluders) ops.op_add_occluder(o.x, o.y, o.width, o.height);
  if (space) {
    const { shadows, view, ambient: { r, g, b }, boxes } = space;
    ops.op_light_space(shadows === "rays", view.tileW, view.tileH, view.tileZ, r, g, b, bytes(boxes));
    for (const l of space.lights) ops.op_add_space_light(l.x, l.y, l.z, l.radius, l.r, l.g, l.b, l.intensity);
  }

  for (const { shader, values } of shaderUses) ops.op_use_shader(shader, bytes(values));
  for (let i = 0; i < effectParams.length; i += 6) {
    ops.op_set_effect_param(effectParams[i], effectParams[i + 1], effectParams[i + 2],
      effectParams[i + 3], effectParams[i + 4], effectParams[i + 5]);
  }

  for (const pass of frame.passes) {
    ops.op_begin_pass(pass.target ?? 0, pass.space === "screen"); // No target has ID 0
    submitDraws(ops, pass);
    for (const { within, inverted, area: { world, screen }, draws } of pass.masks) {
      // Rust counts masks from 1. What follows belongs to this one.
      ops.op_add_mask(within === null ? 0 : within + 1, inverted,
        bytes(world.sprites), bytes(world.vertices), bytes(world.shapes),
        bytes(screen.sprites), bytes(screen.vertices), bytes(screen.shapes));
      submitDraws(ops, draws);
    }
    if (pass.mist) submitMist(ops, pass.mist);
  }

  for (const command of frame.audio) submitAudio(ops, command);
}

function submitDraws(ops: Ops, { sprites, vertices, places, shapes, sdf }: Draws): void {
  if (sprites.length) ops.op_submit_sprite_batch(bytes(sprites), bytes(vertices), bytes(places));
  if (shapes.length) ops.op_submit_shapes(bytes(shapes));
  for (const shape of sdf) ops.op_submit_sdf(shape.expr, bytes(packSdf(shape)));
}

function submitMist(ops: Ops, { layer, fresh, cells, walls, steps, dots, look, view, ambient }: Mist): void {
  const numbers = new Float32Array(steps.reduce((sum, step) => sum + step.length, 0));
  steps.forEach((step, i) => numbers.set(step, i * step.length));
  ops.op_draw_mist(bytes(new Int32Array([layer, fresh ? 1 : 0, ...cells, ...dots])), bytes(walls), bytes(numbers), bytes(look),
    bytes(new Float32Array([view.tileW, view.tileH, view.tileZ, ambient.r, ambient.g, ambient.b])));
}

function bytes({ buffer, byteOffset, byteLength }: ArrayBufferView): Uint8Array {
  return new Uint8Array(buffer, byteOffset, byteLength);
}

// The numbers that Rust knows these by
const FILLS: Record<SdfShape["fill"], number> = {
  solid: 0, outline: 1, solid_outline: 2, gradient: 3, glow: 4, cosine_palette: 5,
};
const BUSES: Record<AudioBusName, number> = { sfx: 0, music: 1, ambient: 2, voice: 3 };

/** The layout that op_submit_sdf reads. */
function packSdf(s: SdfShape): Float32Array {
  return new Float32Array([
    FILLS[s.fill], ...s.color, ...s.color2, s.fillParam, s.gradientScale,
    s.x, s.y, s.bounds, s.layer, s.rotation, s.scale, s.opacity, ...s.palette,
  ]);
}

function submitAudio(ops: Ops, c: AudioCommand): void {
  switch (c.type) {
    case "play":
      return ops.op_play_sound(c.sound, c.instance, c.volume, c.loop, BUSES[c.bus], c.pan, c.pitch,
        c.lowPassFreq, c.echo, c.echoDelay, c.delay);
    case "place":
      return ops.op_place_sounds(c.sounds.flatMap(({ instance, volume, pan }) => [instance, volume, pan]));
    case "stop": return ops.op_stop_instance(c.instance);
    case "stopAll": return ops.op_stop_all_sounds();
    case "instanceVolume": return ops.op_set_instance_volume(c.instance, c.volume);
    case "busVolume": return ops.op_set_bus_volume(BUSES[c.bus], c.volume);
    case "masterVolume": return ops.op_set_master_volume(c.volume);
  }
}
