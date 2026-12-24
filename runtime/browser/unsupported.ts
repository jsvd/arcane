import type { Asset, AudioCommand, FrameOutput } from "../host/types.ts";
import { isEffect } from "./effects.ts";

/** What a page leaves out, and what the player gets instead. */
export type Unsupported = { feature: string; effect: string };

export const STRANGE_GAMEPAD: Unsupported = {
  feature: "a gamepad without the standard mapping", effect: "The browser does not know its buttons and sticks, so they are not read",
};
const LIGHT_SPACE: Unsupported = { feature: "lightSpace", effect: "lightSpace() is left out. Sprites look as they do without it" };

/** Something that a newer engine has and this host has never heard of. */
const unknown = (feature: string): Unsupported => ({ feature, effect: "The browser host does not know it, so it is left out" });

/** Everything that the renderer looks at. */
const FRAME_FIELDS = ["camera", "background", "lighting", "passes", "shaderParams", "effectParams", "audio", "touchControls", "minViewport"];
const LIGHTING_FIELDS = ["ambient", "pointLights", "directionalLights", "spotLights", "emissives", "occluders", "gi", "space"];
const PASS_FIELDS = ["target", "space", "masks", "sprites", "vertices", "places", "shapes", "sdf", "texts"];
const SOUND_COMMANDS: AudioCommand["type"][] = [
  "play", "playAt", "move", "stop", "stopAll", "instanceVolume", "busVolume", "masterVolume",
];

/** What of an asset a browser cannot show, or null. */
export function unsupportedAsset(asset: Asset): Unsupported | null {
  switch (asset.type) {
    case "image": case "color": case "pixels": case "bitmap-font": case "msdf-atlas":
    case "material": case "mesh": case "target": case "shader": case "msdf-shader": case "sound":
      return null;
    case "effect": return isEffect(asset.effect) ? null : unknown(`the effect "${asset.effect}"`);
    default: return unknown(`assets of type "${(asset as { type: string }).type}"`);
  }
}

/** What of a frame a browser cannot show. */
export function unsupportedInFrame(frame: FrameOutput): Unsupported[] {
  const found: Unsupported[] = [];
  const check = (values: object, known: readonly string[], name: (field: string) => string) => {
    for (const [field, value] of Object.entries(values)) {
      const empty = value === null || value === undefined || value.length === 0;
      if (!known.includes(field) && !empty) found.push(unknown(name(field)));
    }
  };
  check(frame, FRAME_FIELDS, (field) => `"${field}" of a frame`);
  check(frame.lighting, LIGHTING_FIELDS, (field) => `lights of the kind "${field}"`);
  for (const pass of frame.passes) {
    for (const draws of [pass, ...pass.masks.map((mask) => mask.draws)]) check(draws, PASS_FIELDS, (field) => `draws of the kind "${field}"`);
  }
  if (frame.lighting.space) found.push(LIGHT_SPACE);
  for (const { type } of frame.audio) {
    if (!SOUND_COMMANDS.includes(type)) found.push(unknown(`the sound command "${type}"`));
  }
  return found;
}
