/**
 * Plays with nothing but keys, as a person would: looks at the state, and holds arrows until the cat is there.
 *
 * `press` gets the keys of one tick. So the same way through a level can be played through the window in a test, or
 * straight on the rules for `evidence.ts`.
 */
import { T } from "./config.ts";
import { landingOf } from "./jump.ts";
import type { Point } from "./level.ts";
import type { Guard, State } from "./state.ts";

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const angle = (i * Math.PI) / 4;
  const right = Math.round(Math.cos(angle)), down = Math.round(Math.sin(angle));
  const x = right + down, y = down - right, length = Math.sqrt(x * x + y * y);
  const keys = [...(right > 0 ? ["ArrowRight"] : right < 0 ? ["ArrowLeft"] : []), ...(down > 0 ? ["ArrowDown"] : down < 0 ? ["ArrowUp"] : [])];
  return { dx: x / length, dy: y / length, keys };
});
type Way = (typeof EIGHT)[number];

/** The arrows that lead nearest to a place. */
export function keysTowards(from: Point, to: Point): readonly string[] {
  const x = to.x - from.x, y = to.y - from.y;
  return EIGHT.reduce((a, b) => (b.dx * x + b.dy * y > a.dx * x + a.dy * y ? b : a)).keys;
}

export type Pilot = Readonly<{
  /** Holds keys until something is so. Fails if it is not after `most` ticks. */
  hold(keys: readonly string[], until: (state: State) => boolean, most?: number): void;
  /** Walks to a place in tiles, such as 1.5, 7.5 for the middle of the tile 1, 7. It does not look for a way around things. */
  walkTo(column: number, row: number, how?: "walk" | "sneak"): void;
  /** Turns to a direction by a short step, if it has to, and jumps to the height `z`. Fails if that is not where the jump leads. */
  jumpTo(keys: readonly string[], z: number): void;
  /** Everything that was pressed, as steps for `play_frames` and tools/look.ts. */
  steps(): readonly Readonly<{ frames: number; keys: readonly string[] }>[];
}>;

export function createPilot(state: () => State, press: (keys: readonly string[]) => void): Pilot {
  const pressed: { frames: number; keys: readonly string[] }[] = [];
  const tick = (keys: readonly string[]): void => {
    press(keys);
    const before = pressed.at(-1);
    if (before && before.keys.join() === keys.join()) before.frames++;
    else pressed.push({ frames: 1, keys });
  };
  return {
    steps: () => pressed,
    jumpTo(keys, z) {
      const shown = (): number | undefined => landingOf(state())?.z;
      for (let i = 0; i < 60 && shown() !== z; i++) tick(keys);
      if (shown() !== z) throw new Error(`No jump leads to ${z} from ${JSON.stringify(state().cat)}, but to ${shown()}`);
      tick(["Space"]);
      for (let i = 0; i < 90 && state().cat.jump; i++) tick([]);
      if (state().cat.z !== z) throw new Error(`The cat is at ${state().cat.z} and not at ${z}`);
    },
    hold(keys, until, most = 1800) {
      for (let i = 0; i < most; i++) {
        if (until(state())) return;
        tick(keys);
      }
      throw new Error(`Nothing came of holding [${keys.join(", ")}] for ${most} ticks: ${JSON.stringify(state())}`);
    },
    walkTo(column, row, how = "walk") {
      const x = column * T, y = row * T;
      let way: Way | null = null;
      for (let i = 0; i < 1200; i++) {
        const { cat, phase, clock } = state();
        const wayX = x - cat.x, wayY = y - cat.y;
        if (Math.sqrt(wayX * wayX + wayY * wayY) < 5) return;
        if (phase === "won") return;
        if (phase === "caught") throw new Error(`The cat was caught on the way to ${column}, ${row}, at tick ${clock}`);
        // A person holds one direction until another leads straight there.
        const ahead = ({ dx, dy }: Way): number => dx * wayX + dy * wayY;
        const straight = EIGHT.find((one) => ahead(one) > 0 && Math.abs(one.dx * wayY - one.dy * wayX) < 2.5);
        const best = EIGHT.reduce((a, b) => (ahead(b) > ahead(a) ? b : a));
        way = straight ?? (way && ahead(way) > 0 ? way : best);
        tick(how === "sneak" ? [...way.keys, "Shift"] : way.keys);
      }
      throw new Error(`The cat never came to ${column}, ${row}. It is at ${state().cat.x / T}, ${state().cat.y / T}`);
    },
  };
}

const down = (vase: number) => ({ vases }: State): boolean => vases[vase].phase !== "stands";
const asleep = ({ cat }: State): boolean => cat.asleep;
const goesOn = (stop: number) => ({ guards: [guard] }: State): boolean => guard.stop === stop && guard.gaze.length === 0 && guard.doing === "round";

/** One good way through the first room: the near vase, a nap while he looks at the pieces, and the far one from behind the stone. */
export function robFirstRoom(pilot: Pilot): void {
  pilot.hold([], goesOn(3));
  pilot.walkTo(2, 8.5);
  pilot.walkTo(4.5, 8.7);
  pilot.walkTo(4.5, 7.5);
  pilot.walkTo(6.2, 8.1);
  pilot.walkTo(6.85, 8.5);
  pilot.hold(["e"], down(1), 300);
  pilot.walkTo(4.5, 7.5);
  pilot.walkTo(4.5, 8.7);
  pilot.walkTo(2, 8.5);
  pilot.walkTo(1.5, 8.5);
  pilot.hold([], asleep, 60);
  pilot.hold([], ({ guards: [guard] }) => guard.doing !== "round", 200);
  pilot.hold([], goesOn(3));
  pilot.walkTo(2.2, 6.5);
  pilot.walkTo(4.5, 6.5);
  pilot.walkTo(5.5, 5.5);
  pilot.hold([], (state) => goesOn(4)(state) && state.guards[0].y > 2.8 * T);
  pilot.walkTo(5.5, 3);
  pilot.walkTo(7.6, 2.8);
  pilot.walkTo(7.93, 3.5);
  pilot.hold(["e"], down(0), 300);
  pilot.walkTo(7.4, 3.2);
  pilot.walkTo(5.4, 3.2);
  pilot.walkTo(4.5, 5);
  pilot.walkTo(2.2, 6.5);
  pilot.walkTo(1.5, 8.5);
}

/** Keys that lead along the grid. */
const NORTH = ["ArrowRight", "ArrowUp"], EAST = ["ArrowRight", "ArrowDown"], SOUTH = ["ArrowLeft", "ArrowDown"], WEST = ["ArrowLeft", "ArrowUp"];

/** From the floor to the top of the shelves. */
export function climbTheShelves(pilot: Pilot): void {
  pilot.walkTo(2.6, 3.2);
  pilot.jumpTo(NORTH, 24);
  pilot.jumpTo(NORTH, 72);
  pilot.jumpTo(EAST, 120);
}

/** One good way through the second room: the crash of one vase calls the guard away from the other. The third stands behind his back. */
export function robTheShelves(pilot: Pilot): void {
  pilot.walkTo(3.2, 4.75);
  pilot.hold(["e"], down(0), 300);
  climbTheShelves(pilot);
  pilot.walkTo(8.3, 1.4);
  pilot.jumpTo(EAST, 72);
  pilot.hold(["e"], down(1), 600);
  leaveTheShelves(pilot);
  pilot.walkTo(2.3, 7);
  pilot.walkTo(1.5, 8.5);
  pushTheLast(pilot);
}

/** Along the shelves to the stool, and down. */
function leaveTheShelves(pilot: Pilot, how: "walk" | "sneak" = "walk"): void {
  pilot.jumpTo(WEST, 120);
  pilot.walkTo(3.7, 1.4, how);
  pilot.jumpTo(WEST, 72);
  pilot.walkTo(2.6, 1.4, how);
  pilot.jumpTo(SOUTH, 24);
  pilot.jumpTo(SOUTH, 0);
}

/** From bed along the wall in front, when he is back at his post, and home before he has come. */
function pushTheLast(pilot: Pilot): void {
  pilot.hold([], asleep, 60);
  pilot.hold([], ({ guards: [guard] }) => guard.doing === "round" && guard.dy === -1 && guard.x === 9.5 * T, 1500);
  pilot.walkTo(7.85, 8.5);
  pilot.hold(["e"], down(2), 300);
  pilot.walkTo(1.5, 8.5);
}

/** Another way through it: over the shelves first, and a meow from up there. He looks for the cat below, and it walks on over his head. */
export function callFromTheShelf(pilot: Pilot): void {
  pilot.walkTo(2.3, 7);
  climbTheShelves(pilot);
  pilot.walkTo(4.2, 1.4);
  pilot.hold(["m"], ({ cat }) => cat.voice > 0, 2);
  pilot.hold([], ({ guards: [guard] }) => guard.doing === "search" && guard.x < 7 * T, 600);
  pilot.walkTo(8.3, 1.4, "sneak");
  pilot.jumpTo(EAST, 72);
  pilot.hold(["e"], down(1), 600);
  leaveTheShelves(pilot, "sneak");
  pilot.walkTo(3.2, 4.75);
  pilot.hold(["e"], down(0), 300);
  pilot.walkTo(2.3, 7);
  pilot.walkTo(1.5, 8.5);
  pushTheLast(pilot);
}

/** Three times around the shelves: the lamp calls the guard to the lower end, and the cat goes around the upper one. */
export function switchOffTheLight(pilot: Pilot): void {
  const calm = ({ guards: [guard] }: State): boolean => guard.doing === "round" && guard.gaze.length === 0;
  const aroundTheTop = (): void => { pilot.walkTo(5.4, 7); pilot.walkTo(5.4, 1.6); };
  const lightsOff = (): void => {
    pilot.walkTo(6, 7.5, "sneak");
    pilot.hold(["e"], ({ lights: [on] }) => !on, 60);
    aroundTheTop();
    pilot.hold([], ({ guards: [guard] }) => guard.doing === "search" && guard.path.length < 2, 900);
  };
  const back = (): void => { pilot.walkTo(8, 1.5); pilot.walkTo(5.4, 1.6); };
  pilot.walkTo(5.2, 8.3);
  lightsOff();
  pilot.walkTo(10.3, 1.6);
  pilot.walkTo(10.85, 2.15);
  pilot.hold(["e"], down(0), 300);
  back();
  pilot.walkTo(5.4, 7);
  pilot.hold([], calm, 1200);
  lightsOff();
  pilot.walkTo(9.6, 1.6);
  pilot.walkTo(9.85, 4.1);
  pilot.hold(["e"], down(2), 300);
  pilot.walkTo(9.6, 1.6);
  back();
  pilot.walkTo(5.4, 7);
  pilot.hold([], calm, 1200);
  lightsOff();
  pilot.walkTo(12.4, 1.6);
  pilot.walkTo(12.4, 6);
  pilot.walkTo(11.6, 6.85);
  pilot.hold(["e"], down(1), 300);
  pilot.walkTo(12.4, 6);
  pilot.walkTo(12.4, 1.6);
  back();
  pilot.walkTo(4.8, 7.5);
  pilot.walkTo(1.5, 8.5);
}

/** The bad way: straight into the light. */
export function walkIntoTheLight(pilot: Pilot): void {
  pilot.hold([], goesOn(1));
  pilot.walkTo(2.2, 6.6);
  pilot.hold(["ArrowRight", "ArrowDown"], ({ cat, phase }) => cat.x > 3.4 * T || phase === "caught", 200);
  pilot.hold([], ({ phase }) => phase === "caught", 600);
}

/** Meows from the bench, and is back in bed when the guard comes to look. */
export function callTheGuard(pilot: Pilot): void {
  pilot.walkTo(2.5, 7.5, "sneak");
  pilot.hold(["m"], ({ cat }) => cat.voice > 0, 2);
  pilot.walkTo(1.5, 8.5);
  pilot.hold([], ({ cat }) => cat.asleep, 60);
  pilot.hold([], ({ guards: [guard] }) => guard.doing === "search", 200);
  pilot.hold([], ({ guards: [guard] }) => guard.doing === "round", 900);
}

/** The good way through the hall with two guards: behind the back of one to a vase, and up on the island before anybody comes. */
export function restOnTheIsland(pilot: Pilot): void {
  const upLeft = (): void => { pilot.walkTo(4.06, 5.9); pilot.jumpTo(NORTH, 24); pilot.jumpTo(EAST, 72); pilot.jumpTo(EAST, 120); };
  const upRight = (): void => { pilot.walkTo(9.94, 5.9); pilot.jumpTo(NORTH, 24); pilot.jumpTo(WEST, 72); pilot.jumpTo(WEST, 120); };
  const downLeft = (): void => { pilot.walkTo(5.95, 4.9); pilot.jumpTo(WEST, 72); pilot.walkTo(4.75, 4.9); pilot.jumpTo(WEST, 24); pilot.jumpTo(WEST, 0); };
  const downRight = (): void => { pilot.walkTo(8.05, 4.9); pilot.jumpTo(EAST, 72); pilot.walkTo(9.25, 4.9); pilot.jumpTo(EAST, 24); pilot.jumpTo(EAST, 0); };
  /** Waits until both are on their rounds and in one of these parts of the hall, in tiles. */
  type Part = readonly [x0: number, y0: number, x1: number, y1: number];
  const wait = (...parts: readonly Part[]): void => pilot.hold([], ({ guards }) => guards.every(({ doing, x, y }) =>
    doing === "round" && parts.some(([x0, y0, x1, y1]) => x >= x0 * T && x <= x1 * T && y >= y0 * T && y <= y1 * T)), 3600);

  pilot.walkTo(1.5, 6);
  upLeft();
  // The vase in front: one has just gone by below, the other is on his way behind.
  wait([2, 6, 9.7, 8], [2, 2, 8.6, 6]);
  downRight();
  pilot.walkTo(9, 7);
  pilot.walkTo(8.72, 8.3);
  pilot.hold(["e"], down(1), 300);
  upRight();
  // The one in the back, the same from the other side.
  wait([6, 2, 12, 6], [5.5, 6, 12, 8]);
  downLeft();
  pilot.walkTo(3.6, 3.4);
  pilot.walkTo(4.8, 1.85);
  pilot.hold(["e"], down(0), 300);
  pilot.walkTo(3.6, 3.4);
  upLeft();
  // Home behind the one who goes up on the left, while the other comes down on the right.
  wait([2, 2, 8, 4.8], [8, 2, 12, 5.5]);
  downLeft();
  pilot.walkTo(2.4, 7);
  pilot.walkTo(1.5, 8.5);
}

/** The good way past the dog: sneak over its blanket's edge, take the high road, and push the vase beside it away from its ears. */
export function letTheDogSleep(pilot: Pilot): void {
  type Test = (x: number, y: number, dx: number, dy: number) => boolean;
  const wait = (first: Test, second: Test = () => true): void => pilot.hold([], ({ guards }) =>
    guards.every(({ doing, x, y, dx, dy }, i) => doing === "round" && [first, second][i](x / T, y / T, dx, dy)), 3600);
  const upTheSteps = (): void => { pilot.walkTo(8.6, 3.5); pilot.jumpTo(NORTH, 24); pilot.jumpTo(NORTH, 72); pilot.jumpTo(EAST, 120); };
  const downTheSteps = (): void => { pilot.jumpTo(WEST, 72); pilot.walkTo(8.5, 1.4); pilot.jumpTo(SOUTH, 24); pilot.jumpTo(SOUTH, 0); };
  // First the vase of this room, while its guard goes down on the right. He comes up in the middle, and the cat goes home on the left, behind the stone.
  wait((x, y, _dx, dy) => x > 5 && y > 3 && y < 5 && dy > 0.9);
  pilot.walkTo(1.35, 7.5);
  pilot.walkTo(1.35, 3);
  pilot.walkTo(2.82, 1.65);
  pilot.hold(["e"], down(0), 300);
  pilot.walkTo(1.35, 3);
  pilot.hold([], ({ guards: [guard] }) => guard.doing === "search" && guard.dy < -0.9 && guard.y < 6.5 * T, 600);
  pilot.walkTo(1.35, 7.5);
  pilot.walkTo(1.5, 8.5);
  pilot.hold([], asleep, 60);
  // Then into the other one, when he goes up on the left, and his colleague does the same over there.
  wait((x, y, _dx, dy) => x < 3 && y < 7.2 && dy < -0.9, (x, y, dx, dy) => (x < 10.3 && y < 5.5 && dy < -0.9) || (y < 4 && dx > 0.9 && x < 11));
  pilot.walkTo(4, 7.8);
  pilot.walkTo(5.8, 6);
  pilot.walkTo(6.3, 5.6, "sneak");
  wait(() => true, (x, _y, dx, dy) => (x > 10.3 && dx > 0.9) || (x > 11 && dy > 0.9));
  pilot.walkTo(8.6, 5.6, "sneak");
  pilot.walkTo(9, 4.4, "sneak");
  upTheSteps();
  pilot.walkTo(11.4, 1.4);
  pilot.jumpTo(EAST, 72);
  pilot.hold(["e"], down(1), 600);
  pilot.jumpTo(WEST, 120);
  // Down from the shelf behind the back of the guard here, and one vase later up again.
  pilot.walkTo(9.5, 1.4);
  wait((x) => x < 6, (x, _y, dx) => dx > 0.9 && x > 9.8);
  downTheSteps();
  pilot.walkTo(9, 4.4, "sneak");
  pilot.walkTo(8.5, 5.9, "sneak");
  pilot.hold(["e"], down(2), 300);
  pilot.walkTo(9, 4.4);
  upTheSteps();
  pilot.walkTo(9.5, 1.4);
  // Home past the dog, and behind the other guard.
  wait((x) => x < 6, (x, _y, dx) => dx > 0.9 && x > 9.8);
  downTheSteps();
  pilot.walkTo(9, 4.4, "sneak");
  pilot.walkTo(8.4, 5.6, "sneak");
  pilot.walkTo(7, 5.6, "sneak");
  wait((x, y, dx, dy) => (x < 3 && dy < -0.9) || (y < 4 && dx > 0.9));
  pilot.walkTo(5.8, 6);
  pilot.walkTo(4, 7.8);
  pilot.walkTo(1.5, 8.5);
}

/** Not a good way: a meow beside the blanket. The dog comes along to the cat's bed and barks there. */
export function wakeTheDog(pilot: Pilot): void {
  pilot.hold([], ({ guards: [guard] }) => guard.dy > 0.9, 2000);
  pilot.walkTo(4, 7.8);
  pilot.walkTo(5.8, 6);
  pilot.hold(["m"], ({ cat }) => cat.voice > 0, 2);
  pilot.hold([], ({ dogs: [dog] }) => dog.doing === "plays", 200);
  pilot.walkTo(4, 7.8);
  pilot.hold([], ({ phase, dogs: [dog] }) => phase === "caught" || dog.barks < 3, 900);
}

/** All ways that win a level, the first of each as a good player who knows it. `levels.test.ts` plays every one, and `measure.ts` takes their time. */
export const WAYS: Readonly<Record<string, readonly ((pilot: Pilot) => void)[]>> = {
  "first-vase": [robFirstRoom],
  shelves: [robTheShelves, callFromTheShelf],
  "lights-out": [switchOffTheLight],
  "two-guards": [restOnTheIsland],
  "sleeping-dog": [letTheDogSleep],
};

/** The same way, played by somebody who thinks for so long before every step. `think` is asked each time. */
export function slowly(way: (pilot: Pilot) => void, think: () => number): (pilot: Pilot) => void {
  return (pilot) => {
    const pause = (): void => { let n = 0; const ticks = think(); pilot.hold([], () => n++ >= ticks); };
    way({
      ...pilot,
      walkTo: (...where) => { pause(); pilot.walkTo(...where); },
      jumpTo: (...where) => { pause(); pilot.jumpTo(...where); },
      hold: (...what) => { pause(); pilot.hold(...what); },
    });
  };
}
