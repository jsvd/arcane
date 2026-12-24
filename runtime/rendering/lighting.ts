/** Everything that lights a frame. Ambient light and GI settings stay. The lists start empty every frame. */
export type Lighting = {
  ambient: { r: number; g: number; b: number };
  pointLights: PointLight[];
  directionalLights: Required<DirectionalLightOptions>[];
  spotLights: Required<SpotLightOptions>[];
  emissives: Required<EmissiveOptions>[];
  occluders: OccluderOptions[];
  gi: Required<GIQualityOptions> & { enabled: boolean; intensity: number };
};

/** A light that shines in all directions. */
export type PointLight = {
  x: number;
  y: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
};

/** @internal What the next frame is lit with. */
export const _lighting: Lighting = {
  ambient: { r: 1, g: 1, b: 1 },
  pointLights: [],
  directionalLights: [],
  spotLights: [],
  emissives: [],
  occluders: [],
  gi: { enabled: false, intensity: 1, probeSpacing: 8, interval: 4, cascadeCount: 4 },
};

// --- Ambient and point lights ---

/**
 * Set the ambient light color applied to all sprites.
 * (1, 1, 1) = full white (no darkening, the default).
 * (0, 0, 0) = complete darkness (only point lights visible).
 *
 * Accepts either a Color object or three separate 0.0-1.0 float arguments:
 * - `setAmbientLight(rgb(255, 200, 150))` — Color object
 * - `setAmbientLight(1.0, 0.78, 0.59)` — separate floats
 *
 * @param rOrColor - Red channel (0.0-1.0) or a Color object with r, g, b properties.
 * @param g - Green channel, 0.0-1.0 (ignored if first arg is Color).
 * @param b - Blue channel, 0.0-1.0 (ignored if first arg is Color).
 */
export function setAmbientLight(rOrColor: number | { r: number; g: number; b: number }, g?: number, b?: number): void {
  _lighting.ambient = typeof rOrColor === "object"
    ? { r: rOrColor.r, g: rOrColor.g, b: rOrColor.b }
    : { r: rOrColor, g: g ?? 1, b: b ?? 1 };
}

/**
 * Add a point light at a world position.
 * Point lights illuminate sprites within their radius, blending with the ambient light.
 * Call it every frame. Each frame starts without lights.
 *
 * @param x - Light center X in world units.
 * @param y - Light center Y in world units.
 * @param radius - Light radius in world units. Falloff is smooth to the edge.
 * @param r - Light color red channel, 0.0-1.0. Default: 1.
 * @param g - Light color green channel, 0.0-1.0. Default: 1.
 * @param b - Light color blue channel, 0.0-1.0. Default: 1.
 * @param intensity - Light brightness multiplier, 0.0+. Default: 1.
 */
export function addPointLight(
  x: number,
  y: number,
  radius: number,
  r: number = 1,
  g: number = 1,
  b: number = 1,
  intensity: number = 1,
): void {
  _lighting.pointLights.push({ x, y, radius, r, g, b, intensity });
}

/**
 * Remove the point, directional and spot lights added so far in this frame.
 * Every frame starts without lights, so this is rarely needed.
 */
export function clearLights(): void {
  _lighting.pointLights = [];
  _lighting.directionalLights = [];
  _lighting.spotLights = [];
}

// --- Global Illumination (Radiance Cascades) ---

/**
 * Enable Radiance Cascades global illumination.
 * Emissive surfaces and point lights cast light through the scene, and occluders block it.
 * Light does not bounce off surfaces.
 * Existing point lights and ambient light continue to work alongside GI.
 */
export function enableGlobalIllumination(): void {
  _lighting.gi.enabled = true;
}

/**
 * Disable Radiance Cascades global illumination.
 * Falls back to the basic point-light system.
 */
export function disableGlobalIllumination(): void {
  _lighting.gi.enabled = false;
}

/**
 * Set the global illumination intensity multiplier.
 * Higher values = brighter GI light. Default: 1.0.
 *
 * @param intensity - GI brightness, 0.0+. Default: 1.0.
 */
export function setGIIntensity(intensity: number): void {
  _lighting.gi.intensity = intensity;
}

/** Options for GI quality. */
export interface GIQualityOptions {
  /** Probe spacing in pixels. Smaller = smoother but slower. Default: 8. */
  probeSpacing?: number;
  /** Length of the shortest rays in pixels. Each cascade covers 4x the distance of the one below. Default: 4. */
  interval?: number;
  /**
   * Number of cascade levels. Light reaches interval * (4^cascadeCount - 1) / 3 pixels:
   * 84 with 3 cascades and the default interval, 340 with 4, 1364 with 5. Each level adds
   * longer rays, so the last one costs the most. Default: 4. Max: 5.
   */
  cascadeCount?: number;
}

/**
 * Set GI quality parameters.
 *
 * Controls the resolution and reach of the radiance cascades algorithm.
 * Smaller probeSpacing produces smoother light gradients but costs more GPU.
 * Call once at startup (persists across frames).
 *
 * @param options - Settings to change. The others keep their value.
 */
export function setGIQuality(options: GIQualityOptions): void {
  const { gi } = _lighting;
  gi.probeSpacing = options.probeSpacing || gi.probeSpacing;
  gi.interval = options.interval || gi.interval;
  gi.cascadeCount = options.cascadeCount || gi.cascadeCount;
}

// --- Emissive Surfaces ---

/** Options for an emissive surface. */
export interface EmissiveOptions {
  /** World X position. */
  x: number;
  /** World Y position. */
  y: number;
  /** Width in world units. */
  width: number;
  /** Height in world units. */
  height: number;
  /** Red channel, 0.0-1.0. Default: 1. */
  r?: number;
  /** Green channel, 0.0-1.0. Default: 1. */
  g?: number;
  /** Blue channel, 0.0-1.0. Default: 1. */
  b?: number;
  /** Emission intensity. Default: 1. */
  intensity?: number;
}

/**
 * Add an emissive surface that radiates light in GI mode.
 * Emissive surfaces act as area light sources when GI is enabled.
 * Call it every frame. Each frame starts without them.
 * No effect when GI is disabled.
 *
 * @param options - Emissive surface configuration.
 */
export function addEmissive(options: EmissiveOptions): void {
  const { x, y, width, height, r = 1, g = 1, b = 1, intensity = 1 } = options;
  _lighting.emissives.push({ x, y, width, height, r, g, b, intensity });
}

/**
 * Clear all emissive surfaces for this frame.
 */
export function clearEmissives(): void {
  _lighting.emissives = [];
}

// --- Occluders ---

/** Options for an occluder (light-blocking rectangle). */
export interface OccluderOptions {
  /** World X position. */
  x: number;
  /** World Y position. */
  y: number;
  /** Width in world units. */
  width: number;
  /** Height in world units. */
  height: number;
}

/**
 * Add a rectangular occluder that blocks light in GI mode.
 * Occluders cast shadows when light rays encounter them.
 * Call it every frame. Each frame starts without them.
 * No effect when GI is disabled.
 *
 * @param options - Occluder rectangle.
 */
export function addOccluder(options: OccluderOptions): void {
  const { x, y, width, height } = options;
  _lighting.occluders.push({ x, y, width, height });
}

/**
 * Clear all occluders for this frame.
 */
export function clearOccluders(): void {
  _lighting.occluders = [];
}

// --- Directional Lights ---

/** Options for a directional light (infinite parallel rays). */
export interface DirectionalLightOptions {
  /** Light direction angle in radians. 0 = right, PI/2 = down. */
  angle: number;
  /** Red channel, 0.0-1.0. Default: 1. */
  r?: number;
  /** Green channel, 0.0-1.0. Default: 1. */
  g?: number;
  /** Blue channel, 0.0-1.0. Default: 1. */
  b?: number;
  /** Light brightness. Default: 1. */
  intensity?: number;
}

/**
 * Add a directional light (sun/moon — infinite distance, parallel rays).
 * Directional lights affect the entire scene uniformly from a given angle.
 * Call it every frame. Each frame starts without lights.
 *
 * @param options - Directional light configuration.
 */
export function addDirectionalLight(options: DirectionalLightOptions): void {
  const { angle, r = 1, g = 1, b = 1, intensity = 1 } = options;
  _lighting.directionalLights.push({ angle, r, g, b, intensity });
}

// --- Spot Lights ---

/** Options for a spot light (positioned cone of light). */
export interface SpotLightOptions {
  /** World X position. */
  x: number;
  /** World Y position. */
  y: number;
  /** Direction angle in radians. 0 = right, PI/2 = down. */
  angle: number;
  /** Cone half-angle spread in radians. Default: 0.5 (about 28 degrees). */
  spread?: number;
  /** Light range in world units. Default: 200. */
  range?: number;
  /** Red channel, 0.0-1.0. Default: 1. */
  r?: number;
  /** Green channel, 0.0-1.0. Default: 1. */
  g?: number;
  /** Blue channel, 0.0-1.0. Default: 1. */
  b?: number;
  /** Light brightness. Default: 1. */
  intensity?: number;
}

/**
 * Add a spot light (positioned cone of light, like a flashlight).
 * Call it every frame. Each frame starts without lights.
 *
 * @param options - Spot light configuration.
 */
export function addSpotLight(options: SpotLightOptions): void {
  const { x, y, angle, spread = 0.5, range = 200, r = 1, g = 1, b = 1, intensity = 1 } = options;
  _lighting.spotLights.push({ x, y, angle, spread, range, r, g, b, intensity });
}

// --- Color Temperature Presets ---

/** Color temperature presets as [r, g, b] tuples (0.0-1.0 range). */
export const colorTemp = {
  /** Warm candlelight (1800K). */
  candlelight: [1.0, 0.58, 0.16] as [number, number, number],
  /** Warm incandescent (2700K). */
  incandescent: [1.0, 0.71, 0.42] as [number, number, number],
  /** Warm white (3000K). */
  warmWhite: [1.0, 0.76, 0.5] as [number, number, number],
  /** Neutral daylight (5500K). */
  daylight: [1.0, 0.96, 0.9] as [number, number, number],
  /** Cool fluorescent (6500K). */
  fluorescent: [0.9, 0.94, 1.0] as [number, number, number],
  /** Cool moonlight (7500K). */
  moonlight: [0.78, 0.86, 1.0] as [number, number, number],
  /** Vibrant neon pink. */
  neonPink: [1.0, 0.2, 0.6] as [number, number, number],
  /** Vibrant neon blue. */
  neonBlue: [0.2, 0.4, 1.0] as [number, number, number],
  /** Vibrant neon green. */
  neonGreen: [0.2, 1.0, 0.4] as [number, number, number],
  /** Fire/torch (warm orange). */
  torch: [1.0, 0.65, 0.25] as [number, number, number],
  /** Magical purple glow. */
  magic: [0.7, 0.3, 1.0] as [number, number, number],
  /** Blood red. */
  blood: [0.9, 0.1, 0.1] as [number, number, number],
};

// --- Day/Night Cycle ---

/** Options for the day/night cycle helper. */
export interface DayNightOptions {
  /** Time of day, 0.0-1.0. 0=midnight, 0.25=dawn, 0.5=noon, 0.75=dusk. */
  timeOfDay: number;
  /** Overall brightness multiplier. Default: 1. */
  intensity?: number;
}

/**
 * Set ambient and directional lighting based on time of day.
 * This is a convenience helper that calls setAmbientLight() and
 * optionally addDirectionalLight() to simulate a day/night cycle.
 *
 * @param options - Day/night configuration.
 */
export function setDayNightCycle(options: DayNightOptions): void {
  const t = options.timeOfDay % 1.0;
  const intensity = options.intensity ?? 1.0;

  // Smoothly interpolate ambient and sun color based on time
  // Night (0.0, 1.0): dark blue ambient, no sun
  // Dawn (0.25): warm orange tint, low sun
  // Noon (0.5): bright white, strong sun
  // Dusk (0.75): warm orange tint, low sun

  // Sun elevation: peaks at noon (0.5), zero at midnight (0.0/1.0)
  const sunElevation = Math.sin(t * Math.PI * 2 - Math.PI / 2) * 0.5 + 0.5;
  const isDaytime = sunElevation > 0.05;

  // Ambient color: interpolate from night blue to daylight white
  const nightAmbient = [0.05, 0.05, 0.15];
  const dayAmbient = [0.6, 0.65, 0.7];
  const ambientR =
    (nightAmbient[0] + (dayAmbient[0] - nightAmbient[0]) * sunElevation) *
    intensity;
  const ambientG =
    (nightAmbient[1] + (dayAmbient[1] - nightAmbient[1]) * sunElevation) *
    intensity;
  const ambientB =
    (nightAmbient[2] + (dayAmbient[2] - nightAmbient[2]) * sunElevation) *
    intensity;

  setAmbientLight(
    Math.min(ambientR, 1),
    Math.min(ambientG, 1),
    Math.min(ambientB, 1),
  );

  // Directional sun/moon light
  if (isDaytime) {
    // Sun angle: rises from left (-PI) at dawn, overhead at noon, sets right (0) at dusk
    const sunAngle = -Math.PI + t * Math.PI * 2;

    // Sun color: warm at horizon, white at peak
    const horizonFactor = 1 - sunElevation;
    const sunR = Math.min(1.0, 0.8 + horizonFactor * 0.2);
    const sunG = Math.min(1.0, 0.75 + sunElevation * 0.25);
    const sunB = Math.min(1.0, 0.5 + sunElevation * 0.5);

    addDirectionalLight({
      angle: sunAngle,
      r: sunR,
      g: sunG,
      b: sunB,
      intensity: sunElevation * 0.8 * intensity,
    });
  }
}
