// Where rules are written. JavaScript does not tell where a function is, but error stacks do, with the
// lines of the TypeScript file in Node and in embedded V8. Columns differ between the two, so they are left out.
import { _ruleScope } from "./rule-scope.ts";

type Frame = Readonly<{ url: string; line: number }>;

/** Finds places in one game. Null means unknown. */
type Finder = Readonly<{
  /** Where the game is defined. */
  source: string | null;
  /** Where a rule starts. */
  of(rule: unknown): string | null;
  /** The innermost line of the game that is running now. */
  reading(): string | null;
}>;

const written = new WeakMap<object, unknown>();

// Say which function an engine wrapper stands for, so that tools show the text and line of that one.
export function _writtenAs<F extends object>(wrapper: F, rule: unknown): F {
  written.set(wrapper, rule);
  return wrapper;
}

// The function that the author wrote.
export function _written(rule: unknown): unknown {
  return written.get(rule as object) ?? rule;
}

// The key under which `defineGame` keeps where it was called. A symbol, so that a copy of the game keeps it.
export const _DEFINED_AT = Symbol("arcane.definedAt");

/** The frames of a stack that are in a file, innermost first. */
function framesOf(stack = ""): Frame[] {
  const frames = stack.matchAll(/(?:^|[\s(])((?:file:\/\/)?\/[^\s()]+?)(?:\?[^\s()]*?)?:(\d+):\d+\)?$/gm);
  return [...frames].map(([, url, line]) => ({ url, line: Number(line) }));
}

const OWN = framesOf(new Error().stack)[0]?.url;
const TRACKER = OWN?.replace(/source\.ts$/, "observe.ts");
const ENGINE = OWN?.replace(/sim\/[^/]*$/, "");
/** The folder of the game. `arcane` names it if the engine lies elsewhere. Otherwise it is the one that holds `runtime/`. */
const PROJECT = (globalThis as { __arcaneProject?: string }).__arcaneProject ?? ENGINE?.replace(/[^/]*\/$/, "");

// The place that called the function which calls this one.
export function _callerFrame(): Frame | undefined {
  return framesOf(new Error().stack)[2];
}

// Turns frames into places such as "src/rules.ts:40", relative to the project folder. A game outside of it gets
// them relative to the file that defines it.
export function _placesOf(game: object): Finder {
  const defined = (game as { [_DEFINED_AT]?: Frame })[_DEFINED_AT];
  const base = PROJECT !== undefined && defined?.url.startsWith(PROJECT) ? PROJECT : defined?.url;
  const show = (frame: Frame | undefined): string | null =>
    frame && base !== undefined ? `${relative(frame.url, base)}:${frame.line}` : null;
  // An engine helper is not part of the game, unless the game is part of the engine, as in its tests.
  const skipped = ({ url }: Frame): boolean => url === OWN || url === TRACKER ||
    (ENGINE !== undefined && url.startsWith(ENGINE) && !defined?.url.startsWith(ENGINE));
  return {
    source: show(defined),
    of: (rule) => show(locate(_written(rule))),
    reading: () => show(framesOf(new Error().stack).find((frame) => !skipped(frame))),
  };
}

/** The path from a folder, given with a slash at its end or as a file in it. */
function relative(url: string, base: string): string {
  const [to, from] = [url, base].map((path) =>
    (path.startsWith("file://") ? decodeURIComponent(path.slice("file://".length)) : path).split("/"));
  let shared = 0;
  while (shared < from.length - 1 && to[shared] === from[shared]) shared++;
  return [...from.slice(shared, -1).map(() => ".."), ...to.slice(shared)].join("/");
}

// Find a rule by calling it with an input that throws on first use. No state exists, so nothing can change
// and no tick passes. The place is the first line of the rule that uses an input. A rule that uses none has no place.
function locate(rule: unknown): Frame | undefined {
  if (typeof rule !== "function") return undefined;
  let stack: string | undefined;
  function trip(): never {
    stack ??= new Error().stack;
    throw new Error("This input only finds where a rule is");
  }
  const input = new Proxy({}, {
    get: trip, has: trip, set: trip, ownKeys: trip, getOwnPropertyDescriptor: trip, getPrototypeOf: trip, deleteProperty: trip,
  });
  const errors = Error as { stackTraceLimit?: number };
  const { stackTraceLimit } = errors;
  const nested = _ruleScope.active;
  errors.stackTraceLimit = Infinity;
  _ruleScope.active = true;
  try {
    rule(input, input, input);
  } catch (error) {
    stack ??= error instanceof Error ? error.stack : undefined;
  } finally {
    _ruleScope.active = nested;
    errors.stackTraceLimit = stackTraceLimit;
  }
  // From the inside out: this file, then the rule and what it called, then this file again.
  const frames = framesOf(stack);
  const rest = frames.slice(frames.findIndex(({ url }) => url !== OWN));
  return rest[rest.findIndex(({ url }) => url === OWN) - 1];
}
