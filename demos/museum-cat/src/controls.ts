/** Keys, gamepad and fingers, as actions of the game and as choices in a menu. */
import { createInputMap, getActionValue, isActionDown, isActionPressed } from "../../../runtime/input/index.ts";
import type { ActionOf } from "../../../runtime/sim/index.ts";
import { lampInReach, vaseInReach } from "./cat.ts";
import type { game } from "./game.ts";
import type { State } from "./state.ts";
import type { Finger, Stick } from "./touch.ts";

export type Action = ActionOf<typeof game>;

const controls = createInputMap({
  left: ["ArrowLeft", "a", "GamepadDPadLeft", { type: "gamepadAxis", axis: "LeftStickX", direction: -1 }],
  right: ["ArrowRight", "d", "GamepadDPadRight", { type: "gamepadAxis", axis: "LeftStickX", direction: 1 }],
  up: ["ArrowUp", "w", "GamepadDPadUp", { type: "gamepadAxis", axis: "LeftStickY", direction: -1 }],
  down: ["ArrowDown", "s", "GamepadDPadDown", { type: "gamepadAxis", axis: "LeftStickY", direction: 1 }],
  jump: ["Space", "GamepadA"],
  paw: ["e", "Enter", "GamepadX"],
  meow: ["m", "q", "GamepadY"],
  sneak: ["Shift", "Control", "GamepadB", "GamepadLT"],
  pause: ["Escape", "p", "GamepadStart"],
  // In a menu
  choose: ["Enter", "Space", "GamepadA"],
  back: ["Escape", "Backspace", "GamepadB"],
  resume: ["p", "GamepadStart"],
  again: ["e", "GamepadX"],
  // To know that the gamepad is what the player holds
  pad: ["GamepadA", "GamepadB", "GamepadX", "GamepadY", "GamepadStart", "GamepadDPadLeft", "GamepadDPadRight", "GamepadDPadUp", "GamepadDPadDown",
    ...(["LeftStickX", "LeftStickY"] as const).flatMap((axis) => ([-1, 1] as const).map((direction) => ({ type: "gamepadAxis", axis, direction } as const)))],
});

export const isPadUsed = (): boolean => isActionDown("pad", controls);
const axis = (less: string, more: string): number => getActionValue(more, controls) - getActionValue(less, controls);

// --- Playing ---

/** What the player holds and has just pressed, whatever they hold it with. */
export type Hands = Readonly<{
  right: number;
  down: number;
  sneak: boolean;
  paw: boolean;
  pressed: Readonly<Record<"jump" | "paw" | "meow" | "pause", boolean>>;
}>;

export function readHands(stick: Stick, fingers: readonly Finger[]): Hands {
  const right = axis("left", "right"), down = axis("up", "down");
  const byThumb = right === 0 && down === 0;
  const press = (action: "jump" | "paw" | "meow" | "pause"): boolean => isActionPressed(action, controls) || fingers.some(({ on, phase }) => phase === "start" && on === action);
  return {
    right: byThumb ? stick.right : right, down: byThumb ? stick.down : down,
    sneak: isActionDown("sneak", controls), paw: isActionDown("paw", controls) || fingers.some(({ on, phase }) => on === "paw" && phase !== "end"),
    pressed: { jump: press("jump"), paw: press("paw"), meow: press("meow"), pause: press("pause") },
  };
}

/** A stick that is pushed less than this sneaks. */
export const GENTLE = 0.62;

/** Up on the screen is to the north-west on the floor. */
export const toFloor = (right: number, down: number): { x: number; y: number } => ({ x: right + down, y: down - right });

/** What is held in this tick. */
export function heldActions(state: State, { right, down, sneak, paw }: Hands): Action[] {
  if (state.phase !== "playing") return [];
  const actions: Action[] = [];
  const push = Math.sqrt(right * right + down * down);
  if (push > 0.2) {
    const { x, y } = toFloor(right, down);
    actions.push({ type: "walk", x: Math.round(x * 100), y: Math.round(y * 100), pace: sneak || push < GENTLE ? "sneak" : "walk" });
  }
  if (paw && state.cat.paw === 0 && vaseInReach(state)) actions.push({ type: "paw" });
  return actions;
}

/** After the cat was caught, a press counts only from here on, so that the last pat does not skip the picture. */
const READ = 40;

/** What was pressed in this frame and happens once. While the cat is carried out, a press starts the room again at once. */
export function pressedActions(state: State, { pressed }: Hands): Action[] {
  if (state.phase === "won") return [];
  if (state.phase === "caught") return state.after > READ && (pressed.jump || pressed.paw) ? [{ type: "again" }] : [];
  return [
    ...(pressed.jump ? [{ type: "jump" } as const] : []), ...(pressed.meow ? [{ type: "meow" } as const] : []),
    // Once for each press, or a light would flicker as long as the key is held.
    ...(pressed.paw && state.cat.paw === 0 && lampInReach(state) >= 0 ? [{ type: "paw" } as const] : []),
  ];
}

// --- Menus ---

export type MenuInput = Readonly<{ dx: number; dy: number; choose: boolean; back: boolean; resume: boolean; again: boolean }>;

/** Seconds until a held arrow moves on by itself, and between the steps after that. */
const FIRST = 0.38, NEXT = 0.12;

type Way = readonly [dx: number, dy: number];
/**
 * Reads arrows, cross and stick as single steps, and goes on slowly while one is held.
 *
 * What is held while a page opens is from before: the label after a win comes while the player still walks to the cushion.
 */
export function createMenuReader(): (dt: number, page: string) => MenuInput {
  let wait = 0, shown = "", isOld = false;
  return (dt, page) => {
    const is = (action: string): boolean => isActionPressed(action, controls);
    const right = axis("left", "right"), down = axis("up", "down");
    const held: Way | null = Math.max(Math.abs(right), Math.abs(down)) < 0.5 ? null : Math.abs(right) > Math.abs(down) ? [Math.sign(right), 0] : [0, Math.sign(down)];
    const pressed: Way | null = is("left") ? [-1, 0] : is("right") ? [1, 0] : is("up") ? [0, -1] : is("down") ? [0, 1] : null;
    if (page !== shown) [shown, isOld] = [page, true];
    if (!held || pressed) isOld = false;
    wait -= dt;
    const goesOn = held !== null && !isOld && wait <= 0;
    if (pressed || goesOn) wait = pressed ? FIRST : NEXT;
    const [dx, dy] = pressed ?? (goesOn ? held : [0, 0]);
    return { dx, dy, choose: is("choose"), back: is("back"), resume: is("resume"), again: is("again") };
  };
}
