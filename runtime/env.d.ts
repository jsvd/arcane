/**
 * Ambient type declarations for globals available in both Node and V8 runtimes.
 * Replaces the @types/node dependency that was previously required.
 */

// Console (available in Node, V8/Deno, and browsers)
declare var console: {
  log(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  info(...args: unknown[]): void;
  debug(...args: unknown[]): void;
};

// Web Crypto API (polyfilled in ArcaneRuntime for V8)
declare var crypto: {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
  randomUUID(): string;
};

// setTimeout/clearTimeout (available in Node and polyfilled in V8)
declare function setTimeout(handler: (...args: unknown[]) => void, timeout?: number): number;
declare function clearTimeout(id: number): void;

// Node module declarations (conditionally imported by test harness)
declare module "node:test" {
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
  export function before(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function after(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
}

declare module "node:assert" {
  namespace strict {
    function equal(actual: unknown, expected: unknown, message?: string): void;
    function deepEqual(actual: unknown, expected: unknown, message?: string): void;
    function notEqual(actual: unknown, expected: unknown, message?: string): void;
    function notDeepEqual(actual: unknown, expected: unknown, message?: string): void;
    function ok(value: unknown, message?: string): void;
    function match(actual: string, expected: RegExp, message?: string): void;
    function throws(block: () => void, expected?: RegExp | object, message?: string): void;
  }
  export function strictEqual(actual: unknown, expected: unknown, message?: string): void;
  export function deepStrictEqual(actual: unknown, expected: unknown, message?: string): void;
  export function notStrictEqual(actual: unknown, expected: unknown, message?: string): void;
  export function ok(value: unknown, message?: string): void;
  export function throws(block: () => void, message?: string | RegExp | object): void;
  export function doesNotThrow(block: () => void, message?: string): void;
  export function fail(message?: string): never;
  export function notDeepStrictEqual(actual: unknown, expected: unknown, message?: string): void;
  export { strict };
}
