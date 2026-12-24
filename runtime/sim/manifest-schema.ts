import { _isObject } from "./compare.ts";
import type { GameManifest } from "./manifest.ts";
import { _show } from "./values.ts";

/** Return the first problem of a value, starting with its path, or null. */
type Check = (value: unknown, path: string) => string | null;

const text: Check = (value, path) => typeof value === "string" ? null : `${path} must be a string, not ${_show(value)}`;
const number: Check = (value, path) => Number.isFinite(value) ? null : `${path} must be a number, not ${_show(value)}`;
const oneOf = (...allowed: unknown[]): Check => (value, path) =>
  allowed.includes(value) ? null : `${path} must be ${allowed.map(_show).join(" or ")}, not ${_show(value)}`;
const orNull = (check: Check): Check => (value, path) => value === null ? null : check(value, path);
const listOf = (check: Check): Check => (value, path) => Array.isArray(value)
  ? first(value.map((item, i) => () => check(item, `${path}[${i}]`)))
  : `${path} must be a list`;
const valuesOf = (check: Check): Check => (value, path) => _isObject(value) && !Array.isArray(value)
  ? first(Object.keys(value).map((key) => () => check(value[key], `${path}.${key}`)))
  : `${path} must be an object`;
/** An object with exactly these fields. "?" at the end of a name makes a field optional. */
const fields = (shape: Readonly<Record<string, Check>>): Check => (value, path) => {
  if (!_isObject(value) || Array.isArray(value)) return `${path} must be an object`;
  const extra = Object.keys(value).find((key) => !shape[key] && !shape[`${key}?`]);
  if (extra) return `${path}.${extra} is not part of version 1`;
  return first(Object.entries(shape).map(([name, check]) => () => {
    const key = name.replace("?", "");
    if (Object.hasOwn(value, key)) return check(value[key], `${path}.${key}`);
    return name === key ? `${path}.${key} is missing` : null;
  }));
};

function first(checks: readonly (() => string | null)[]): string | null {
  for (const check of checks) {
    const problem = check();
    if (problem) return problem;
  }
  return null;
}

const texts = listOf(text);
const place = orNull(text);
const called = { source: place, calls: valuesOf(number) };
const field: Check = (value, path) => Array.isArray(value) ? texts(value, path) : oneOf("int", "number", "string", "boolean")(value, path);
const values = valuesOf(field);
const callers = listOf(fields({ by: text, basis: oneOf("inferred", "observed"), "runs?": texts }));

const manifest = fields({
  format: oneOf("arcane.manifest"),
  version: oneOf(1),
  game: text,
  revision: number,
  turnBased: oneOf(true, false),
  tickRate: orNull(number),
  source: place,
  actions: listOf(fields({ id: text, description: text, args: values, ...called, guard: orNull(fields(called)) })),
  systems: listOf(fields({ id: text, after: texts, ...called })),
  reactions: listOf(fields({ id: text, on: text, after: texts, ...called })),
  modifiers: listOf(fields({ id: text, of: text, after: texts, ...called })),
  modifiable: listOf(fields({ id: text, value: field, about: values, modifiers: texts, askers: callers })),
  events: listOf(fields({ id: text, fields: values, reactions: texts, emitters: callers })),
  invariants: listOf(fields({ id: text, revision: number, description: text, ...called })),
  views: listOf(fields({ id: text, ...called })),
  paths: listOf(fields({
    path: text,
    readers: listOf(fields({ by: text, basis: oneOf("declared", "observed"), "whole?": oneOf(true), at: place, "runs?": texts })),
    writers: listOf(fields({ by: text, basis: oneOf("observed"), runs: texts })),
  })),
  runs: listOf(fields({ id: text, ticks: number, actions: valuesOf(number), test: orNull(text) })),
  problems: listOf(fields({
    kind: oneOf("undeclared-order", "event-cycle", "unresolved-path"),
    message: text, about: texts, at: listOf(place), names: texts,
  })),
  unknown: listOf(fields({ about: text, reason: text })),
});

/** The first name that is used but not defined, or null. */
function danglingName(game: GameManifest): string | null {
  const known = new Set([
    `game:${game.game}`,
    ...game.actions.flatMap(({ id, guard }) => [`action:${id}`, ...(guard ? [`guard:${id}`] : [])]),
    ...game.systems.map(({ id }) => `system:${id}`),
    ...game.reactions.map(({ id }) => `reaction:${id}`),
    ...game.modifiers.map(({ id }) => `modifier:${id}`),
    ...game.modifiable.map(({ id }) => `modifiable:${id}`),
    ...game.events.map(({ id }) => `event:${id}`),
    ...game.invariants.map(({ id }) => `invariant:${id}`),
    ...game.views.map(({ id }) => `view:${id}`),
    ...game.runs.map(({ id }) => `run:${id}`),
  ]);
  const edges = [...game.events.flatMap(({ emitters }) => emitters), ...game.modifiable.flatMap(({ askers }) => askers), ...game.paths.flatMap(({ readers, writers }) => [...readers, ...writers])];
  const used = [
    ...edges.flatMap(({ by, runs = [] }) => [by, ...runs.map((run) => `run:${run}`)]),
    ...game.systems.flatMap(({ after }) => after.map((id) => `system:${id}`)),
    ...game.reactions.flatMap(({ on, after }) => [`event:${on}`, ...after.map((id) => `reaction:${id}`)]),
    ...game.events.flatMap(({ reactions }) => reactions.map((id) => `reaction:${id}`)),
    ...game.modifiers.flatMap(({ of, after }) => [`modifiable:${of}`, ...after.map((id) => `modifier:${id}`)]),
    ...game.modifiable.flatMap(({ modifiers }) => modifiers.map((id) => `modifier:${id}`)),
    ...[...game.problems, ...game.unknown].flatMap(({ about }) => about),
  ];
  return used.find((name) => !known.has(name)) ?? null;
}

/**
 * Read a manifest from JSON text, for example in a tool or a CI job.
 *
 * @throws Error if the text has another format or version, a field that does not fit, or a name that
 *   nothing in it defines.
 */
export function parseManifest(json: string): GameManifest {
  const value: unknown = JSON.parse(json);
  const problem = manifest(value, "manifest");
  if (problem) throw new Error(`Invalid manifest: ${problem}`);
  const dangling = danglingName(value as GameManifest);
  if (dangling) throw new Error(`Invalid manifest: it uses ${_show(dangling)}, which it does not describe`);
  return value as GameManifest;
}
