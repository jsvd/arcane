import { draft } from "../host/frame.ts";
import { MAX_LIGHTS } from "../host/layout.ts";

let warned = false;

/** Directional, point and spot lights share the room that a frame has for them. */
function add<Light>(lights: Light[], light: Light): void {
  lights.push(light);
  const { directionalLights, pointLights, spotLights } = draft.lighting;
  if (directionalLights.length + pointLights.length + spotLights.length <= MAX_LIGHTS || warned) return;
  warned = true;
  console.warn(`[arcane] A frame has more than ${MAX_LIGHTS} lights, and the rest light no sprites. Directional lights come first, ` +
    "then point lights, then spot lights. Add only those near the camera");
}

/** @internal Warn again (for tests). */
export function _resetLightWarning(): void {
  warned = false;
}

// --- Ambient and point lights ---

/**
 * Set how much ambient light all sprites get.
 * (1, 1, 1) = full light (no darkening, the default).
 * (0, 0, 0) = complete darkness (only other lights visible).
 *
 * These are amounts of light, which add up with other lights, and not a color: 0.5 is half the light, and white looks
 * like `rgb(188, 188, 188)` in it. For light in which white looks like a color that you picked, use `toLinear()`:
 * - `setAmbientLight(0.15, 0.15, 0.2)` — amounts
 * - `setAmbientLight(toLinear(rgb(60, 70, 120)))` — an object with r, g and b, here from a color
 *
 * @param rOrColor - Red light, 0.0-1.0, or an object with r, g, b properties.
 * @param g - Green light, 0.0-1.0 (ignored if first arg is an object).
 * @param b - Blue light, 0.0-1.0 (ignored if first arg is an object).
 */
export function setAmbientLight(rOrColor: number | { r: number; g: number; b: number }, g?: number, b?: number): void {
  draft.lighting.ambient = typeof rOrColor === "object"
    ? { r: rOrColor.r, g: rOrColor.g, b: rOrColor.b }
    : { r: rOrColor, g: g ?? 1, b: b ?? 1 };
}

/**
 * Add a point light at a world position.
 * Point lights illuminate sprites within their radius, blending with the ambient light.
 * Call it every frame. Each frame starts without lights.
 *
 * A frame takes 16 lights: directional lights first, then point lights, then spot lights, each in the order of the
 * calls. The rest light no sprites, and the console says so once.
 *
 * @param x - Light center X in world units.
 * @param y - Light center Y in world units.
 * @param radius - Light radius in world units. Falloff is smooth to the edge.
 * @param r - Red light, 0.0-1.0. Like ambient light, r, g and b are amounts and not a color. Default: 1.
 * @param g - Green light, 0.0-1.0. Default: 1.
 * @param b - Blue light, 0.0-1.0. Default: 1.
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
  add(draft.lighting.pointLights, { x, y, radius, r, g, b, intensity });
}

/**
 * Remove the lights added so far in this frame, those of `lightSpace()` included. Ambient light stays.
 * Every frame starts without lights, so this is rarely needed.
 */
export function clearLights(): void {
  draft.lighting.pointLights = [];
  draft.lighting.directionalLights = [];
  draft.lighting.spotLights = [];
  delete draft.lighting.space;
}

// --- Global Illumination (Radiance Cascades) ---

/**
 * Enable Radiance Cascades global illumination.
 * Emissive surfaces and point lights cast light through the scene, and occluders block it.
 * Light does not bounce off surfaces.
 * Ambient light and all other lights still light sprites directly. Of those, only point lights also spread through GI.
 */
export function enableGlobalIllumination(): void {
  draft.lighting.gi.enabled = true;
}

/**
 * Disable Radiance Cascades global illumination.
 * Falls back to the basic point-light system.
 */
export function disableGlobalIllumination(): void {
  draft.lighting.gi.enabled = false;
}

/**
 * Set the global illumination intensity multiplier.
 * Higher values = brighter GI light. Default: 1.0.
 *
 * @param intensity - GI brightness, 0.0+. Default: 1.0.
 */
export function setGIIntensity(intensity: number): void {
  draft.lighting.gi.intensity = intensity;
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
  const { gi } = draft.lighting;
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
  draft.lighting.emissives.push({ x, y, width, height, r, g, b, intensity });
}

/**
 * Clear all emissive surfaces for this frame.
 */
export function clearEmissives(): void {
  draft.lighting.emissives = [];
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
  draft.lighting.occluders.push({ x, y, width, height });
}

/**
 * Clear all occluders for this frame.
 */
export function clearOccluders(): void {
  draft.lighting.occluders = [];
}

// --- Directional Lights ---

/** Options for a directional light. */
export interface DirectionalLightOptions {
  /** Where it shines to, in radians. 0 = right, PI/2 = down. Only sprites with a normal map show it. */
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
 * Add a directional light, such as the sun or the moon. It is equally bright everywhere.
 * Flat sprites get brighter by it, as by ambient light. Normal maps of materials show relief: it comes in at 45 degrees,
 * from the side opposite to `angle`. Occluders do not stop it.
 * Call it every frame. Each frame starts without lights, and takes 16. See {@link addPointLight}.
 *
 * @param options - Directional light configuration.
 */
export function addDirectionalLight(options: DirectionalLightOptions): void {
  const { angle, r = 1, g = 1, b = 1, intensity = 1 } = options;
  add(draft.lighting.directionalLights, { angle, r, g, b, intensity });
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
  /**
   * Angle between the middle of the cone and its edge in radians. The outer quarter fades. From PI on it shines to all
   * sides. Default: 0.5 (about 28 degrees).
   */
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
 * Add a spot light: a point light that shines into a cone, like a flashlight. Normal maps show relief under it.
 * Occluders do not stop it, and it does not spread through GI.
 * Call it every frame. Each frame starts without lights, and takes 16. See {@link addPointLight}.
 *
 * @param options - Spot light configuration.
 */
export function addSpotLight(options: SpotLightOptions): void {
  const { x, y, angle, spread = 0.5, range = 200, r = 1, g = 1, b = 1, intensity = 1 } = options;
  add(draft.lighting.spotLights, { x, y, angle, spread, range, r, g, b, intensity });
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
 * This calls setAmbientLight() and, except around midnight, addDirectionalLight(). Together they are white at noon.
 * The sun shines to the right at dawn, down at noon and to the left at dusk, which normal maps show.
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
    // It stays at the horizon before dawn and after dusk
    const sunAngle = Math.min(Math.max((t - 0.25) * 2, 0), 1) * Math.PI;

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
