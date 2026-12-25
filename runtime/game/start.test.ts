import { assert, describe, it } from "../testing/harness.ts";
import { startOptions } from "./index.ts";

/** Ask while a command gave these. */
function given<T>(values: Record<string, string>, ask: () => T): { result: T; known: string[] } {
  const start = { given: values, known: [] as string[] };
  Object.assign(globalThis, { __arcaneStart: start });
  try {
    return { result: ask(), known: start.known };
  } finally {
    delete (globalThis as { __arcaneStart?: unknown }).__arcaneStart;
  }
}
const ask = () => startOptions({ level: 1, room: "hall", hard: false });

describe("startOptions", () => {
  it("are the defaults for players and in tests", () => {
    assert.deepEqual(ask(), { level: 1, room: "hall", hard: false });
    assert.deepEqual(given({}, ask).result, { level: 1, room: "hall", hard: false });
  });

  it("have the type of their default", () => {
    assert.deepEqual(given({ level: "3", hard: "true" }, ask).result, { level: 3, room: "hall", hard: true });
    assert.deepEqual(given({ level: "-0.5", room: "7" }, ask).result, { level: -0.5, room: "7", hard: false });
    const { level } = startOptions({ level: 1 });
    const other: typeof level = 2; // a number, and not only 1
    assert.equal(other, 2);
  });

  it("refuse what is not of that type, and say what is", () => {
    for (const text of ["three", "", " ", "Infinity", "NaN"]) assert.throws(() => given({ level: text }, ask), /has to be a number, such as level=1/);
    assert.throws(() => given({ hard: "yes" }, ask), /The start option hard=yes has to be true or false, such as hard=false/);
  });

  it("tell the command which names there are, also of two parts of a game", () => {
    const { known } = given({ constructor: "x" }, () => [ask(), startOptions({ seed: 1 })]);
    assert.deepEqual(known, ["level", "room", "hard", "seed"]);
  });
});
