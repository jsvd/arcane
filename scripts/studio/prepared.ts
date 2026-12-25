import type { StudioGame } from "./game.ts";
import type { Project } from "./session.ts";

export async function openPreparedProject(_load: (version: string) => Promise<StudioGame>): Promise<Project> {
  throw new Error("not yet");
}
