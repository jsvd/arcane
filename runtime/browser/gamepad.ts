/** Gamepads of the browser as {@link FrameInput} has them: names of the Xbox layout, and a stick that is negative upwards. */
import type { FrameInput } from "../host/types.ts";
import { NO_GAMEPAD } from "./input.ts";

/** The parts of a DOM Gamepad that count. */
export type PagePad = {
  id: string; connected: boolean; mapping: string;
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
};
type State = FrameInput["gamepad"];

/** In the order of the standard mapping. */
const BUTTONS = [
  "A", "B", "X", "Y", "LeftBumper", "RightBumper", "LeftTrigger", "RightTrigger", "Select", "Start", "LeftStick", "RightStick",
  "DPadUp", "DPadDown", "DPadLeft", "DPadRight", "Guide",
];
const TRIGGERS = [6, 7];
const AXES = ["LeftStickX", "LeftStickY", "RightStickX", "RightStickY"];
/** A trigger goes down and up at these values, as in the native window. */
const PRESSED = 0.75, RELEASED = 0.65;
/** What is closer to 0 is left out, as in the native window. */
const REST = 0.001;

/** Browsers add numbers and remarks to the name. */
const nameOf = (id: string) => id.replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, "").replace(/\s*\((STANDARD GAMEPAD|Vendor:).*\)$/i, "");

/** Remembers which buttons were down. */
export class PageGamepads {
  #down = new Set<string>();

  /** The first gamepad now. `pads` is what `navigator.getGamepads()` returns. */
  read(pads: Iterable<PagePad | null>): State {
    const connected = [...pads].filter((pad) => pad?.connected) as PagePad[];
    const pad = connected[0];
    const before = this.#down;
    this.#down = new Set();
    if (!pad) return NO_GAMEPAD;

    const axes: Record<string, number> = {};
    const setAxis = (name: string, value: number) => { if (Math.abs(value) > REST) axes[name] = Math.min(Math.max(value, -1), 1); };
    // In any other mapping nobody knows which button is which
    if (pad.mapping === "standard") {
      BUTTONS.forEach((name, i) => {
        const { pressed = false, value = 0 } = pad.buttons[i] ?? {};
        const isDown = !TRIGGERS.includes(i) ? pressed : value >= PRESSED || (before.has(name) && value > RELEASED);
        if (isDown) this.#down.add(name);
        if (TRIGGERS.includes(i)) setAxis(name, value);
      });
      AXES.forEach((name, i) => setAxis(name, pad.axes[i] ?? 0));
    }
    const down = [...this.#down].sort();
    return { count: connected.length, name: nameOf(pad.id), down, pressed: down.filter((name) => !before.has(name)), axes };
  }
}
