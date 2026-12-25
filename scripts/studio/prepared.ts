/** The files behind a page without a server: versions and answers that were made when the page was built. Nothing leaves the page. */
import type { StudioGame } from "./game.ts";
import type { Note } from "./notes.ts";
import type { Project, Version } from "./session.ts";

/** What scripts/studio/build.mjs writes. */
export type Prepared = Readonly<{
  /** By the things that the changes are about, in the order of `answers`: "", "guard", "guard+bat". */
  versions: Readonly<Record<string, Version>>;
  answers: readonly Readonly<{ thing: string; words: string; diff: string; files: readonly string[] }>[];
}>;
export type Storage = Readonly<{ get(name: string): string | null; set(name: string, text: string): void }>;

const { fetch, URL } = globalThis as any;

export async function openPreparedProject(load: (version: string) => Promise<StudioGame>, storage: Storage) {
  const { versions, answers }: Prepared = await (await fetch(new URL("../../prepared.json", (import.meta as any).url))).json();
  const saved: { kept: string[]; notes: Note[] } = JSON.parse(storage.get("files") ?? '{"kept":[],"notes":[]}');
  const notes = new Map(saved.notes.map((note) => [note.id, note]));
  let { kept } = saved;
  const versionWith = (things: readonly string[]): Version => versions[answers.map(({ thing }) => thing).filter((thing) => things.includes(thing)).join("+")];
  // Pictures are for agents, and too large to keep here
  const write = () => storage.set("files", JSON.stringify({ kept, notes: [...notes.values()].map((note) => ({ ...note, picture: null })) }));
  const answerTo = (diff: string | undefined) => answers.find((answer) => answer.diff === diff)!;

  const project: Project = {
    now: versionWith(kept), notes: saved.notes, load,
    async save(note) {
      notes.set(note.id, note);
      write();
      return null;
    },
    async offer(_, { diff }) {
      const { thing, files } = answerTo(diff);
      if (kept.includes(thing)) throw new Error("You kept this prepared change already");
      return { version: versionWith([...kept, thing]), diff: diff!, files, prepared: true };
    },
    async keep({ diff }) {
      kept = [...kept, answerTo(diff).thing];
      write();
      return { version: versionWith(kept), where: "Kept in this page only, because it has no code behind it. With the local server, the change would be in your files now" };
    },
  };
  return {
    ...project,
    /** The prepared answer for what a note is about, whatever it says. */
    answerFor({ about: { thing } }: Note): { words: string; diff: string } | null {
      const answer = answers.find((one) => one.thing === thing && !kept.includes(one.thing));
      return answer ? { words: answer.words, diff: answer.diff } : null;
    },
  };
}
