import type { GameManifest } from "./manifest.ts";
import { _within } from "./observe.ts";
import { _show } from "./values.ts";

type Described = Omit<GameManifest, "problems" | "unknown">;
/** A path that a view is declared to read. */
type DeclaredRead = Readonly<{ by: string; path: string }>;
type Problem = GameManifest["problems"][number];
type Rule = Readonly<{ id: string; after: readonly string[] }>;

const list = (ids: readonly string[]): string => ids.map(_show).join(", ");

// Find what is probably a mistake. Only what the runs showed is compared, so an empty list proves nothing.
export function _problemsOf(
  game: Described, unresolved: readonly DeclaredRead[], sourceOf: (by: string) => string | null,
): GameManifest["problems"] {
  const problem = (kind: Problem["kind"], about: readonly string[], names: readonly string[], message: string): Problem =>
    ({ kind, message, about, at: about.map(sourceOf), names });
  const unordered = (kind: "system" | "reaction", rules: readonly Rule[], what: string): Problem[] =>
    pairsWithoutOrder(rules).flatMap(([a, b]) => {
      const paths = sharedPaths(game, `${kind}:${a}`, `${kind}:${b}`);
      if (paths.length === 0) return [];
      return [problem("undeclared-order", [`${kind}:${a}`, `${kind}:${b}`], paths, `${what} ${_show(a)} and ${_show(b)} ` +
        `both use ${paths.join(", ")}, but no "after" says which runs first. Their IDs decide, so a rename can change the game`)];
    });

  const problems = [
    ...unordered("system", game.systems, "Systems"),
    ...game.events.flatMap(({ id }) =>
      unordered("reaction", game.reactions.filter(({ on }) => on === id), `Reactions to ${_show(id)}:`)),
    ...game.modifiable.flatMap(({ id }) => pairsWithoutOrder(game.modifiers.filter(({ of }) => of === id)).map(([a, b]) =>
      problem("undeclared-order", [`modifier:${a}`, `modifier:${b}`], [id], `Modifiers ${_show(a)} and ${_show(b)} ` +
        `both change ${_show(id)}, but no "after" says which runs first. Their IDs decide, so a rename can change the game`))),
    ...eventCycles(game).map(({ events, reactions }) =>
      problem("event-cycle", reactions.map((id) => `reaction:${id}`), events, events.length === 1
        ? `Event ${list(events)} can cause itself again through ${list(reactions)}. Check that something ends the loop`
        : `Events ${list(events)} can cause each other again through ${list(reactions)}. Check that something ends the loop`)),
    ...unresolved.map(({ by, path }) => problem("unresolved-path", [by], [path],
      `${_show(by)} declares that it reads ${path}, but no state in the runs has that field`)),
  ];
  const keyOf = ({ kind, about, names }: Problem): string => [kind, ...about, ...names].join(" ");
  return problems.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));
}

/** Pairs of rules where neither is declared to run after the other, directly or through others. In ID order. */
function pairsWithoutOrder(rules: readonly Rule[]): [string, string][] {
  const earlier = new Map<string, Set<string>>();
  // The rules are in the order they run, so what comes before each `after` is known.
  for (const { id, after } of rules) earlier.set(id, new Set(after.flatMap((other) => [other, ...earlier.get(other)!])));
  const ids = rules.map(({ id }) => id).sort();
  return ids.flatMap((a, i) => ids.slice(i + 1)
    .filter((b) => !earlier.get(a)!.has(b) && !earlier.get(b)!.has(a)).map((b): [string, string] => [a, b]));
}

/** Fields that one rule writes and the other writes or reads. Objects taken as a whole are left out, or all rules would share them. */
function sharedPaths({ paths }: Described, a: string, b: string): string[] {
  const written = (by: string) => paths.filter(({ writers }) => writers.some((writer) => writer.by === by));
  const used = (by: string) => paths.filter(({ readers, writers }) =>
    writers.some((writer) => writer.by === by) || readers.some((reader) => reader.by === by && !reader.whole));
  const shared = (writes: Described["paths"], uses: Described["paths"]) => writes.flatMap(({ path }) =>
    uses.flatMap((use) => _within(use.path, path) ? [use.path] : _within(path, use.path) ? [path] : []));
  return [...new Set([...shared(written(a), used(b)), ...shared(written(b), used(a))])].sort();
}

/** Groups of events that lead back to each other through reactions. */
function eventCycles({ events, reactions }: Described): { events: string[]; reactions: string[] }[] {
  const emitted = (reaction: string): string[] =>
    events.filter(({ emitters }) => emitters.some(({ by }) => by === `reaction:${reaction}`)).map(({ id }) => id);
  const links = reactions.flatMap(({ id, on }) => emitted(id).map((to) => ({ reaction: id, from: on, to })));
  function reachable(from: string): Set<string> {
    const found = new Set<string>();
    const visit = (event: string): void => {
      for (const link of links) {
        if (link.from !== event || found.has(link.to)) continue;
        found.add(link.to);
        visit(link.to);
      }
    };
    visit(from);
    return found;
  }
  const reach = new Map(events.map(({ id }) => [id, reachable(id)]));
  const groupOf = (event: string): string[] =>
    [...reach.get(event)!].filter((other) => reach.get(other)!.has(event)).sort();
  return events.map(({ id }) => id).filter((id) => groupOf(id)[0] === id).map((id) => {
    const group = groupOf(id);
    const inside = links.filter(({ from, to }) => group.includes(from) && group.includes(to));
    return { events: group, reactions: [...new Set(inside.map(({ reaction }) => reaction))].sort() };
  });
}

// Whether a state has a field. "[*]" stands for any entry of a list.
export function _resolves(state: unknown, path: string): boolean {
  if (!_within(path, "state")) return false;
  const parts = path.slice("state".length).match(/\[\*\]|\["(?:[^"\\]|\\.)*"\]|\.[^.[]+/g) ?? [];
  let found = [state];
  for (const part of parts) {
    const key = part.startsWith(".") ? part.slice(1) : part === "[*]" ? null : JSON.parse(part.slice(1, -1)) as string;
    found = found.flatMap((value) => {
      if (typeof value !== "object" || value === null) return [];
      if (key === null) return Array.isArray(value) ? value : [];
      return Object.hasOwn(value, key) ? [(value as Record<string, unknown>)[key]] : [];
    });
  }
  return found.length > 0;
}
