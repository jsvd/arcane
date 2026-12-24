/** What scripts/generate-declarations.sh writes for games. */
import { readdirSync, readFileSync } from "node:fs";
import { assert, describe, it } from "../runtime/testing/harness.ts";

const types = new URL("../templates/default/types/", import.meta.url);

describe("the declarations of the game template", () => {
  // They join the files of a module, where a second type or value with the same name is an error that skipLibCheck hides
  const twice = (pattern) => readdirSync(types).flatMap((file) => {
    const found = [...readFileSync(new URL(file, types), "utf8").matchAll(pattern)].map(({ groups }) => groups);
    // A function can have several signatures
    return found.filter(({ kind, name }, i) => found.slice(0, i).some((other) => other.name === name && !(kind === "function" && other.kind === kind)))
      .map(({ name }) => `${file}: ${name}`);
  });

  it("have every type once", () => {
    assert.deepEqual(twice(/^  export (?<kind>type|interface) (?<name>\w+)/gm), []);
  });

  it("have every value once", () => {
    assert.deepEqual(twice(/^  export declare (?:abstract )?(?<kind>function|const|let|class|enum) (?<name>\w+)/gm), []);
  });
});
