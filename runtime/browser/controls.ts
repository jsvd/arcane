/** The buttons that a page shows beside the picture on a touch screen. Each finger holds the keys of what it is on. */
import type { TouchControls } from "../host/types.ts";

/** Holds these keys, and releases others that the same finger held. */
type Hold = (finger: string, keys: readonly string[]) => void;
type Side = keyof TouchControls["directions"];

const SIDES: readonly Side[] = ["up", "left", "right", "down"];
/** This near the middle, a finger on the cross means nothing. In parts of the way to the edge. */
const DEAD = 0.2;
/** The part of the other axis from which a finger between two directions means both: an eighth of a turn for each. */
const DIAGONAL = Math.tan(Math.PI / 8);

/** Keys of a cross for a finger. `x` and `y` go from -1 to 1, with 0 in the middle. Nothing outside of the cross. */
export function crossKeys({ directions, diagonals }: TouchControls, x: number, y: number): string[] {
  const { left, right, up, down } = directions;
  if (Math.max(Math.abs(x), Math.abs(y)) > 1 || Math.hypot(x, y) < DEAD) return [];
  const across = x < 0 ? left : right;
  const along = y < 0 ? up : down;
  // Without up and down, only the side counts
  const hasBoth = (left ?? right) !== undefined && (up ?? down) !== undefined;
  const least = diagonals ? DIAGONAL : 1;
  const keys = [];
  if (across !== undefined && (!hasBoth || Math.abs(x) > Math.abs(y) * least)) keys.push(across);
  if (along !== undefined && (!hasBoth || Math.abs(y) >= Math.abs(x) * least)) keys.push(along);
  return keys;
}

type Point = { x: number; y: number };
/** Once a thumb is further away than this, the stick follows it. In parts of the way from its middle to its edge. */
const FOLLOW = 1.3;

/**
 * Where a stick stands and how far it is pushed, from -1 to 1. It stands where the finger came down, and follows one
 * that slides away, but only so far that the way back stays short. `radius` is a full push.
 */
export function stickPush(from: Point, finger: Point, radius: number): { base: Point; push: Point } {
  const far = Math.hypot(finger.x - from.x, finger.y - from.y);
  const pull = far > radius * FOLLOW ? 1 - radius * FOLLOW / far : 0;
  const base = { x: from.x + (finger.x - from.x) * pull, y: from.y + (finger.y - from.y) * pull };
  const [x, y] = [(finger.x - base.x) / radius, (finger.y - base.y) / radius];
  const most = Math.max(1, Math.hypot(x, y));
  // Steps of 1/1000 are finer than a finger, and make shorter recordings
  return { base, push: { x: Math.round(x / most * 1000) / 1000, y: Math.round(y / most * 1000) / 1000 } };
}

/** The elements of index.html: `root` is around all, `cross` and `stick` for directions, `buttons` for the rest. */
type Elements = { root: any; cross: any; stick: any; buttons: any };

/** `push` gets how far the axes of the stick are pushed. */
export function createControls({ root, cross, stick, buttons }: Elements, hold: Hold, push: (axes: Record<string, number>) => void) {
  const { document } = globalThis as any;
  let shown: TouchControls = { buttons: [], directions: {}, diagonals: false, stick: null };
  /** Fingers that are down, with the element that each began on. */
  const fingers = new Map<number, any>();

  const isIn = (element: any, { clientX, clientY }: any) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return clientX >= left && clientX < right && clientY >= top && clientY < bottom;
  };
  const keysAt = (element: any, event: any): string[] => {
    if (element !== cross) return isIn(element, event) ? [element.dataset.key] : [];
    const { left, top, width, height } = cross.getBoundingClientRect();
    return crossKeys(shown, (event.clientX - left) / width * 2 - 1, (event.clientY - top) / height * 2 - 1);
  };
  /** Light up what is held. */
  const held = new Map<number, readonly string[]>();
  const paint = () => {
    const keys = new Set([...held.values()].flat());
    for (const button of root.querySelectorAll("button")) button.classList.toggle("held", keys.has(button.dataset.key));
  };
  const set = (id: number, keys: readonly string[]) => {
    if (keys.length) held.set(id, keys);
    else held.delete(id);
    hold(`finger ${id}`, keys);
    paint();
  };

  const makeButton = (key: string, label: string) => {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1; // The keyboard has its keys
    button.dataset.key = key;
    button.setAttribute("aria-label", label);
    return button;
  };

  /** The finger on the stick, and where the stick stands: where it came down, until it slid away. */
  let thumb: { id: number; from: Point } | null = null;
  const placeOf = ({ clientX, clientY }: any): Point => {
    const { left, top } = stick.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };
  const moveStick = (event: any) => {
    const { x, y } = shown.stick!;
    const { from } = thumb!;
    const at = placeOf(event);
    // Along an axis that the game does not read it does not move, or a part of the push would be lost on it
    const { base, push: pushed } = stickPush(from, { x: x === null ? from.x : at.x, y: y === null ? from.y : at.y }, stick.firstElementChild.offsetWidth / 2);
    thumb!.from = base;
    for (const [name, value] of Object.entries({ x: `${base.x}px`, y: `${base.y}px`, right: pushed.x, down: pushed.y })) stick.style.setProperty(`--${name}`, value);
    push({ ...(x !== null && { [x]: pushed.x }), ...(y !== null && { [y]: pushed.y }) });
  };
  const releaseStick = () => {
    if (!thumb) return;
    thumb = null;
    stick.removeAttribute("style"); // back to its place
    push({});
  };

  root.addEventListener("pointerdown", (event: any) => {
    if (stick.contains(event.target)) {
      event.preventDefault();
      if (thumb) return; // A second finger on it does nothing
      root.setPointerCapture(event.pointerId);
      thumb = { id: event.pointerId, from: placeOf(event) };
      hold(`finger ${event.pointerId}`, []); // Sound may start now
      moveStick(event);
      return;
    }
    const element = cross.contains(event.target) ? cross : event.target.closest?.("button");
    if (!element) return;
    // Without this, a browser also makes a mouse of the finger, and the game would see it move and click there
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, element);
    set(event.pointerId, keysAt(element, event));
  });
  root.addEventListener("pointermove", (event: any) => {
    if (event.pointerId === thumb?.id) return moveStick(event);
    const element = fingers.get(event.pointerId);
    if (!element) return;
    const keys = keysAt(element, event);
    set(event.pointerId, keys);
    // A button that a finger has left stays released. On the cross, a thumb often slides out and back
    if (!keys.length && element !== cross) fingers.delete(event.pointerId);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) root.addEventListener(type, (event: any) => {
    if (event.pointerId === thumb?.id) releaseStick();
    if (fingers.delete(event.pointerId)) set(event.pointerId, []);
  });
  // From a screen reader or another tool without a finger
  root.addEventListener("click", ({ detail, target }: any) => {
    const key = target.closest?.("button")?.dataset.key;
    if (detail !== 0 || !key) return;
    hold("click", [key]);
    hold("click", []);
  });
  for (const type of ["contextmenu", "mousedown"]) root.addEventListener(type, (event: any) => event.preventDefault());

  return {
    /** Show these from now on. Most frames say the same again. */
    show(next: TouchControls): void {
      if (next === shown) return;
      const layout = ({ buttons, directions, stick }: TouchControls) => JSON.stringify([buttons.map(({ key }) => key), directions, stick]);
      if (layout(next) !== layout(shown)) {
        this.release();
        cross.replaceChildren(...SIDES.filter((side) => next.directions[side] !== undefined).map((side) => {
          const button = makeButton(next.directions[side]!, side);
          button.className = side;
          return button;
        }));
        const { left, right, up, down } = next.directions;
        cross.dataset.axes = `${left ?? right ? "x" : ""}${up ?? down ? "y" : ""}`;
        buttons.replaceChildren(...next.buttons.map(({ key, label }) => makeButton(key, label)));
        cross.hidden = !cross.childElementCount;
        stick.hidden = !next.stick;
        buttons.hidden = !next.buttons.length;
        // In columns of at most five where they stand beside the picture
        buttons.style.setProperty("--columns", Math.ceil(next.buttons.length / 5));
      }
      next.buttons.forEach(({ label, lit }, i) => {
        const button = buttons.children[i];
        button.classList.toggle("lit", lit);
        if (button.textContent !== label) button.textContent = label;
        button.setAttribute("aria-label", label);
      });
      shown = next;
    },
    /** Forget all fingers, for a page that will not hear about them. */
    release(): void {
      releaseStick();
      for (const id of fingers.keys()) set(id, []);
      fingers.clear();
    },
  };
}
