import type { Asset, AudioCommand, FrameOutput } from "../host/types.ts";
import { isEffect } from "./effects.ts";

/** What a browser build cannot do yet, and what the player gets instead. */
export const UNSUPPORTED = {
  sdf: "SDF shapes are left out. drawCircle() and the other shapes work",
  gi: "Global illumination is left out, with directional and spot lights. Ambient and point lights work",
  gamepads: "Gamepads are not read",
} as const;

export type Unsupported = { feature: string; effect: string };

const known = (feature: keyof typeof UNSUPPORTED): Unsupported => ({ feature, effect: UNSUPPORTED[feature] });
/** Something that a newer engine has and this host has never heard of. */
const unknown = (feature: string): Unsupported => ({ feature, effect: "The browser host does not know it, so it is left out" });

const PASS_FIELDS = ["target", "space", "masks", "sprites", "vertices", "shapes", "sdf", "texts"];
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
export function unsupportedInFrame({ passes, lighting, audio }: FrameOutput): Unsupported[] {
  const found: Unsupported[] = [];
  for (const pass of passes) {
    if (pass.sdf.length || pass.masks.some(({ draws }) => draws.sdf.length)) found.push(known("sdf"));
    for (const draws of [pass, ...pass.masks.map((mask) => mask.draws)]) {
      for (const [field, value] of Object.entries(draws)) {
        const empty = value === null || value === undefined || (value as { length?: number }).length === 0;
        if (!PASS_FIELDS.includes(field) && !empty) found.push(unknown(`draws of the kind "${field}"`));
      }
    }
  }
  if (lighting.gi.enabled) found.push(known("gi"));
  for (const { type } of audio) {
    if (!SOUND_COMMANDS.includes(type)) found.push(unknown(`the sound command "${type}"`));
  }
  return found;
}
