/** What the player holds in their hands, for the names of keys. It is what they used last, and before that what the page says. */
import { getTypedText, isGamepadConnected, isKeyPressed, isTouchActive, isTouchDevice } from "../../../runtime/rendering/index.ts";
import type { KeyName } from "../../../runtime/rendering/index.ts";

export type Device = "keys" | "pad" | "touch";

let device: Device | null = null;
const SOME_KEYS: readonly KeyName[] = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Enter", "Shift", "Escape", "Tab"];

/** Call it once in each frame. `padUsed` says whether something on the gamepad is pressed. */
export function noteDevice(padUsed: boolean): Device {
  device ??= isTouchDevice() ? "touch" : isGamepadConnected() ? "pad" : "keys";
  if (isTouchActive()) device = "touch";
  else if (padUsed) device = "pad";
  else if (getTypedText() !== "" || SOME_KEYS.some((key) => isKeyPressed(key))) device = "keys";
  return device;
}
/** The same as the last call of `noteDevice` said. */
export const deviceNow = (): Device => device ?? "keys";
