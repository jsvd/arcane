// The folder with the playable demos. docs/browser.md says how the games themselves are checked.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

const root = join(import.meta.dirname, "..");
const out = mkdtempSync(join(tmpdir(), "arcane-pages-"));
after(() => rmSync(out, { recursive: true }));

describe("the folder with the playable demos", () => {
  it("has a page that links to six games, all of them there, without a path from the root of the server", () => {
    const { status, stderr } = spawnSync(process.execPath, [join(root, "scripts/build-pages.mjs"), out], { encoding: "utf8" });
    assert.equal(status, 0, stderr);
    const page = readFileSync(join(out, "index.html"), "utf8");
    const links = [...page.matchAll(/<li><a href="([^"]+)">/g)].map(([, link]) => link);
    assert.deepEqual(links, ["museum-cat/", "gatehouse/", "hunt/", "breakout/", "platformer/", "dash/"]);
    for (const link of links) assert.ok(existsSync(join(out, link, "index.html")), link);
    // It will lie at /arcane/
    assert.doesNotMatch(page, /(href|src)="\//);
    assert.match(page, /Firefox, Windows and Android were not tried/);
  });
});
