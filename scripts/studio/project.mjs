// The files of a project, as the studio needs them: its notes, and versions of its rules. An offered change is a
// diff of the code. It is tried in a folder of its own, and the code of the person changes only when it is kept.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collect, fileOf } from "./modules.mjs";

/** This copy of Arcane. */
const ARCANE = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The rules of the gatehouse. */
export const GAME = "demos/two-storey-encounter";
/** The demo that the page began with, in a checkout of Arcane. Its adapter is written by hand. */
const GATEHOUSE = {
  game: GAME, notes: `${GAME}/notes`, adapter: "scripts/studio/gatehouse.ts", rules: `${GAME}/encounter.ts`,
  // The adapter comes along, so that it draws a version with its own rules
  needs: [GAME, "demos/two-storey-ruin", "scripts/studio/gatehouse.ts"],
  allows: (file) => file.startsWith(`${GAME}/`) && !file.startsWith(`${GAME}/notes/`), where: GAME,
  hint: `Pictures and words inside the picture belong in art.ts and encounter-view.ts of ${GAME}. encounter-visual.ts is the window of the demo with its HUD, and this page does not use it. scripts/studio/gatehouse.ts has the words around the picture, and an offer cannot change it.`,
};
/** A game of its own, as `arcane new --structured` makes it. Its adapter is worked out from the game. */
const OWN = {
  game: "src", notes: ".arcane/notes", adapter: "adapter.ts", rules: "src/game.ts",
  needs: ["src", "HANDOFF.md"],
  allows: (file) => file.startsWith("src/") || file === "HANDOFF.md", where: "src and HANDOFF.md",
  hint: "The page plays src/visual.ts, and draws a stopped game with the draw() that it gives to registerAgent. Names of things, and where they are in the picture, are in src/studio.ts. If you add something that a person can point at, add it there too. A picture or sound that you change needs a new file name, or nobody sees the difference.",
};
/** What a version of such a game is loaded with. It is written into the folder of the version. */
const adapterWith = (names) => `import "./src/visual.ts";
${names ? 'import * as names from "./src/studio.ts";' : "const names = {};"}
import { adapt } from "./scripts/studio/any-game.ts";
export const studioGame = adapt(names);
`;

export class Refused extends Error {}

/** The message of the commit that a branch of an agent begins with. */
const START = "The files of the person, as they are, for the shared page";

/** The folder to open when none was named: that of the game where the command runs, or else the gatehouse, in a checkout of Arcane. */
export const folderFrom = (here) => existsSync(join(here, "src/visual.ts")) || !existsSync(join(ARCANE, GATEHOUSE.rules)) ? here : ARCANE;

function kindOf(folder) {
  if (existsSync(join(folder, GATEHOUSE.adapter)) && existsSync(join(folder, GATEHOUSE.rules))) return GATEHOUSE;
  const missing = ["src/visual.ts", "src/game.ts"].find((file) => !existsSync(join(folder, file)));
  if (missing) throw new Refused(`${folder} has no ${missing}. Start this in the folder of a game that "arcane new <name> --structured" made`);
  return OWN;
}

/** Open a project. `folder` is that of a game, or a checkout of Arcane for the gatehouse. `work` is for versions, and can be deleted at any time. */
export function openProject({ folder = ARCANE, work } = {}) {
  folder = resolve(folder);
  work ??= join(folder, ".arcane/studio");
  const kind = kindOf(folder);
  const isOwn = kind === OWN;
  /** Where the engine and the studio are taken from. A game has a copy of the engine, but the page has to fit its own. */
  const engine = isOwn ? ARCANE : folder;
  const versions = join(work, "versions");
  /** Where an agent works, a folder for each note. Inside of the game, so that it may write there without asking again. */
  const copies = join(work, "copies");
  const notes = join(folder, kind.notes);
  const index = join(work, "index");
  const { game } = kind;
  const isKnown = (args) => spawnSync("git", ["rev-parse", ...args], { cwd: folder, stdio: "ignore" }).status === 0;
  if (!isKnown(["--verify", "HEAD"])) {
    throw new Refused(`The page keeps the versions of a game with git, and ${folder} has no commit yet. Make one:\n\n  cd ${quoted(folder)}\n  ${isKnown(["--git-dir"]) ? "" : "git init && "}git add -A && git commit -m "Start"\n`);
  }
  mkdirSync(versions, { recursive: true });

  const git = (args, options = {}) => execFileSync("git", args, { cwd: folder, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["pipe", "pipe", "pipe"], ...options });
  /** From the root of the repository to the game, such as "games/cellar/". Empty if that is the same folder. */
  const prefix = git(["rev-parse", "--show-prefix"]).trim();
  // git takes the paths of a change from the root, whatever folder it runs in
  const under = prefix ? [`--directory=${prefix}`] : [];
  /** Whatever the person has set, a change is written so that git can read it again. Paths start at the folder of the game. */
  const diffOf = (...args) => git(["-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "diff", "--no-ext-diff", "--no-color", "--relative", ...args]);
  /** Runs git with an index of our own, so that what the person has staged stays as it is. */
  const aside = (args, input) => git(args, { env: { ...process.env, GIT_INDEX_FILE: index }, ...(input === undefined ? {} : { input }) });

  /** What a version needs, as far as it is there. git refuses names of files that it does not know. */
  const needs = (tree) => kind.needs.filter((path) => git(["ls-tree", "--name-only", tree, "--", path]) !== "");

  /** The code as it is now, with everything that is not committed, as a tree of git. */
  function snapshot() {
    // From the commit and not from the index of the person: git would then trust its times, and miss an edit within a second that keeps the size
    rmSync(index, { force: true });
    aside(["read-tree", "HEAD"]);
    aside(["add", "-A", "--", ...kind.needs.filter((path) => existsSync(join(folder, path)))]);
    return aside(["write-tree"]).trim();
  }

  /** Put the files of a tree in a folder, where Node can load them. The engine is a link, so that all versions share it. */
  function version(tree) {
    // Named after what it has. Other files of the project, and notes, do not make another version
    const listed = git(["ls-tree", "-r", tree, "--", ...kind.needs]).split("\n").filter((line) => !line.includes(`\t${kind.notes}/`)).join("\n");
    const adapter = isOwn ? adapterWith(/\tsrc\/studio\.ts$/m.test(listed)) : "";
    const id = createHash("sha256").update(listed).update(adapter && `${adapter}${engine}`).digest("hex").slice(0, 12);
    const target = join(versions, id);
    if (!existsSync(target)) {
      const next = `${target}.next`;
      rmSync(next, { recursive: true, force: true });
      mkdirSync(next, { recursive: true });
      // As a file, because the tar of macOS closes a pipe before it has read the zeros at the end, and Node then says EPIPE.
      // And as a name without a folder, because some tars take C: for the name of a computer
      const archive = join(next, "version.tar");
      execFileSync("git", ["archive", "-o", archive, tree, ...needs(tree)], { cwd: folder });
      execFileSync("tar", ["-xf", "version.tar"], { cwd: next });
      rmSync(archive);
      if (isOwn) {
        writeFileSync(join(next, kind.adapter), adapter);
        symlinkSync(join(engine, "scripts"), join(next, "scripts"), "junction");
      }
      symlinkSync(join(engine, "runtime"), join(next, "runtime"), "junction");
      renameSync(next, target);
    }
    return id;
  }

  /** Check that a version loads, in a process of its own, and ask where its rules are written. */
  function linesOf(id, what) {
    const script = `const { studioGame: { game } } = await import(${JSON.stringify(pathToFileURL(adapterOf(id)).href)});
      const { describeGame } = await import(${JSON.stringify(pathToFileURL(join(engine, "runtime/sim/index.ts")).href)});
      const { actions, systems, reactions } = describeGame(game);
      const lines = [["action", actions], ["system", systems], ["reaction", reactions]].flatMap(([kind, rules]) => rules.map(({ id, source }) => [kind + ":" + id, source]));
      console.log(JSON.stringify(Object.fromEntries(lines)));`;
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", new URL("./hooks.mjs", import.meta.url).href, "--input-type=module", "-e", script], { cwd: folder, encoding: "utf8", timeout: 30_000 });
    if (status !== 0) throw new Refused(`${what} ${/^\w*Error\b.*/m.exec(stderr)?.[0].replaceAll(`${join(versions, id)}/`, "") ?? stderr.trim()}`);
    // Where the folder of a version lies means nothing to anyone
    return Object.fromEntries(Object.entries(JSON.parse(stdout)).map(([rule, place]) => [rule, place?.split(`${game}/`).at(-1) ?? null]));
  }

  const describe = (tree, what = "The changed rules do not load.") => {
    const id = version(tree);
    return { id, rules: linesOf(id, what) };
  };

  /** What a change can do on the page: whether it reaches the rules, and which of its files the page never loads. */
  function reach(id, files) {
    const loadedBy = (path) => new Set([...collect([`code/${id}/${path.replace(/\.ts$/, ".js")}`], { project: engine, versions }).keys()].map((address) => fileOf(address).path));
    const code = files.filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file));
    const [rules, page] = [loadedBy(kind.rules), loadedBy(kind.adapter)];
    return { sameRules: !files.some((file) => rules.has(file)), unseen: code.filter((file) => !page.has(file)) };
  }

  /** The tree with these changes on top of another. Changes that are near each other are merged, as `git merge` does. */
  function apply(base, diffs) {
    aside(["read-tree", base]);
    for (const diff of diffs) {
      try {
        aside(["apply", "--cached", "--3way", "--whitespace=nowarn", ...under, "-"], diff);
      } catch (error) {
        throw new Refused(`The change does not fit the code as it is now. ${error.stderr.trim()}`);
      }
    }
    return aside(["write-tree"]).trim();
  }

  const adapterOf = (id) => join(versions, id, kind.adapter);
  const now = () => describe(snapshot(), "The game does not load.");

  return {
    folder, engine, work, versions, notesFolder: notes, game, isOwn, hint: kind.hint,

    /** The version that has these changes, for a page that brings them along. */
    with: (diffs) => describe(apply(snapshot(), diffs)),

    /**
     * How an agent gets a copy of the files as they are, with everything that is not committed, on a branch of its own.
     * The branch begins with a commit that has these edits, so that they are not a part of its change.
     */
    copyFor(note) {
      const start = git(["-c", "user.name=Arcane", "-c", "user.email=arcane@localhost", "commit-tree", snapshot(), "-p", "HEAD", "-m", START]).trim();
      let name = `note-${note}`;
      for (let i = 2; existsSync(join(copies, name)) || isKnown(["--verify", "--quiet", `refs/heads/${name}`]); i++) name = `note-${note}-${i}`;
      const place = join(copies, name);
      const run = `git -C ${quoted(folder)}`;
      return {
        branch: name, folder: join(place, prefix), make: `${run} worktree add -b ${name} ${quoted(place)} ${start.slice(0, 12)}`,
        remove: `${run} worktree remove --force ${quoted(place)} && ${run} branch -D ${name}`,
      };
    },

    /** The version that is in the files now. */
    now, adapterOf,

    /** Make a version from a change that nobody has accepted yet: a branch, or the text of a diff. */
    offer({ branch, diff }) {
      if ((branch === undefined) === (diff === undefined)) throw new Refused('Give "branch" or "diff"');
      if (branch !== undefined) {
        try {
          const end = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${branch}^{commit}`]).trim();
          const start = git(["log", "-1", "--format=%H", "--fixed-strings", `--grep=${START}`, `HEAD..${end}`]).trim();
          diff = diffOf("--binary", start ? `${start}..${end}` : `HEAD...${end}`);
        } catch {
          throw new Refused(`There is no branch "${branch}"`);
        }
        if (!diff.trim()) throw new Refused(`The branch "${branch}" has no change yet. Commit it there`);
      }
      if (!diff.trim()) throw new Refused("The change is empty");
      const base = snapshot();
      const tree = apply(base, [diff]);
      const files = diffOf("--name-only", base, tree).trim().split("\n").filter(Boolean);
      const other = files.find((file) => !kind.allows(file));
      if (other) throw new Refused(`A change can only be tried in ${kind.where}, and this one is also in ${other}`);
      if (files.length === 0) throw new Refused("The code of the person has this change already, so nothing would be different");
      const version = describe(tree);
      return { version, diff: diffOf("--binary", base, tree), files, ...reach(version.id, files) };
    },

    /** Put a change into the files of the person. It is not committed or staged, so `git diff` shows it. */
    keep({ diff, version: wanted }) {
      const base = snapshot();
      // The files may have been edited since the offer. So merge aside first, and then write what that changed
      git(["apply", "--whitespace=nowarn", ...under, "-"], { input: diffOf("--binary", base, apply(base, [diff])) });
      const version = now();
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
      return `${kind.notes}/${file}.json`;
    },
  };
}

/** For a shell. The two of Windows read a backslash as it is, and only double quotes in both of them. */
export const quoted = (path) => process.platform === "win32" ? (/^[\w.\\/@:+-]+$/.test(path) ? path : `"${path}"`)
  : /^[\w./@:+-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
