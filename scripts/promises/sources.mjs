// Which files a check depends on, and whether they changed since a proof ran.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

/**
 * A module and what it imports, from the root of the repository. The engine and the tools in this
 * folder are left out: every check in CI runs on the engine as it is, and a proof lists it as an assumption.
 */
export function sourcesOf(root, module, found = new Set()) {
  if (found.has(module) || /^(runtime|scripts\/promises)\//.test(module)) return found;
  found.add(module);
  const text = readFileSync(join(root, module), "utf8");
  for (const [, path] of text.matchAll(/^(?:import|export|\})[^;]*?["'](\.{1,2}\/[^"']+)["']/gm)) {
    sourcesOf(root, posix.join(posix.dirname(module), path), found);
  }
  return found;
}

/** The SHA-256 of each file. */
export function hashesOf(root, files) {
  return Object.fromEntries([...files].sort().map((file) =>
    [file, createHash("sha256").update(readFileSync(join(root, file))).digest("hex")]));
}

/** The files that are not what they were when the evidence was written, new and deleted ones included. */
export function changedSince(root, hashes, files) {
  const now = hashesOf(root, [...files].filter((file) => existsSync(join(root, file))));
  return [...new Set([...Object.keys(hashes), ...Object.keys(now)])].filter((file) => hashes[file] !== now[file]).sort();
}
