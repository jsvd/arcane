/** What scripts/generate-declarations.sh writes for games. */
import { readdirSync, readFileSync } from "node:fs";
import { assert, describe, it } from "../runtime/testing/harness.ts";

const types = new URL("../templates/default/types/", import.meta.url);

describe("the declarations of the game template", () => {
  // They join the files of a module, where a second type with the same name is an error that skipLibCheck hides
  it("have every type once", () => {
    const twice = readdirSync(types).flatMap((file) => {
      const names = [...readFileSync(new URL(file, types), "utf8").matchAll(/^  export (?:type|interface) (\w+)/gm)].map(([, name]) => name);
      return names.filter((name, i) => names.indexOf(name) !== i).map((name) => `${file}: ${name}`);
    });
    assert.deepEqual(twice, []);
  });
});
