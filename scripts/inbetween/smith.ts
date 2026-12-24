/** A smith who hits an anvil. The rules read the shapes of a sheet, so that sheets with other pixels can be compared. */
import { aabbOverlap } from "../../runtime/physics/index.ts";
import { placeSprite } from "../../runtime/rendering/index.ts";
import type { PackDefinition } from "../../runtime/rendering/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";

export const TICK_RATE = 60;
/** From the pivot of the smith, in pixels of the drawing. */
export const ANVIL = { x: 24, y: -9, w: 12, h: 9 };

type State = Readonly<{ action: "breathe" | "step" | "strike"; ticks: number; x: number; iron: number }>;

export function smithGame(sheet: PackDefinition) {
  const play = (name: State["action"]) => {
    const sprite = sheet.sprites[name];
    if (!("frames" in sprite) || !sprite.fps) throw new Error(`${name} is not an animation`);
    return { frames: sprite.frames.length, ticksPerFrame: TICK_RATE / sprite.fps };
  };
  const frameOf = ({ action, ticks }: State) => Math.floor(ticks / play(action).ticksPerFrame);
  const hammer = (state: State) => {
    const { frames } = play(state.action);
    const { shapes } = placeSprite(sheet, state.action, { x: state.x, y: 0, frame: frameOf(state) % frames });
    if (!("w" in shapes.hammer)) throw new Error("the hammer must be a box");
    return shapes.hammer;
  };
  const begin = (action: "step" | "strike") => ({
    available: (state: State) => state.action === "breathe" || "The smith is busy",
    run: (state: State): State => ({ ...state, action, ticks: 0 }),
  });
  return defineGame({
    id: "smith",
    revision: 1,
    tickRate: TICK_RATE,
    setup: (): State => ({ action: "breathe", ticks: 0, x: 0, iron: 10 }),
    actions: {
      strike: { description: "Hit the anvil", ...begin("strike") },
      step: { description: "Step forward by a pixel", ...begin("step") },
    },
    events: { struck: { iron: "number" } },
    systems: [{
      id: "animate",
      run: (state: State, ctx): State => {
        const next = { ...state, ticks: state.ticks + 1 };
        // The hit is the tick in which the hammer first touches the anvil.
        if (next.action === "strike" && aabbOverlap(hammer(next), ANVIL) && !aabbOverlap(hammer(state), ANVIL)) {
          ctx.emit("struck", { iron: next.iron - 1 });
          return { ...next, iron: next.iron - 1 };
        }
        const { frames, ticksPerFrame } = play(next.action);
        if (next.action === "breathe" || next.ticks < frames * ticksPerFrame) return next;
        return { ...next, action: "breathe", ticks: 0, x: next.x + (next.action === "step" ? 1 : 0) };
      },
    }],
  });
}
