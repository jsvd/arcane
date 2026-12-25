/** Plays the whole window with fingers, as `pilot.ts` does with keys: for tests, and for `tools/night.ts`, which does the same in a browser. */
import { playFrame } from "../../../runtime/testing/index.ts";
import { menuLayout, touchLayout } from "./layout.ts";
import type { Page, Size } from "./layout.ts";
import { itemsOf } from "./menu.ts";
import type { Item } from "./menu.ts";
import { currentProgress, currentShell, currentWorld } from "./visual.ts";

export type Touch = Readonly<{ id: number; x: number; y: number }>;

/** Which way the arrows in this list lead on the screen, with length 1. */
export function wayOf(keys: readonly string[]): { right: number; down: number } {
  const is = (key: string): number => (keys.includes(key) ? 1 : 0);
  const right = is("ArrowRight") - is("ArrowLeft"), down = is("ArrowDown") - is("ArrowUp"), long = Math.hypot(right, down) || 1;
  return { right: right / long, down: down / long };
}
/** Sneaking is a gentle push. */
export const GENTLY = 0.5;

/** What the page in the window offers now. */
export const itemsNow = (): readonly Item[] =>
  itemsOf(currentShell(), { progress: currentProgress(), level: currentWorld().state.level, playing: currentShell().page === "pause" });

/** `watch` gets the fingers of each frame, before it runs. `dt` is how long a frame takes, in seconds. */
export function createThumbs(size: Size, scale: number, { watch = () => {}, dt = 1 / 60 }: { watch?: (touches: readonly Touch[]) => void; dt?: number } = {}) {
  const { stick, buttons } = touchLayout(size);
  /** On whole pixels, as a browser gives them. */
  const frame = (...fingers: readonly Touch[]): void => {
    const touches = fingers.map(({ id, x, y }) => ({ id, x: Math.round(x), y: Math.round(y) }));
    watch(touches);
    playFrame({ viewport: { ...size, scale }, touches, dt });
  };
  return {
    frame,
    /** For a pilot: the thumb on the stick is finger 1, and those on the buttons are others. */
    press(keys: readonly string[]): void {
      const { right, down } = wayOf(keys), push = stick.r * (keys.includes("Shift") ? GENTLY : 1);
      const on = ([["Space", buttons.jump, 2], ["e", buttons.paw, 3], ["m", buttons.meow, 4]] as const).filter(([key]) => keys.includes(key));
      frame({ id: 1, x: stick.x + right * push, y: stick.y + down * push }, ...on.map(([, { x, y }, id]) => ({ id, x, y })));
    },
    /** Taps the middle of an item, as `menuLayout` places it. */
    tapOn(id: string): void {
      const items = itemsNow();
      const { x, y, w, h } = menuLayout(currentShell().page as Page, items.length, size).items[items.findIndex((item) => item.id === id)];
      frame({ id: 9, x: x + w / 2, y: y + h / 2 });
      frame();
    },
    waitFor(page: string): void {
      for (let i = 0; i < 300 && currentShell().page !== page; i++) frame();
      if (currentShell().page !== page) throw new Error(`The page is "${currentShell().page}" and not "${page}"`);
    },
  };
}
