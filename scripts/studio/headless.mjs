// A session without a page: the same session.ts, in Node. An agent can do everything there but take pictures.
import { pathToFileURL } from "node:url";
import "./hooks.mjs";
import { createSession } from "./session.ts";

/** What session.ts needs, on the files of a project. */
export function projectForNode(files) {
  return {
    now: files.now(),
    notes: files.notes(),
    load: async (version) => (await import(pathToFileURL(files.adapterOf(version)).href)).studioGame,
    save: async (note) => files.save(note),
    offer: async (_, offer) => files.offer(offer),
    async keep(answer) {
      const { version, exact } = files.keep(answer);
      return { version, where: keptText(answer, exact) };
    },
  };
}

export const keptText = ({ files }, exact) => `In your files, not committed: ${files.join(", ")}${exact ? "" : ". They were edited since you tried it, so play once more"}`;

export const createHeadlessSession = (files) => createSession(projectForNode(files));
