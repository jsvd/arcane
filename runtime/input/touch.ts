import { draft } from "../host/frame.ts";
import type { TouchControls } from "../host/types.ts";
import { normalizeKeyName } from "../rendering/input.ts";
import type { InputMap } from "./types.ts";

/** Buttons for players without a keyboard, by the names of the actions in an {@link InputMap}. */
export interface TouchControlsDef {
  /** The text on the button of each action, in the order to show them. */
  buttons?: Record<string, string>;
  /** Actions whose buttons light up now, for example because there is something to pick up. Default: none. */
  lit?: readonly string[];
  /** Actions of a cross for the thumb. Leave out directions that the game does not use. */
  directions?: { left?: string; right?: string; up?: string; down?: string };
  /** Between two directions of the cross, both are held. Default: false, so that only the nearer one is. */
  diagonals?: boolean;
}

/**
 * Show buttons on a touch screen that do what keys do. A page shows them beside or below the picture where touch is
 * used, and never over it. In a native window they do nothing.
 *
 * A button presses the first key of its action. So everything that reads the key or the action works without a change,
 * and a recording does not tell a button from a key. They stay until they are set again. It can be called in every frame.
 *
 * @param map - From `createInputMap()`. Each action needs a key among its bindings.
 * @param controls - What to show. `{}` shows nothing.
 *
 * @example
 * const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space", "GamepadA"] });
 * setTouchControls(input, { directions: { left: "left", right: "right" }, buttons: { jump: "Jump" } });
 */
export function setTouchControls(map: InputMap, controls: TouchControlsDef): void {
  const keyOf = (action: string): string => {
    const found = map.actions.get(action);
    if (!found) throw new Error(`setTouchControls(): the input map has no action "${action}". It has ${[...map.actions.keys()].join(", ") || "none"}`);
    const source = found.sources.find((each) => each.type === "key");
    if (!source) throw new Error(`setTouchControls(): the action "${action}" has no key that a button could press`);
    return normalizeKeyName(source.key);
  };
  const directions: Record<string, string> = {};
  for (const [side, action] of Object.entries(controls.directions ?? {})) if (action !== undefined) directions[side] = keyOf(action);
  const lit = new Set(controls.lit);
  const buttons = Object.entries(controls.buttons ?? {}).map(([action, label]) => ({ label, key: keyOf(action), lit: lit.delete(action) }));
  for (const action of lit) throw new Error(`setTouchControls(): the action "${action}" has no button that could light up`);
  draft.touchControls = { buttons, directions, diagonals: controls.diagonals ?? false } satisfies TouchControls;
}
