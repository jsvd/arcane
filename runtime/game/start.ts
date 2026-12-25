/** What a command or an address gave the game to start with: texts by name, and the names that the game asked for. */
type Given = { given: Readonly<Record<string, string>>; known: string[] };
type Value = number | string | boolean;
/** The types of the defaults, not the defaults themselves: `{ level: 1 }` is a `number`. */
type Widened<T> = { [Name in keyof T]: T[Name] extends number ? number : T[Name] extends boolean ? boolean : string };

function read<T extends Value>(name: string, text: string, standard: T): Value {
  if (typeof standard === "string") return text;
  if (typeof standard === "number" && text.trim() !== "" && Number.isFinite(Number(text))) return Number(text);
  if (typeof standard === "boolean" && (text === "true" || text === "false")) return text === "true";
  throw new Error(`The start option ${name}=${text} has to be ${typeof standard === "number" ? "a number" : "true or false"}, such as ${name}=${standard}`);
}

/**
 * With what the game starts, for whoever makes and tests it: a level, a seed, a mode. A player gets the defaults.
 *
 * `arcane dev --set level=3` gives other values, and so do `arcane call`, `describe` and `inspect`. A browser build with
 * `--debug` takes them from its address: `?level=3`. The type of a default says what is allowed. Names that no
 * part of the game asks for are refused, so a typo does not start the wrong level. In tests all are the defaults.
 *
 * @example
 * const { level, seed } = startOptions({ level: 1, seed: 42 });
 * let world = createWorld(game, { seed, options: { level } });
 */
export function startOptions<T extends Readonly<Record<string, Value>>>(defaults: T): Widened<T> {
  const start = (globalThis as { __arcaneStart?: Given }).__arcaneStart;
  const values = Object.entries(defaults).map(([name, standard]) => {
    start?.known.push(name);
    return [name, start && Object.hasOwn(start.given, name) ? read(name, start.given[name], standard) : standard];
  });
  return Object.fromEntries(values) as Widened<T>;
}
