/** What the studio has to know about a game. One adapter for each game, loaded once for each version of its rules. */
import type { ActionOf, AnyGame, EventOf, StateOf } from "../../runtime/sim/index.ts";

export type Point = Readonly<{ x: number; y: number }>;

/** Something in the picture that a person can point at. */
export type Thing = Readonly<{
  /** Stays the same while the game goes on, and as long as the rules keep the name. A note is anchored to it. */
  id: string;
  name: string;
  /** Its state in plain words. */
  words: readonly string[];
  /** Where all of its state is, so that `explain` can say what changed it. What people care about most comes first. */
  fields: readonly string[];
}>;

export type StudioGame<G extends AnyGame = AnyGame> = Readonly<{
  title: string;
  game: G;
  /** The thing with this ID, or null if the state has none. */
  thing(state: StateOf<G>, id: string): Thing | null;
  /** IDs of the things that have a name of their own. */
  things(state: StateOf<G>): readonly string[];
  /** What is drawn at a point of the world, or null. */
  pick(state: StateOf<G>, point: Point): string | null;
  /** Where a thing is drawn. */
  placeOf(state: StateOf<G>, id: string): Point;
  /** What a tap on a thing does while the game is played, or null. */
  tap(state: StateOf<G>, id: string): ActionOf<G> | null;
  /** Actions that a tap does not reach. */
  buttons(state: StateOf<G>): readonly ActionOf<G>[];
  draw(state: StateOf<G>, marked: string | null): void;
  /** What the picture has to show, in pixels of the world. */
  bounds: Readonly<{ left: number; top: number; right: number; bottom: number }>;
  background: Readonly<{ r: number; g: number; b: number }>;
  say: Readonly<{
    /** As an order: "Take the shield". */
    action(action: ActionOf<G>): string;
    /** As a sentence: "The guard loses 2 HP". */
    event(event: EventOf<G>): string;
    /** What happened to a field, after the name of its thing: "went from 6 to 4 HP". */
    change(field: string, from: unknown, to: unknown): string;
    /** How the game stands, in a few words. */
    state(state: StateOf<G>): string;
  }>;
}>;
