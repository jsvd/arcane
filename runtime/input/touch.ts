import { draft } from "../host/frame.ts";
import type { TouchControls } from "../host/types.ts";
import { normalizeKeyName } from "../rendering/input.ts";
import type { GamepadAxis, InputMap } from "./types.ts";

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
  /**
   * A stick for the thumb in place of the cross. It is the left or right stick of a gamepad for the game, so a gentle
   * push is a small number of `getActionValue()`. It stands where the thumb comes down.
   */
  stick?: "left" | "right";
}

/**
 * Show buttons on a touch screen that do what keys do. A page shows them beside or below the picture where touch is
 * used, and never over it. In a native window they do nothing.
 *
 * A button presses the first key of its action, and the stick pushes the stick of a gamepad. So everything that reads
 * the key, the gamepad or the action works without a change, and a recording does not tell a button from a key. They stay until they are set again. It can be called in every frame.
 *
 * @param map - From `createInputMap()`. Each action of a button or the cross needs a key among its bindings. For a
 * stick, some action has to be bound to it, as those of `WASD_ARROWS` are.
 * @param controls - What to show. `{}` shows nothing.
 *
 * @example
 * const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space", "GamepadA"] });
 * setTouchControls(input, { directions: { left: "left", right: "right" }, buttons: { jump: "Jump" } });
 *
 * @example
 * const input = createInputMap(WASD_ARROWS);
 * setTouchControls(input, { stick: "left", buttons: { action: "Open" } });
 * const right = getActionValue("right", input) - getActionValue("left", input); // -1 to 1, also in between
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
  if (controls.stick && Object.keys(directions).length) throw new Error("setTouchControls(): there is room for a stick or a cross, not for both");
  draft.touchControls = { buttons, directions, diagonals: controls.diagonals ?? false, stick: stickOf(map, controls.stick) } satisfies TouchControls;
}

/** The axes of a stick that some action is bound to. */
function stickOf(map: InputMap, stick: TouchControlsDef["stick"]): TouchControls["stick"] {
  if (!stick) return null;
  const read = new Set([...map.actions.values()].flatMap(({ sources }) => sources.map((source) => source.type === "gamepadAxis" ? source.axis : null)));
  const [x, y] = (stick === "left" ? ["LeftStickX", "LeftStickY"] : ["RightStickX", "RightStickY"] as const satisfies readonly GamepadAxis[])
    .map((axis) => read.has(axis as GamepadAxis) ? axis : null);
  if (x === null && y === null) {
    throw new Error(`setTouchControls(): no action is bound to the ${stick} stick, so it would do nothing. Bind one, such as { type: "gamepadAxis", axis: "${stick === "left" ? "LeftStickX" : "RightStickX"}", direction: 1 }`);
  }
  return { x, y };
}
