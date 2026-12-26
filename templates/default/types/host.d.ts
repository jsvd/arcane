// Arcane Engine — Host Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/host

declare module "@arcane/runtime/host" {
  import type { BodyId } from "@arcane/runtime/physics";
  import type { BodyState } from "@arcane/runtime/physics";
  import type { BodyType } from "@arcane/runtime/physics";
  import type { ConstraintId } from "@arcane/runtime/physics";
  import type { Contact } from "@arcane/runtime/physics";
  import type { ContactManifold } from "@arcane/runtime/physics";
  import type { RayHit } from "@arcane/runtime/physics";
  import type { ShapeDef } from "@arcane/runtime/physics";
  import type { StorageBackend } from "@arcane/runtime/persistence";
  /**
   * A host is whatever runs a game's TypeScript and carries out what it asks for. The engine sees only
   * this interface. {@link FrameInput} goes in, {@link FrameOutput} comes out, and both are plain data.
   */
  export interface Host {
      /** What the next frame reads. Called once before each frame, and once when the engine loads. */
      readFrame(): FrameInput;
      /** Show a frame. The buffers in its passes are used again for the next one. Copy them to keep them. */
      submitFrame(frame: FrameOutput): void;
      /**
       * Get the ID of an asset at once. Its data may arrive later. IDs start at 1. Textures and render
       * targets share one range of IDs, because both can be drawn. The same image or color keeps its ID.
       */
      load(asset: Asset): number;
      /** Free a render target or stop an effect. */
      release(kind: "target" | "effect", id: number): void;
      /** Read a text file of the game. */
      readText(path: string): string;
      readonly storage: StorageBackend;
      /** Absent where nothing can simulate. Use {@link requirePhysics}, which says so. */
      readonly physics?: Physics;
  }
  /** Everything a frame may read, fixed for the length of the frame. It can be saved as JSON. */
  export type FrameInput = {
      /** Seconds since the previous frame. */
      dt: number;
      /** Logical pixels, and how many device pixels one of them covers. */
      viewport: {
          width: number;
          height: number;
          scale: number;
      };
      /** Keys held, by the names in `KeyName`. */
      keysDown: readonly string[];
      /** Keys that went down since the previous frame. */
      keysPressed: readonly string[];
      /** What was typed since the previous frame. */
      typedText: string;
      /** Position in viewport pixels. Buttons: 0 left, 1 right, 2 middle. */
      mouse: {
          x: number;
          y: number;
          down: readonly number[];
          pressed: readonly number[];
      };
      /** The first gamepad. `count` covers all of them. Axes at rest are left out. */
      gamepad: {
          count: number;
          name: string;
          down: readonly string[];
          pressed: readonly string[];
          axes: Readonly<Record<string, number>>;
      };
      /**
       * Fingers on the screen in viewport pixels, oldest first. The host counts them, so that no two ever have the same
       * `id`. One that came and went between two frames is in the later one.
       */
      touches: readonly {
          id: number;
          x: number;
          y: number;
      }[];
      /** The player uses fingers: on a phone from the start, elsewhere from the first touch on. */
      touchDevice?: boolean;
      /** The player asked the system for less motion. Hosts that cannot tell leave it out. */
      reducedMotion?: boolean;
      /** The player goes away now: the page is hidden or closed, or the window closes. It may be the last frame, and takes no time. */
      leaving?: boolean;
      /** Instances of sounds that ended on their own since the previous frame. Hosts that cannot tell leave it out. */
      soundsEnded?: readonly number[];
  };
  /** Everything a frame shows and plays. */
  export type FrameOutput = {
      /** Already rounded and held within the camera bounds. */
      camera: {
          x: number;
          y: number;
          zoom: number;
      };
      background: Rgb;
      lighting: Lighting;
      /** Drawn in this order. */
      passes: readonly Pass[];
      /** Custom shaders with what they read. A sprite says which of these it is drawn with, counted from 1. */
      shaderUses: readonly ShaderUse[];
      /** Effect parameters written since the previous frame: effect, slot, x, y, z, w for each. */
      effectParams: readonly number[];
      audio: readonly AudioCommand[];
      /** For a page on a touch screen. Other hosts have no use for it. */
      touchControls: TouchControls;
      /** The least of its world that the game wants to show, in logical pixels. A page with less room shows it smaller. */
      minViewport: {
          width: number;
          height: number;
      };
      /** Device pixels of a page for each logical pixel along a side, at most. Null for as many as the screen has. */
      maxPixelRatio: number | null;
  };
  /** `values` has four numbers for each of the 14 slots of a shader. */
  export type ShaderUse = {
      shader: number;
      values: Float32Array;
  };
  /** Buttons that press keys, by the names in `KeyName`, and a stick that pushes that of a gamepad. */
  export type TouchControls = {
      buttons: readonly {
          label: string;
          key: string;
          lit: boolean;
      }[];
      /** A cross with these keys. */
      directions: {
          readonly left?: string;
          readonly right?: string;
          readonly up?: string;
          readonly down?: string;
      };
      /** Whether the cross holds two keys between two directions. */
      diagonals: boolean;
      /** The gamepad axes of a stick for the thumb. Null for an axis that the game does not read. */
      stick: {
          readonly x: string | null;
          readonly y: string | null;
      } | null;
  };
  /** As the game gave it. A color is sRGB, and the host converts it to light. The channels of a light are light already. */
  export type Rgb = {
      r: number;
      g: number;
      b: number;
  };
  /**
   * Things drawn together. Within a pass the layer decides the order, then the depth of sprites that have
   * one, then the mask, and then the order of the calls. A later pass covers an earlier one.
   */
  export type Pass = Draws & {
      /** The render target to draw into, or null for the window. */
      target: number | null;
      /** `world` is seen through the camera and lit. `screen` is in viewport pixels and unlit. */
      space: "world" | "screen";
      /** Draws that are limited to an area. Layers order them together with the draws of the pass itself. */
      masks: readonly Mask[];
      /** Over what is on its layer and those below. Only the world of the window has one. */
      mist?: Mist;
  };
  /**
   * Mist on a floor. The host keeps the air between frames, and draws with shaders/mist_air.wgsl and shaders/mist.wgsl.
   * Their numbers come packed, because they are the same for every host.
   */
  export type Mist = {
      layer: number;
      /** The air starts again: still, and full of mist. Also where the host has none yet. */
      fresh: boolean;
      /** Cells of the air along x and y, and 255 for each one in a wall, row by row. The same array while no wall changes. */
      cells: readonly [number, number];
      walls: Uint8Array;
      /** `AirStep` for each sixtieth of a second that passed since the last frame. */
      steps: readonly Float32Array[];
      /** Size of the picture, or 0 where the camera does not see it. */
      dots: readonly [number, number];
      /** `MistLook`. */
      look: Float32Array;
      /** How space is drawn, as in `IsoView`. */
      view: {
          tileW: number;
          tileH: number;
          tileZ: number;
      };
      /** Its light in a frame without `Lighting.space`. */
      ambient: Rgb;
  };
  export type Mask = {
      /** The mask that this one lies in: its position in `Pass.masks`, or null. It comes before this one. */
      within: number | null;
      /** Show the draws outside of the area. */
      inverted: boolean;
      /** Pixels that these cover with an alpha of at least 0.5. They are not shown. No SDF and no custom shaders. */
      area: {
          world: Draws;
          screen: Draws;
      };
      /** What is limited, in the space of the pass. */
      draws: Draws;
  };
  export type Draws = {
      /** `SPRITE_STRIDE` four-byte values per sprite or mesh, in the order that `drawSprite` and `drawMesh` pack them. */
      sprites: Float32Array;
      /** x and y of each vertex of the deformed meshes, and four numbers for each color of a vertex. Their sprites say where they begin. */
      vertices: Float32Array;
      /**
       * Where sprites are in space, `PLACE_STRIDE` four-byte values for each one that says so. Only `Lighting.space`
       * reads them. They are apart from the sprites, so that the others do not get larger.
       */
      places: Float32Array;
      /** `SHAPE_STRIDE` floats per triangle or line, in the order that `ui/shapes.ts` packs them. */
      shapes: Float32Array;
      sdf: readonly SdfShape[];
      /** What the glyph sprites say. For tests and tools: a host does not need it to draw. */
      texts: readonly TextRun[];
  };
  export type TextRun = {
      content: string;
      x: number;
      y: number;
      scale: number;
      layer: number;
  };
  /** A shape given as a distance function. */
  export type SdfShape = {
      /** WGSL that turns a point `p` into a distance. */
      expr: string;
      fill: "solid" | "outline" | "solid_outline" | "gradient" | "glow" | "cosine_palette";
      color: readonly number[];
      color2: readonly number[];
      /** Outline thickness, gradient angle or glow intensity. */
      fillParam: number;
      gradientScale: number;
      /** a, b, c and d of the cosine palette, three numbers each. */
      palette: readonly number[];
      x: number;
      y: number;
      /** Half the size of the square that is drawn. */
      bounds: number;
      layer: number;
      rotation: number;
      scale: number;
      opacity: number;
  };
  /** Everything that lights a frame. Point lights reach sprites directly. The rest needs `gi`. */
  export type Lighting = {
      ambient: Rgb;
      pointLights: readonly (Rgb & {
          x: number;
          y: number;
          radius: number;
          intensity: number;
      })[];
      directionalLights: readonly (Rgb & {
          angle: number;
          intensity: number;
      })[];
      spotLights: readonly (Rgb & {
          x: number;
          y: number;
          angle: number;
          spread: number;
          range: number;
          intensity: number;
      })[];
      emissives: readonly (Rgb & Rect & {
          intensity: number;
      })[];
      occluders: readonly Rect[];
      gi: {
          enabled: boolean;
          intensity: number;
          probeSpacing: number;
          interval: number;
          cascadeCount: number;
      };
      /** Lights with a height, for sprites that have a place. They replace ambient and point lights there. */
      space?: SpaceLighting;
  };
  /** Everything here is in units of space, 64 to a tile. */
  export type SpaceLighting = {
      /** `rays`: every box stops light. `floors`: a box stops light where a line crosses the plane halfway up. */
      shadows: "rays" | "floors";
      /** How space is drawn, as in `IsoView`. */
      view: {
          tileW: number;
          tileH: number;
          tileZ: number;
      };
      ambient: Rgb;
      lights: readonly (Rgb & {
          x: number;
          y: number;
          z: number;
          radius: number;
          intensity: number;
      })[];
      /** x0, y0, bottom, x1, y1 and top of each box. */
      boxes: Float32Array;
  };
  type Rect = {
      x: number;
      y: number;
      width: number;
      height: number;
  };
  /** What {@link Host.load} can load. Paths are relative to the game's entry file. */
  export type Asset = 
  /** `raw` values are data, such as normals. Without it they are sRGB colors. */
  {
      type: "image";
      path: string;
      filtering: "nearest" | "linear";
      raw?: boolean;
  }
  /** Channels from 0 to 255. */
   | {
      type: "color";
      name: string;
      r: number;
      g: number;
      b: number;
      a: number;
  } | {
      type: "pixels";
      name: string;
      width: number;
      height: number;
      rgba: Uint8Array;
      filtering: "nearest" | "linear";
      raw?: boolean;
  } | MaterialAsset | MeshAsset
  /** The built-in 8x8 bitmap font. */
   | {
      type: "bitmap-font";
  }
  /** A distance field atlas. Without a path, that of the built-in font. */
   | {
      type: "msdf-atlas";
      path?: string;
  } | {
      type: "target";
      width: number;
      height: number;
      filtering: "nearest" | "linear";
  } | {
      type: "shader";
      name: string;
      source: string;
  }
  /** One more copy of the text shader, with parameters of its own. */
   | {
      type: "msdf-shader";
  } | {
      type: "effect";
      effect: string;
  } | {
      type: "sound";
      path: string;
  }
  /** The bytes of a WAV file that the game made itself. */
   | {
      type: "sound-bytes";
      name: string;
      bytes: Uint8Array;
  };
  /** Channels are texture IDs, or 0 for none. The same material keeps its ID. */
  export type MaterialAsset = {
      type: "material";
      normal: number;
      emissive: number;
      emissiveIntensity: number;
  };
  /** Textured triangles. Two numbers for each position and each UV, three for each triangle. Every one gets a new ID. */
  export type MeshAsset = {
      type: "mesh";
      positions: Float32Array;
      uvs: Float32Array;
      indices: Uint16Array;
  };
  export type AudioBusName = "sfx" | "music" | "ambient" | "voice";
  export type AudioCommand = 
  /** Times are in milliseconds, and the pan is from -1 for left to 1 for right. */
  {
      type: "play";
      sound: number;
      instance: number;
      volume: number;
      loop: boolean;
      bus: AudioBusName;
      pan: number;
      pitch: number;
      lowPassFreq: number;
      echo: number;
      echoDelay: number;
      delay: number;
  }
  /** How sounds that have a place in the world are heard from now on. */
   | {
      type: "place";
      sounds: readonly {
          instance: number;
          volume: number;
          pan: number;
      }[];
  } | {
      type: "stop";
      instance: number;
  } | {
      type: "stopAll";
  } | {
      type: "instanceVolume";
      instance: number;
      volume: number;
  } | {
      type: "busVolume";
      bus: AudioBusName;
      volume: number;
  } | {
      type: "masterVolume";
      volume: number;
  };
  export {};

  /** A rigid body simulation. A host has at most one, with one world at a time. */
  export interface Physics {
      createWorld(gravityX: number, gravityY: number): void;
      destroyWorld(): void;
      step(dt: number): void;
      createBody(body: Body): BodyId;
      removeBody(id: BodyId): void;
      /** Undefined if there is no such body. */
      bodyState(id: BodyId): BodyState | undefined;
      allBodyStates(): (BodyState & {
          id: BodyId;
      })[];
      setPosition(id: BodyId, x: number, y: number): void;
      setVelocity(id: BodyId, vx: number, vy: number): void;
      setAngularVelocity(id: BodyId, velocity: number): void;
      setCollisionLayers(id: BodyId, layer: number, mask: number): void;
      applyForce(id: BodyId, fx: number, fy: number): void;
      applyImpulse(id: BodyId, ix: number, iy: number): void;
      /** A joint without `soft` is rigid. */
      createDistanceJoint(a: BodyId, b: BodyId, distance: number, soft?: Softness): ConstraintId;
      createRevoluteJoint(a: BodyId, b: BodyId, pivotX: number, pivotY: number, soft?: Softness): ConstraintId;
      removeConstraint(id: ConstraintId): void;
      queryAABB(minX: number, minY: number, maxX: number, maxY: number): BodyId[];
      raycast(originX: number, originY: number, dirX: number, dirY: number, maxDistance: number): RayHit | null;
      contacts(): Contact[];
      manifolds(): ContactManifold[];
  }
  export type Body = {
      type: BodyType;
      shape: ShapeDef;
      x: number;
      y: number;
      mass: number;
      restitution: number;
      friction: number;
      layer: number;
      mask: number;
  };
  export type Softness = {
      frequencyHz: number;
      dampingRatio: number;
  };

}
