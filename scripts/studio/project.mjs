// The files of a project, as the studio needs them: its notes, and versions of its rules. An offered change is a
// diff of the code. It is tried in a folder of its own, and the code of the person changes only when it is kept.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The rules that may change. */
export const GAME = "demos/two-storey-encounter";
/** What a version needs beside them. The adapter comes along, so that it draws a version with its own rules. */
const NEEDS = [GAME, "demos/two-storey-ruin", "scripts/studio/gatehouse.ts"];
const ADAPTER = "scripts/studio/gatehouse.ts";

export class Refused extends Error {}

/** Open a project. `folder` is a checkout of the repository, `work` a folder for versions, which can be deleted at any time. */
export function openProject({ folder = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), work = join(folder, ".arcane/studio") } = {}) {
  const versions = join(work, "versions");
  const notes = join(folder, GAME, "notes");
  const index = join(work, "index");
  mkdirSync(versions, { recursive: true });

  const git = (args, options = {}) => execFileSync("git", args, { cwd: folder, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"], ...options });
  /** Runs git with an index of our own, so that what the person has staged stays as it is. */
  const aside = (args, input) => git(args, { env: { ...process.env, GIT_INDEX_FILE: index }, ...(input === undefined ? {} : { input }) });

  /** The code as it is now, with everything that is not committed, as a tree of git. */
  function snapshot() {
    // From the commit and not from the index of the person: git would then trust its times, and miss an edit within a second that keeps the size
    rmSync(index, { force: true });
    aside(["read-tree", "HEAD"]);
    aside(["add", "-A", "--", ...NEEDS]);
    return aside(["write-tree"]).trim();
  }

  /** Put the files of a tree in a folder, where Node can load them. The engine is a link, so that all versions share it. */
  function version(tree) {
    // Named after what it has. Other files of the project, and notes, do not make another version
    const id = createHash("sha256").update(git(["ls-tree", "-r", tree, "--", ...NEEDS]).replaceAll(/^.*\/notes\/.*\n/gm, "")).digest("hex").slice(0, 12);
    const target = join(versions, id);
    if (!existsSync(target)) {
      const next = `${target}.next`;
      rmSync(next, { recursive: true, force: true });
      mkdirSync(next, { recursive: true });
      const tar = execFileSync("git", ["archive", tree, ...NEEDS], { cwd: folder, maxBuffer: 1 << 28 });
      execFileSync("tar", ["-xf", "-"], { cwd: next, input: tar }); // Not -C: some tars take C: for the name of a computer
      symlinkSync(join(folder, "runtime"), join(next, "runtime"));
      renameSync(next, target);
    }
    return id;
  }

  /** Check that a version loads, in a process of its own, and ask where its rules are written. */
  function linesOf(id) {
    const script = `const { studioGame: { game } } = await import(${JSON.stringify(pathToFileURL(join(versions, id, ADAPTER)).href)});
      const { describeGame } = await import(${JSON.stringify(pathToFileURL(join(folder, "runtime/sim/index.ts")).href)});
      const { actions, systems, reactions } = describeGame(game);
      const lines = [["action", actions], ["system", systems], ["reaction", reactions]].flatMap(([kind, rules]) => rules.map(({ id, source }) => [kind + ":" + id, source]));
      console.log(JSON.stringify(Object.fromEntries(lines)));`;
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 30_000 });
    if (status !== 0) throw new Refused(`The changed rules do not load. ${/^\w*Error\b.*/m.exec(stderr)?.[0] ?? stderr.trim()}`);
    // Where the folder of a version lies means nothing to anyone
    return Object.fromEntries(Object.entries(JSON.parse(stdout)).map(([rule, place]) => [rule, place?.split(`${GAME}/`).at(-1) ?? null]));
  }

  const describe = (tree) => {
    const id = version(tree);
    return { id, rules: linesOf(id) };
  };

  /** The tree with these changes on top of another. Changes that are near each other are merged, as `git merge` does. */
  function apply(base, diffs) {
    aside(["read-tree", base]);
    for (const diff of diffs) {
      try {
        aside(["apply", "--cached", "--3way", "--whitespace=nowarn", "-"], diff);
      } catch (error) {
        throw new Refused(`The change does not fit the code as it is now. ${error.stderr.trim()}`);
      }
    }
    return aside(["write-tree"]).trim();
  }

  return {
    folder, versions, notesFolder: notes,

    /** The version that has these changes, for a page that brings them along. */
    with: (diffs) => describe(apply(snapshot(), diffs)),

    /** The version that is in the files now. */
    now: () => describe(snapshot()),
    adapterOf: (id) => join(versions, id, ADAPTER),

    /** Make a version from a change that nobody has accepted yet: a branch, or the text of a diff. */
    offer({ branch, diff }) {
      if ((branch === undefined) === (diff === undefined)) throw new Refused('Give "branch" or "diff"');
      if (branch !== undefined) {
        try {
          diff = git(["diff", `HEAD...${git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${branch}^{commit}`]).trim()}`]);
        } catch {
          throw new Refused(`There is no branch "${branch}"`);
        }
      }
      if (!diff.trim()) throw new Refused("The change is empty");
      const base = snapshot();
      const tree = apply(base, [diff]);
      const files = git(["diff", "--name-only", base, tree]).trim().split("\n").filter(Boolean);
      const other = files.find((file) => !file.startsWith(`${GAME}/`) || file.startsWith(`${GAME}/notes/`));
      if (other) throw new Refused(`A change can only be tried in ${GAME}, and this one is also in ${other}`);
      return { version: describe(tree), diff: git(["diff", base, tree]), files };
    },

    /** Put a change into the files of the person. It is not committed or staged, so `git diff` shows it. */
    keep({ diff, version: wanted }) {
      const base = snapshot();
      // The files may have been edited since the offer. So merge aside first, and then write what that changed
      git(["apply", "--whitespace=nowarn", "-"], { input: git(["diff", base, apply(base, [diff])]) });
      const version = this.now();
      return { version, exact: version.id === wanted };
    },

    notes() {
      if (!existsSync(notes)) return [];
      return readdirSync(notes).filter((name) => /^note-\d+\.json$/.test(name)).map((name) => JSON.parse(readFileSync(join(notes, name), "utf8"))).sort((a, b) => a.id - b.id);
    },

    /** Write a note, and its picture beside it. */
    save({ picture, ...note }) {
      if (!Number.isInteger(note.id) || note.id < 1) throw new Refused("A note needs a number");
      mkdirSync(notes, { recursive: true });
      const file = `note-${note.id}`;
      if (picture?.startsWith("data:image/png;base64,")) {
        writeFileSync(join(notes, `${file}.png`), Buffer.from(picture.slice("data:image/png;base64,".length), "base64"));
        picture = `${file}.png`;
      }
      writeFileSync(join(notes, `${file}.json`), `${JSON.stringify({ ...note, picture: picture ?? null }, null, 2)}\n`);
      return `${GAME}/notes/${file}.json`;
    },
  };
}
