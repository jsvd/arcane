/**
 * The scene of docs/audits/lighting-elevation.md: a torch over a balcony and someone walking below.
 *
 * ```
 *   y runs down, x to the right. z of the ground is 0, of the balcony 192.
 *   +--------------------------+  walls on the north and west edge, 288 high
 *   |  balcony   [opening]     |  y 0 to 136, only in "opening" with a hole
 *   |  - - - torch - - - - - ->|  y 112, 80 above the balcony
 *   +--------------------------+  the edge of the balcony. Light falls past it
 *   |  hero, from under the    |
 *   |  balcony to the front    |
 *   |     ================     |  y 246 to 250, only in "wall". 4 thick, 112 high
 *   +--------------------------+  y 320
 * ```
 *
 * It is an ordinary game on `step`. No light is part of it: `seen` comes from a line of sight.
 */
import { createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { checkLine } from "../../runtime/spatial/index.ts";
import type { Point3, Volume } from "../../runtime/spatial/index.ts";

export const VARIANTS = ["closed", "opening", "wall"] as const;
/** `tuning` is another layout. Settings were chosen on it, so that they do not fit the scene by design. */
export type Variant = typeof VARIANTS[number] | "tuning";

/** Top of the upper floor, and the height at which a point counts as part of the upper storey. */
export const FLOOR = 192;
export const STOREY = 176;

const box = (id: string, x0: number, y0: number, x1: number, y1: number, bottom: number, top: number, hole?: Volume["area"]): Volume =>
  ({ id, area: { x0, y0, x1, y1 }, bottom, top, ...hole && { holes: [hole] } });

const ROOM = [
  box("ground", 0, 0, 320, 320, -16, 0),
  box("north-wall", -16, -16, 320, 0, -16, 288),
  box("west-wall", -16, 0, 0, 320, -16, 288),
];
/** The opening. Its edges lie on no multiple of 16, so that no probe grid is favored. */
export const OPENING = { x0: 136, y0: 56, x1: 184, y1: 104 };
export const THIN_WALL = box("thin-wall", 72, 246, 248, 250, 0, 112);

/** The fixed parts. */
export function solidsOf(variant: Variant): Volume[] {
  if (variant === "tuning") {
    return [
      ...ROOM,
      box("balcony", 0, 0, 150, 200, STOREY, FLOOR, { x0: 40, y0: 90, x1: 100, y1: 130 }),
      box("thin-wall", 210, 60, 214, 260, 0, 96),
    ];
  }
  return [
    ...ROOM,
    box("balcony", 0, 0, 320, 136, STOREY, FLOOR, variant === "opening" ? OPENING : undefined),
    ...variant === "wall" ? [THIN_WALL] : [],
  ];
}

export type Balcony = Readonly<{ variant: Variant; torch: Point3; hero: Readonly<{ x: number; y: number }>; seen: boolean }>;

export const heroVolume = ({ hero: { x, y } }: Balcony): Volume => box("hero", x - 14, y - 14, x + 14, y + 14, 0, 80);
/** Everything that stops light, and everything that stops sight. */
export const volumesOf = (state: Balcony): Volume[] => [...solidsOf(state.variant), heroVolume(state)];

const sight = (state: Balcony) =>
  checkLine(solidsOf(state.variant), state.torch, { ...state.hero, z: 40 }, "sight");

export const balcony = defineGame({
  id: "balcony-light",
  revision: 1,
  events: { spotted: {}, lost: {} },
  setup(_rng, options: { variant: Variant }): Balcony {
    const tuning = options.variant === "tuning";
    const state = {
      variant: options.variant, seen: false,
      torch: tuning ? { x: 120, y: 60, z: 260 } : { x: 84, y: 112, z: 272 },
      hero: tuning ? { x: 180, y: 120 } : { x: 100, y: 60 },
    };
    return { ...state, seen: !sight(state).blocker };
  },
  actions: {
    walk: {
      description: "Move the one below",
      args: { dx: "int", dy: "int" },
      run: (state, { dx, dy }): Balcony => ({ ...state, hero: { x: state.hero.x + dx, y: state.hero.y + dy } }),
    },
    carry: {
      description: "Move the torch along the balcony",
      args: { dx: "int" },
      run: (state, { dx }): Balcony => ({ ...state, torch: { ...state.torch, x: state.torch.x + dx } }),
    },
  },
  systems: [{
    id: "look",
    run(state, ctx): Balcony {
      const seen = !sight(state).blocker;
      if (seen !== state.seen) ctx.emit(seen ? "spotted" : "lost");
      return { ...state, seen };
    },
  }],
});

/** What moves in each frame after the first. The camera only moves in `pan`, one pixel for each frame. */
export const PHASES = { still: 8, walk: 8, torch: 16, pan: 8 } as const;
export type Phase = keyof typeof PHASES;

const actionsOf = (phase: Phase) => {
  if (phase === "walk") return [{ type: "walk", dx: 8, dy: 12 } as const];
  if (phase === "torch") return [{ type: "walk", dx: 4, dy: 4 } as const, { type: "carry", dx: 10 } as const];
  return [];
};

export type Shot = Readonly<{ phase: Phase; state: Balcony; pan: number }>;

/** Play the scene. `onWorld` sees every world, as a renderer would. */
export function play(variant: Variant, onWorld: (world: World<Balcony>, shot: Shot) => void = () => {}): Shot[] {
  let world = createWorld(balcony, { seed: 1, options: { variant } });
  let pan = 0;
  const shots: Shot[] = [{ phase: "still", state: world.state, pan }];
  onWorld(world, shots[0]);
  for (const phase of Object.keys(PHASES) as Phase[]) {
    for (let i = 0; i < PHASES[phase]; i++) {
      world = step(balcony, world, actionsOf(phase)).world;
      if (phase === "pan") pan++;
      shots.push({ phase, state: world.state, pan });
      onWorld(world, shots.at(-1)!);
    }
  }
  return shots;
}
