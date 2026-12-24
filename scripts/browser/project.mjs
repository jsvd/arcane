import { cpSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** The files that `arcane new` writes, without the binary. scripts/smoke-test.sh tries the real one. */
export function newProject(folder, template = "default") {
  cpSync(join(root, "templates/default"), folder, { recursive: true });
  if (template !== "default") {
    rmSync(join(folder, "src"), { recursive: true });
    cpSync(join(root, "templates", template), folder, { recursive: true });
  }
  cpSync(join(root, "runtime"), join(folder, "runtime"), { recursive: true, filter: (path) => !path.endsWith(".test.ts") });
  return folder;
}
