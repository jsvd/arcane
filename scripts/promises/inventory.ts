/** What the checks promise, as plain data, and what changed between two versions of it. */

import { _checksOf } from "../../runtime/sim/invariants.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import type { VerificationReport } from "../../runtime/testing/report.ts";

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Entries = Readonly<Record<string, Readonly<Record<string, Json>>>>;

/** The text of a rule is what its author wrote. Functions that it calls are not part of it. */
export type Inventory = Readonly<{
  format: "arcane.promises";
  version: 1;
  /** By "game/action": what an action accepts and when. The checks only try what this allows. */
  actions: Entries;
  /** By "game/promise", or the ID alone for those of the engine. */
  promises: Entries;
  /** By name: how the promises are checked, how far, and what that showed. */
  checks: Entries;
  /** By name: what is not checked, and why. */
  skipped: Entries;
  /** By fault: a mistake put into the code on purpose, and the ordinary tests that must notice it. */
  tests: Entries;
}>;

type Section = "actions" | "promises" | "checks" | "skipped" | "tests";
const SECTIONS: readonly Section[] = ["actions", "promises", "checks", "skipped", "tests"];

const textOf = (rule: unknown): string => String(rule).replace(/\s+/g, " ");
const plain = (value: unknown): Json =>
  JSON.parse(JSON.stringify(value ?? null, (_key, inner) => typeof inner === "function" ? textOf(inner) : inner));

function sorted<T>(entries: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** What a game's actions accept and what its invariants promise, the engine's own included. */
export function describeRules(game: AnyGame): Pick<Inventory, "actions" | "promises"> {
  const actions = Object.entries<AnyGame["actions"][string]>(game.actions).map(([name, { args, available, choices }]) =>
    [`${game.id}/${name}`, plain({ args: args ?? {}, available: available ?? null, choices: choices ?? null })]);
  const engine = _checksOf({ ...game, invariants: [] }).map(({ id, revision, description, run }) =>
    [id, plain({ revision, description, when: null, holds: run })]);
  const own = (game.invariants ?? []).map(({ id, revision, description, when, state, step }) =>
    [`${game.id}/${id}`, plain({ revision, description, when: when ?? null, ...(state ? { state } : { step }) })]);
  return { actions: Object.fromEntries(actions), promises: Object.fromEntries([...engine, ...own]) };
}

/** What one check covered. `extra` is what the report does not say, such as the options. */
export function describeCheck(report: VerificationReport, extra: Readonly<Record<string, unknown>> = {}): Entries[string] {
  const { game, method, backend, limits, assumptions } = report;
  const results: Record<string, string[]> = {};
  for (const { property, verdict } of report.results) (results[verdict] ??= []).push(property.id);
  for (const ids of Object.values(results)) ids.sort();
  return plain({
    game: game.id, revision: game.revision, method,
    // The engine's own tools are those of the same commit. Their version only changes with a release.
    tool: backend.name.startsWith("arcane.") ? backend.name : `${backend.name} ${backend.version}`,
    ...extra, limits, assumptions, results,
  }) as Entries[string];
}

/** Put the parts together, sorted, so that the same promises give the same text. */
export function createInventory(parts: Readonly<Record<Section, Entries>>): Inventory {
  return {
    format: "arcane.promises", version: 1,
    ...Object.fromEntries(SECTIONS.map((section) => [section, sorted(parts[section])])) as Record<Section, Entries>,
  };
}

/** One difference. `"review"` means that less may be promised or checked now. `"more"` only adds something. */
export type Change = Readonly<{ kind: "review" | "more"; text: string }>;

const review = (text: string): Change => ({ kind: "review", text });
const more = (text: string): Change => ({ kind: "more", text });
const show = (value: Json): string => typeof value === "string" ? value : JSON.stringify(value);
const isRecord = (value: Json | undefined): value is { readonly [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const NOUN: Record<Section, string> = {
  actions: "action", promises: "promise", checks: "check", skipped: "skipped check", tests: "fault for the ordinary tests",
};
/** Lists in which a new entry means that less is known. */
const isWorse = (field: string): boolean =>
  field === "assumptions" || (field.startsWith("results.") && field !== "results.proved" && field !== "results.passed-within-bounds");

function listChanges(name: string, field: string, before: readonly Json[], after: readonly Json[]): Change[] {
  const texts = [before.map(show), after.map(show)];
  const gone = texts[0].filter((entry) => !texts[1].includes(entry));
  const come = texts[1].filter((entry) => !texts[0].includes(entry));
  const lines = (entries: readonly string[]) => entries.map((entry) => `\n    ${entry}`).join("");
  return [
    ...(gone.length ? [review(`${name}: removed from ${field}${lines(gone)}`)] : []),
    ...(come.length ? [(isWorse(field) ? review : more)(`${name}: added to ${field}${lines(come)}`)] : []),
  ];
}

function valueChanges(name: string, field: string, before: Json | undefined, after: Json | undefined): Change[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  // An empty list and no list say the same.
  if (Array.isArray(before ?? after) && Array.isArray(after ?? before)) {
    return listChanges(name, field, (before ?? []) as Json[], (after ?? []) as Json[]);
  }
  if (isRecord(before) && isRecord(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
      .flatMap((key) => valueChanges(name, field ? `${field}.${key}` : key, before[key], after[key]));
  }
  const values = `\n    before: ${show(before ?? "nothing")}\n    after:  ${show(after ?? "nothing")}`;
  if (field.startsWith("limits.") && field !== "limits.seed") {
    // A limit that was not there before is a lower one.
    const [was, is] = [before ?? Infinity, after ?? Infinity] as number[];
    return is < was ? [review(`${name}: ${field} is lower${values}`)] : [more(`${name}: ${field} is higher${values}`)];
  }
  if (field === "when" && (before ?? null) === null) return [review(`${name}: applies to fewer cases, those in which\n    ${show(after!)}`)];
  return [review(`${name}: ${field} changed${values}`)];
}

/**
 * List what changed. It compares text, so it cannot tell whether a changed rule promises less. And
 * the same text does not show that a rule means the same, because it may call something that changed.
 */
export function compareInventories(before: Inventory, after: Inventory): readonly Change[] {
  return SECTIONS.flatMap((section) => {
    const [old, now] = [before[section], after[section]];
    return Object.keys({ ...old, ...now }).sort().flatMap((key): Change[] => {
      const name = `${NOUN[section]} "${key}"`;
      const skips = section === "skipped";
      if (!Object.hasOwn(now, key)) return [(skips ? more : review)(`${name} was removed. It was\n    ${show(old[key])}`)];
      if (!Object.hasOwn(old, key)) return [(skips ? review : more)(`${name} is new\n    ${show(now[key])}`)];
      const changes = valueChanges(name, "", old[key], now[key]);
      const sameRevision = section === "promises" && old[key].revision === now[key].revision;
      return changes.length > 0 && sameRevision
        ? [...changes, review(`${name}: its revision is still ${show(now[key].revision)}. Raise it if the meaning changed`)]
        : changes;
    });
  });
}
