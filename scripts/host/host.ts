// Prototype for docs/audits/host-boundaries.md. Not used by the engine.
//
// A host is two calls per frame plus a few rare ones. `installHost` puts today's op names on top of
// it, so unmodified games and engine modules run on any host that implements this interface.

/** Everything a frame may read, fixed for the length of the frame. */
export type FrameInput = {
  dt: number;
  viewport: { width: number; height: number; scale: number };
  /** As the renderer last used it, after clamping to the camera bounds. */
  camera: { x: number; y: number; zoom: number };
  mouse: { x: number; y: number; down: number; pressed: number };
  keysDown: ReadonlySet<string>;
  keysPressed: ReadonlySet<string>;
};

export type PointLight = {
  x: number; y: number; radius: number; r: number; g: number; b: number; intensity: number;
};

/** Everything a frame draws. The buffers are valid only during `submitFrame`. */
export type FrameOutput = {
  camera?: { x: number; y: number; zoom: number };
  ambient?: { r: number; g: number; b: number };
  background?: { r: number; g: number; b: number };
  lights: PointLight[];
  /** 21 four-byte values per sprite, as `runtime/rendering/sprites.ts` packs them. */
  sprites: Uint8Array;
  /** 12 floats per shape, in draw order. See `op_geo_triangle` and `op_geo_line` below. */
  geometry: Uint8Array;
  /** Last value written to each shader parameter, by `shader:slot`. */
  shaderParams: Map<string, readonly number[]>;
};

export type FontGlyph = {
  char: number; uv: number[]; advance: number;
  width: number; height: number; offsetX: number; offsetY: number;
};
export type Font = {
  fontId: number; textureId: number; shaderId: number; shaderPool: number[];
  fontSize: number; lineHeight: number; distanceRange: number;
  glyphs(text: string): FontGlyph[];
};

export interface Host {
  readFrame(): FrameInput;
  submitFrame(output: FrameOutput): void;
  /** Returns an ID at once. The pixels may arrive later. */
  loadTexture(path: string, filtering: "nearest" | "linear"): number;
  solidTexture(name: string, r: number, g: number, b: number, a: number): number;
  builtinFont(): Font;
}

export const SHAPE_FLOATS = 12;
const MAX_SHAPES = 16384;

/** Route the ops that games call every frame through `host`. Ops not listed here stay as they are. */
export function installHost(host: Host): void {
  const deno = ((globalThis as any).Deno ??= {});
  const ops = ((deno.core ??= {}).ops ??= {});

  let input: FrameInput = host.readFrame();
  let camera = { ...input.camera };
  let sprites: Uint8Array[] = [];
  const shapes = new Float32Array(MAX_SHAPES * SHAPE_FLOATS);
  let shapeCount = 0;
  const reserveShape = () => {
    if (shapeCount === MAX_SHAPES) throw new Error(`More than ${MAX_SHAPES} shapes in a frame`);
    return shapeCount++ * SHAPE_FLOATS;
  };
  let output: Omit<FrameOutput, "sprites" | "geometry"> = { lights: [], shaderParams: new Map() };
  let font: Font | undefined;

  const begin = () => {
    input = host.readFrame();
    // A camera set while the game loaded has not been submitted yet, and must win over the host's.
    camera = output.camera ?? { ...input.camera };
  };
  const end = () => {
    host.submitFrame({
      ...output,
      sprites: sprites.length === 1 ? sprites[0] : join(sprites),
      geometry: new Uint8Array(shapes.buffer, 0, shapeCount * SHAPE_FLOATS * 4),
    });
    sprites = [];
    shapeCount = 0;
    output = { lights: [], shaderParams: new Map() };
  };

  Object.assign(ops, {
    // Reads
    op_get_delta_time: () => input.dt,
    op_get_viewport_size: () => [input.viewport.width, input.viewport.height],
    op_get_scale_factor: () => input.viewport.scale,
    op_get_camera: () => [camera.x, camera.y, camera.zoom],
    op_get_mouse_position: () => [input.mouse.x, input.mouse.y],
    op_is_mouse_button_down: (button: number) => (input.mouse.down >> button & 1) === 1,
    op_is_mouse_button_pressed: (button: number) => (input.mouse.pressed >> button & 1) === 1,
    op_is_key_down: (key: string) => input.keysDown.has(key),
    op_is_key_pressed: (key: string) => input.keysPressed.has(key),

    // Writes
    op_set_camera: (x: number, y: number, zoom: number) => {
      // The native host stores f32, and games read the camera back within the frame.
      camera = { x: Math.fround(x), y: Math.fround(y), zoom: Math.fround(zoom) };
      output.camera = camera;
    },
    op_set_background_color: (r: number, g: number, b: number) => { output.background = { r, g, b }; },
    op_set_ambient_light: (r: number, g: number, b: number) => { output.ambient = { r, g, b }; },
    op_clear_lights: () => { output.lights = []; },
    op_add_point_light: (x: number, y: number, radius: number, r: number, g: number, b: number, intensity: number) => {
      output.lights.push({ x, y, radius, r, g, b, intensity });
    },
    op_set_shader_param: (shader: number, slot: number, ...values: number[]) => {
      output.shaderParams.set(`${shader}:${slot}`, values);
    },
    op_clear_sprites: () => { sprites = []; },
    op_submit_sprite_batch: (batch: Uint8Array) => { sprites.push(batch.slice()); },
    // Written one by one, because collecting eleven arguments into an array costs more than the op.
    op_geo_triangle: (
      x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
      r: number, g: number, b: number, a: number, layer: number, screen: boolean,
    ) => {
      const i = reserveShape();
      shapes[i] = screen ? 2 : 0; shapes[i + 1] = layer;
      shapes[i + 2] = r; shapes[i + 3] = g; shapes[i + 4] = b; shapes[i + 5] = a;
      shapes[i + 6] = x1; shapes[i + 7] = y1; shapes[i + 8] = x2; shapes[i + 9] = y2;
      shapes[i + 10] = x3; shapes[i + 11] = y3;
    },
    op_geo_line: (
      x1: number, y1: number, x2: number, y2: number, thickness: number,
      r: number, g: number, b: number, a: number, layer: number, screen: boolean,
    ) => {
      const i = reserveShape();
      shapes[i] = screen ? 3 : 1; shapes[i + 1] = layer;
      shapes[i + 2] = r; shapes[i + 3] = g; shapes[i + 4] = b; shapes[i + 5] = a;
      shapes[i + 6] = x1; shapes[i + 7] = y1; shapes[i + 8] = x2; shapes[i + 9] = y2;
      shapes[i + 10] = thickness; shapes[i + 11] = 0;
    },

    // Resources
    op_load_texture: (path: string) => host.loadTexture(path, "nearest"),
    op_load_texture_linear: (path: string) => host.loadTexture(path, "linear"),
    op_create_solid_texture: (name: string, r: number, g: number, b: number, a: number) =>
      host.solidTexture(name, r, g, b, a),
    op_create_msdf_builtin_font: () => JSON.stringify(font ??= host.builtinFont()),
    op_get_msdf_font_info: () => JSON.stringify(font),
    op_get_msdf_glyphs: (_: number, text: string) => JSON.stringify(font!.glyphs(text)),
  });

  // The engine keeps its callback in a global. Wrap it so that each frame reads once and writes once.
  const outer = Object.getOwnPropertyDescriptor(globalThis, "__frameCallback");
  let frame: (() => void) | undefined;
  Object.defineProperty(globalThis, "__frameCallback", {
    configurable: true,
    get: () => outer?.get ? outer.get.call(globalThis) : frame,
    set: (callback: () => void) => {
      frame = () => { begin(); callback(); end(); };
      outer?.set?.call(globalThis, frame);
    },
  });
}

function join(chunks: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}
