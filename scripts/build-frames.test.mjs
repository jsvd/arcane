// `arcane frames` with files: which names it takes, and that the sheet of the browser check is the one that its drawings make.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { crc32 } from "node:zlib";
import { decodePng, encodePng } from "../runtime/assets/png.mjs";

/** What `encodePng()` does, with one value for each pixel. */
function grayPng(width, height, values) {
  const png = encodePng({ width: width / 4, height, data: values }); // The same bytes in each row
  png.writeUInt32BE(width, 16);
  png[25] = 0;
  png.writeUInt32BE(crc32(png.subarray(12, 29)), 29);
  return png;
}

const root = join(import.meta.dirname, "..");
const scenes = join(root, "scripts/browser/scenes");

describe("arcane frames", () => {
  let folder;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), "frames-"));
    cpSync(join(scenes, "dancer"), join(folder, "dancer"), { recursive: true });
  });
  after(() => rmSync(folder, { recursive: true }));
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", join(root, "runtime/assets/frames.mjs"), "dancer", "--out", "built/dancer", ...args], { cwd: folder, encoding: "utf8" });
    return { status, said: stdout + stderr };
  };

  it("made the sheet of the browser check from its drawings", () => {
    const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", join(root, "runtime/assets/frames.mjs"), "dancer", "--out", "dancer-sheet/dancer", "--check"], { cwd: scenes, encoding: "utf8" });
    assert.equal(status, 0, stderr);
    // The kind of the PNG: 3 is a palette. WebKit changes the values of a gray one, which is 0, and the figure gets specks
    assert.equal(readFileSync(join(scenes, "dancer-sheet/dancer-0.png"))[25], 3);
  });

  it("writes a sheet, says when it is old, and removes pages that it no longer has", () => {
    assert.match(run("--check").said, /^built\/dancer is not made from these drawings: dancer-0\.png, dancer\.json/);
    assert.equal(run().status, 0);
    writeFileSync(join(folder, "built/dancer-1.png"), "an old page");
    writeFileSync(join(folder, "built/dancer-9x.png"), "of somebody else");
    assert.deepEqual([run("--check").status, run().status, run("--check").status], [1, 0, 0]);
    assert.deepEqual(readdirSync(join(folder, "built")).sort(), ["dancer-0.png", "dancer-9x.png", "dancer.json"]);
    assert.equal(run("--scale", "0.5", "--check").status, 1);
  });

  it("replaces a page that another tool has saved as a gray PNG", () => {
    const page = join(folder, "built/dancer-0.png");
    assert.equal(run().status, 0);
    const { width, height, data } = decodePng(readFileSync(page));
    writeFileSync(page, encodePng({ width, height, data }));
    assert.equal(run("--check").status, 0, "RGBA keeps the values");
    writeFileSync(page, grayPng(width, height, data.filter((_, i) => i % 4 === 0)));
    assert.deepEqual([run("--check").status, run().status, readFileSync(page)[25]], [1, 0, 3]);
  });

  it("names drawings that are missing or that it cannot place", () => {
    renameSync(join(folder, "dancer/step-1.png"), join(folder, "dancer/step-7.png"));
    writeFileSync(join(folder, "dancer/cover.png"), "");
    const { status, said } = run();
    assert.equal(status, 1);
    assert.deepEqual(said.trim().split("\n"), [
      "cover.png: the name must end in the number of the frame, such as walk-00.png",
      "step has no frame between step-0.png and step-2.png",
      "step has no frame between step-2.png and step-7.png",
    ]);
  });
});
