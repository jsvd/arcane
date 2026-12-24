import type { PRNGState } from "./prng.ts";
import { createRng, _getRngMethods, _getRngSnapshot, isRng } from "./rng.ts";

const FORMAT = "arcane.snapshot";
const VERSION = 1;

type Node = null | boolean | number | string
  | ["undefined"] | ["-0"]
  | ["array", Node[]]
  | ["record" | "null-record", [string, Node][]]
  | ["rng", Node]
  | ["ref", number];

function invalid(path: string, reason: string): never {
  throw new Error(`Invalid snapshot at ${path}: ${reason}`);
}

function keyPath(path: string, key: string | symbol): string {
  if (typeof key === "symbol") return `${path}[${String(key)}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function checkKey(key: string | symbol, path: string): asserts key is string {
  if (typeof key === "symbol") invalid(path, "symbol keys are unsupported");
  if (key === "__proto__") invalid(path, "unsafe record key");
}

function ownData(object: object, key: string, path: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor) invalid(path, "missing own property");
  if (!Object.hasOwn(descriptor, "value")) invalid(path, "accessor properties are unsupported");
  if (!descriptor.enumerable) invalid(path, "non-enumerable properties are unsupported");
  return descriptor.value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) invalid(path, "expected a finite number");
  return value;
}

function checkRngState(state: unknown, path: string): asserts state is PRNGState {
  if (!isRecord(state) || Reflect.ownKeys(state).length !== 6) invalid(path, "expected a PRNGState record");
  if (ownData(state, "__brand", `${path}.__brand`) !== "PRNGState") {
    invalid(`${path}.__brand`, 'expected "PRNGState"');
  }
  finiteNumber(ownData(state, "seed", `${path}.seed`), `${path}.seed`);
  let nonzero = false;
  for (const key of ["s0", "s1", "s2", "s3"]) {
    const wordPath = `${path}.${key}`;
    const word = ownData(state, key, wordPath);
    if (typeof word !== "number" || !Number.isInteger(word) || word < -2147483648 || word > 2147483647) {
      invalid(wordPath, "expected a signed 32-bit integer");
    }
    if (word !== 0) nonzero = true;
  }
  if (!nonzero) invalid(path, "RNG state words cannot all be zero");
}

// References number completed objects in postorder. Active objects have no
// reference number, so both readers and writers reject cyclic graphs.
function capture(value: unknown): Node {
  const ids = new Map<object, number | null>();
  let completed = 0;

  function visit(current: unknown, path: string): Node {
    if (current === undefined) return ["undefined"];
    if (current === null || typeof current === "boolean" || typeof current === "string") return current;
    if (typeof current === "number") return Object.is(current, -0) ? ["-0"] : finiteNumber(current, path);
    if (typeof current === "function") {
      invalid(path, "unsupported value of type function; keep functions outside game state");
    }
    if (typeof current !== "object") invalid(path, `unsupported value of type ${typeof current}`);

    const id = ids.get(current);
    if (id === null) invalid(path, "cycle detected");
    if (id !== undefined) return ["ref", id];

    ids.set(current, null);
    const node = visitObject(current, path);
    ids.set(current, completed++);
    return node;
  }

  function visitObject(current: object, path: string): Node {
    if (isRng(current)) {
      if (Object.getPrototypeOf(current) !== Object.prototype) invalid(path, "unsupported RNG prototype");
      const methods = _getRngMethods(current);
      for (const key of Reflect.ownKeys(current)) {
        if (!Object.hasOwn(methods, key)) invalid(keyPath(path, key), "unsupported RNG property");
      }
      for (const key of Object.keys(methods)) {
        const methodPath = keyPath(path, key);
        if (ownData(current, key, methodPath) !== ownData(methods, key, methodPath)) {
          invalid(methodPath, "modified RNG method");
        }
      }
      const state = _getRngSnapshot(current);
      const statePath = `${path}.state`;
      checkRngState(state, statePath);
      return ["rng", visit(state, statePath)];
    }

    if (Array.isArray(current)) {
      if (Object.getPrototypeOf(current) !== Array.prototype) invalid(path, "unsupported array prototype");
      for (const key of Reflect.ownKeys(current)) {
        if (key === "length") continue;
        if (typeof key !== "string" || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= current.length) {
          invalid(keyPath(path, key), "unsupported array property");
        }
      }
      const items: Node[] = [];
      for (let i = 0; i < current.length; i++) {
        const itemPath = `${path}[${i}]`;
        if (!Object.hasOwn(current, i)) invalid(itemPath, "sparse arrays are unsupported");
        items.push(visit(ownData(current, String(i), itemPath), itemPath));
      }
      return ["array", items];
    }

    if (!isRecord(current)) invalid(path, "unsupported object prototype");
    const fields: [string, Node][] = [];
    for (const key of Reflect.ownKeys(current)) {
      const fieldPath = keyPath(path, key);
      checkKey(key, fieldPath);
      fields.push([key, visit(ownData(current, key, fieldPath), fieldPath)]);
    }
    return [Object.getPrototypeOf(current) === null ? "null-record" : "record", fields];
  }

  return visit(value, "$");
}

function tuple(value: unknown, length: number, path: string): unknown[] {
  if (!Array.isArray(value) || value.length !== length) invalid(path, `expected a tuple of length ${length}`);
  return value;
}

function restore(data: unknown): unknown {
  const objects: object[] = [];

  function visit(node: unknown, path: string): unknown {
    if (node === null || typeof node === "boolean" || typeof node === "string") return node;
    if (typeof node === "number") return finiteNumber(node, path);
    if (!Array.isArray(node)) invalid(path, "expected a primitive or tagged node");

    switch (node[0]) {
      case "undefined":
        tuple(node, 1, path);
        return undefined;
      case "-0":
        tuple(node, 1, path);
        return -0;
      case "ref": {
        const [, id] = tuple(node, 2, path);
        if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || id >= objects.length) {
          invalid(path, "invalid reference to a completed object");
        }
        return objects[id];
      }
      case "array":
      case "record":
      case "null-record":
      case "rng": {
        const [, payload] = tuple(node, 2, path);
        const object = visitObject(node[0], payload, path);
        objects.push(object);
        return object;
      }
      default:
        invalid(path, "unknown snapshot node tag");
    }
  }

  function visitObject(tag: string, payload: unknown, path: string): object {
    if (tag === "rng") {
      const statePath = `${path}.state`;
      const state = visit(payload, statePath);
      checkRngState(state, statePath);
      return createRng(state);
    }

    if (!Array.isArray(payload)) invalid(path, "expected an array payload");
    if (tag === "array") return payload.map((item, index) => visit(item, `${path}[${index}]`));

    const record: Record<string, unknown> = tag === "null-record" ? Object.create(null) : {};
    for (const field of payload) {
      const [key, node] = tuple(field, 2, path);
      if (typeof key !== "string") invalid(path, "expected a string record key");
      const fieldPath = keyPath(path, key);
      checkKey(key, fieldPath);
      if (Object.hasOwn(record, key)) invalid(fieldPath, "duplicate record key");
      Object.defineProperty(record, key, {
        value: visit(node, fieldPath), enumerable: true, writable: true, configurable: true,
      });
    }
    return record;
  }

  return visit(data, "$");
}

/** Encode logical state and Arcane RNG handles for deterministic restoration. */
export function encodeSnapshot(value: unknown): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, data: capture(value) });
}

/** Read a versioned snapshot and reconstruct independent logical state. */
export function decodeSnapshot<T>(json: string): T {
  let envelope: unknown;
  try {
    envelope = JSON.parse(json);
  } catch {
    invalid("$", "invalid JSON");
  }
  return _decodeSnapshotEnvelope(envelope) as T;
}

// Recording readers inspect the top-level format to distinguish older JSON files.
export function _decodeSnapshotEnvelope(envelope: unknown): unknown {
  if (!isRecord(envelope) || Object.keys(envelope).length !== 3 ||
      !Object.hasOwn(envelope, "format") || !Object.hasOwn(envelope, "version") ||
      !Object.hasOwn(envelope, "data")) {
    invalid("$", "expected a snapshot envelope with format, version and data");
  }
  if (envelope.format !== FORMAT) invalid("$.format", `expected "${FORMAT}"`);
  if (envelope.version !== VERSION) invalid("$.version", `unsupported snapshot version (expected ${VERSION})`);
  return restore(envelope.data);
}

/** Copy logical state with the same validation and RNG semantics as a saved snapshot. */
export function cloneSnapshot<T>(value: T): T {
  return restore(capture(value)) as T;
}
