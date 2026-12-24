import type { Field, Fields } from "./types.ts";

// A rule or a commit can throw anything, including values String() rejects.
export function _errorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return "unknown error";
  }
}

export function _show(value: unknown): string {
  return typeof value === "number" ? String(value) : JSON.stringify(value) ?? typeof value;
}

function expected(field: Field): string {
  if (typeof field !== "string") return `one of ${field.join(", ")}`;
  return { int: "a whole number", number: "a number", string: "a string", boolean: "true or false" }[field];
}

function matches(field: Field, value: unknown): boolean {
  if (typeof field !== "string") return field.includes(value as string);
  if (field === "int") return Number.isInteger(value);
  if (field === "number") return Number.isFinite(value);
  return typeof value === field;
}

// Describe the first value that does not fit its field, or return null.
export function _valueProblem(fields: Fields, values: Readonly<Record<string, unknown>>): string | null {
  for (const [name, field] of Object.entries(fields)) {
    if (!Object.hasOwn(values, name)) return `"${name}" is missing. It must be ${expected(field)}`;
    if (!matches(field, values[name])) return `"${name}" must be ${expected(field)}, not ${_show(values[name])}`;
  }
  const extra = Object.keys(values).find((name) => !Object.hasOwn(fields, name));
  if (extra === undefined) return null;
  const known = Object.keys(fields);
  return `"${extra}" is not expected. ${known.length ? `Use ${known.join(", ")}` : "There are no fields"}`;
}

// Freeze the parts of a value that are new. Return the path and problem of the first one a save would refuse.
function sealProblem(value: unknown): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? null : ` is ${value}`;
  if (typeof value !== "object" || value === null) {
    return ["function", "symbol", "bigint"].includes(typeof value) ? ` is a ${typeof value}, not plain data` : null;
  }
  if (Object.isFrozen(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    return ` is a ${prototype.constructor?.name}, not plain data`;
  }
  for (const key of Object.keys(value)) {
    const problem = sealProblem((value as Record<string, unknown>)[key]);
    if (problem) return `.${key}${problem}`;
  }
  // Last, so a refused value is refused again.
  Object.freeze(value);
  return null;
}

// Freeze a state, and refuse what a save could not keep. A frozen object counts as checked,
// so the cost follows what a rule changed, not the size of the state.
export function _seal<T>(value: T, name = "state"): T {
  let problem: string | null;
  try {
    problem = sealProblem(value);
  } catch (error) {
    // Finding a cycle on the way down would slow every step. It overflows the stack instead.
    if (!(error instanceof RangeError)) throw error;
    problem = " has a cycle, or is nested too deeply";
  }
  if (problem) throw new Error(`${name}${problem}`);
  return value;
}
