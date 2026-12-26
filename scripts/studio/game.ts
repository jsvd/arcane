/** What the studio has to know about a game. One adapter for each game, loaded once for each version of its rules. */
import type { ActionOf, EventOf, StateOf } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";

export type Point = Readonly<{ x: number; y: number }>;
/** Where a thing is drawn. `r`: how far it reaches, in the same unit. */
export type Place = Point & Readonly<{ r?: number; screenSpace?: boolean }>;
/** What the code of a game did in a frame: it played these actions, or it went on from another world. */
export type Played<Action> = Readonly<{ actions: readonly Action[] } | { jumped: World<unknown> }>;

/** Something in the picture that a person can point at. */
export type Thing = Readonly<{
  /** Stays the same while the game goes on, and as long as the rules keep the name. A note is anchored to it. */
  id: string;
  name: string;
  /** Its state in plain words. */
  words: readonly string[];
  /** Where all of its state is, so that `explain` can say what changed it. What people care about most comes first. None for a mere place. */
  fields: readonly string[];
}>;

type RecorderStart = Readonly<{ seed: number; options?: any } | { world: World<any> }>;

type Shape<Game, State, Action, Event> = Readonly<{
  title: string;
  /** What a new player has to know. */
  goal: string;
  /** How the game ended, or null while it goes on. */
  over(state: State): string | null;
  game: Game;
  /** The thing with this ID, or null if the state has none. */
  thing(state: State, id: string): Thing | null;
  /** IDs of the things that have a name of their own. */
  things(state: State): readonly string[];
  /** What is drawn at a point of the world, or null. `screen` is the same point in the picture. */
  pick(state: State, point: Point, screen: Point): string | null;
  /** Where a thing is drawn. Null: nobody knows. */
  placeOf(state: State, id: string): Place | null;
  /** What a tap on a thing does while the game is played, or null. */
  tap(state: State, id: string): Action | null;
  /** Actions that a tap does not reach. */
  buttons(state: State): readonly Action[];
  /** How the page starts. Default: with the seed 1. */
  start?: RecorderStart;
  /**
   * Run one frame of the game's own code from this world: it draws, and its keys may play. Without it, the page draws the
   * state, and only its buttons play.
   */
  frame?(world: World<State>): Played<Action> | null;
  /** `isLit`: with the light of the game. It is slow without a graphics card. */
  draw(state: State, marked: string | null, isLit: boolean): void;
  /** What the picture has to show, in pixels of the world. Without it, the game moves the camera. */
  bounds?: Readonly<{ left: number; top: number; right: number; bottom: number }>;
  /** The least room that the picture is made for. Default: any. */
  minViewport?: Readonly<{ width: number; height: number }>;
  background: Readonly<{ r: number; g: number; b: number }>;
  say: Readonly<{
    /** As an order: "Take the shield". */
    action(action: Action): string;
    /** What an action does, for someone who does not know the game. */
    about?(action: Action): string;
    /** As a sentence: "The guard loses 2 HP". */
    event(event: Event): string;
    /** What happened to a field, after the name of its thing: "went from 6 to 4 HP". */
    change(field: string, from: unknown, to: unknown): string;
    /** How the game stands, in a few words. */
    state(state: State): string;
  }>;
}>;

/** The adapter of a game. */
export type StudioGameOf<G extends AnyGame> = Shape<G, StateOf<G>, ActionOf<G>, EventOf<G>>;
/** Any of them, for code that knows no game. */
export type StudioGame = Shape<AnyGame, any, any, any>;
