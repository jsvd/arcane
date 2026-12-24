// Prelude for host_bench. Counts the ops a frame calls and the bytes in their arguments and results.
// Numbers and booleans count as 8 bytes, strings by length, arrays by element.
{
  const size = (value) => {
    if (value === undefined || value === null) return 0;
    if (typeof value === "string") return value.length;
    if (ArrayBuffer.isView(value)) return value.byteLength;
    if (Array.isArray(value)) return value.reduce((sum, item) => sum + size(item), 0);
    return 8;
  };
  let calls = {};
  const { ops } = Deno.core;
  for (const name of Object.keys(ops)) {
    const op = ops[name];
    if (typeof op !== "function") continue;
    ops[name] = (...args) => {
      const result = op(...args);
      const entry = (calls[name] ??= { calls: 0, in: 0, out: 0 });
      entry.calls++;
      entry.in += args.reduce((sum, arg) => sum + size(arg), 0);
      entry.out += size(result);
      return result;
    };
  }
  // The engine installs one frame callback. Close the count for each frame when it returns.
  let frame, loading;
  const frames = [];
  Object.defineProperty(globalThis, "__frameCallback", {
    configurable: true,
    get: () => frame,
    set: (callback) => {
      frame = () => {
        loading ??= calls;
        calls = {};
        callback();
        frames.push(calls);
      };
    },
  });
  globalThis.__report = () => ({ loading: loading ?? calls, frames });
}
