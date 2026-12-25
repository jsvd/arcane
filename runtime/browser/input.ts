import type { FrameInput } from "../host/types.ts";

/** The parts of DOM events that count. */
export type KeyEvent = {
  key: string; code: string;
  ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; repeat?: boolean;
  getModifierState?: (name: string) => boolean;
};
export type Point = { clientX: number; clientY: number };
export type TouchPoint = Point & { identifier: number };
/** Where the picture is on the page. `scale`: CSS pixels for each logical pixel of the game. */
export type Box = { left: number; top: number; scale: number };
type Size = { width: number; height: number };

/**
 * What a game sees of a picture with this size on the page, and the device pixels to draw. If the game needs more room,
 * everything is drawn smaller. `most`: device pixels for each logical one along a side, or null for all that there are.
 */
export function fitViewport(
  { width, height }: Size, least: Size, pixelRatio: number, most: number | null = null,
): { viewport: FrameInput["viewport"]; scale: number; picture: Size } {
  const scale = Math.min(1, width / (least.width || 1), height / (least.height || 1));
  const units = (size: number) => scale === 1 ? size : Math.round(size / scale);
  const ratio = most === null ? pixelRatio : Math.min(pixelRatio, most / scale);
  return {
    viewport: { width: units(width), height: units(height), scale: ratio * scale }, scale,
    picture: { width: Math.round(width * ratio), height: Math.round(height * ratio) },
  };
}

/** What a key types without Shift on a US keyboard. A page cannot ask for the layout. */
const UNSHIFTED: Record<string, string> = {
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
  Backquote: "`", Comma: ",", Period: ".", Slash: "/",
};

const nameOf = (key: string) => key === " " ? "Space" : key === "Meta" ? "Super" : [...key].length === 1 ? key.toLowerCase() : key;

/** The names a key answers to, as `key_names` in input.rs: what it typed, and what it types without Shift. */
export function keyNames({ key, code }: KeyEvent): string[] {
  const name = nameOf(key);
  if ([...key].length !== 1 || key === " ") return [name];
  const plain = /^Digit\d$/.test(code) ? code[5] : UNSHIFTED[code];
  // A letter stays the letter of the layout
  return plain === undefined || plain === name || /\p{L}/u.test(key) ? [name] : [name, plain];
}

/** Keys that scroll the page or leave the game. */
const TAKEN = /^(Arrow.+|Space|Tab|Backspace|PageUp|PageDown|Home|End|'|\/)$/;

/** DOM buttons are left, middle, right. Those of the engine are left, right, middle. */
const BUTTONS = [0, 2, 1];

export const NO_GAMEPAD: FrameInput["gamepad"] = { count: 0, name: "", down: [], pressed: [], axes: {} };

/** Collects what happens between two frames. A press is seen even if it ended before the frame. */
export class PageInput {
  /** The names each held key went down with, by physical key. */
  #held = new Map<string, string[]>();
  #pressed = new Set<string>();
  #typed = "";
  #mouse = { x: 0, y: 0 };
  #buttons = new Set<number>();
  #buttonsPressed = new Set<number>();
  /** By identifier, oldest first. */
  #touches = new Map<number, { x: number; y: number }>();

  /** Returns whether the page must not handle the key too. */
  keyDown(event: KeyEvent): boolean {
    const alone = !event.ctrlKey && !event.altKey && !event.metaKey;
    const types = [...event.key].length === 1 && (alone || event.getModifierState?.("AltGraph"));
    if (types) this.#typed += event.key;
    const names = keyNames(event);
    if (!this.#held.has(event.code)) {
      const down = this.#down();
      for (const name of names) if (!down.has(name)) this.#pressed.add(name);
      this.#held.set(event.code, names);
    }
    return alone && names.some((name) => TAKEN.test(name));
  }

  keyUp({ code, key }: KeyEvent): void {
    this.#held.delete(code);
    // macOS reports no release of keys that were held together with Command
    if (key === "Meta") this.#held.clear();
  }

  /** The keys that something else than a keyboard holds now, such as a finger on a button. A frame cannot tell it from keys. */
  hold(source: string, keys: readonly string[]): void {
    const codes = keys.map((key) => `${source}: ${key}`);
    for (const code of [...this.#held.keys()]) if (code.startsWith(`${source}: `) && !codes.includes(code)) this.#held.delete(code);
    keys.forEach((key, i) => { if (!this.#held.has(codes[i])) this.keyDown({ key: key === "Space" ? " " : key, code: codes[i] }); });
  }

  mouseMove({ clientX, clientY }: Point, { left, top, scale }: Box): void {
    this.#mouse = { x: (clientX - left) / scale, y: (clientY - top) / scale };
  }

  mouseDown(button: number): void {
    const id = BUTTONS[button];
    if (id === undefined) return;
    this.#buttons.add(id);
    this.#buttonsPressed.add(id);
  }

  mouseUp(button: number): void {
    this.#buttons.delete(BUTTONS[button]);
  }

  /** All fingers that are on the canvas now. */
  touch(points: Iterable<TouchPoint>, { left, top, scale }: Box): void {
    const now = new Map([...points].map(({ identifier, clientX, clientY }) =>
      [identifier, { x: (clientX - left) / scale, y: (clientY - top) / scale }]));
    for (const id of this.#touches.keys()) if (!now.has(id)) this.#touches.delete(id);
    for (const [id, point] of now) this.#touches.set(id, point);
  }

  /** A page without focus does not hear about releases. */
  releaseAll(): void {
    this.#held.clear();
    this.#buttons.clear();
    this.#touches.clear();
  }

  /** The input of a frame. What was pressed and typed is gone after it. */
  read(dt: number, viewport: FrameInput["viewport"], gamepad = NO_GAMEPAD): FrameInput {
    const input: FrameInput = {
      dt, viewport,
      keysDown: [...this.#down()], keysPressed: [...this.#pressed], typedText: this.#typed,
      mouse: { ...this.#mouse, down: [...this.#buttons], pressed: [...this.#buttonsPressed] },
      gamepad,
      touches: [...this.#touches.values()],
    };
    this.#pressed.clear();
    this.#buttonsPressed.clear();
    this.#typed = "";
    return input;
  }

  #down(): Set<string> {
    return new Set([...this.#held.values()].flat());
  }
}
