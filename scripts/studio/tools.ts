/** The tools of the shared page. A button of the page and a tool of the MCP server with the same name are one thing. */

type Field = Readonly<{ type: "string" | "integer" | "boolean" | "object" | "array"; description: string; enum?: readonly string[]; nullable?: true }>;
type Tool = Readonly<{
  name: string;
  description: string;
  fields: Readonly<Record<string, Field>>;
  required?: readonly string[];
  /** It changes what the page shows. On the page of a person, an agent can then only ask. */
  moves?: true;
}>;

const NOTE: Field = { type: "integer", description: "Number of the note. Default: the open one" };

const tools = [
  { name: "observe", description: "All that the page shows: the turn, the things and their state, the open note, what is being tried, the lines of the timeline with the rules each was played with, and the last calls of the person and of agents", fields: {} },
  { name: "capture_frame", description: "The picture of the game as the person sees it, as PNG. It needs an open page", fields: {} },
  { name: "list_actions", description: "What can be done now, and what a tap on each thing would do", fields: {} },
  {
    name: "execute_action", moves: true, description: "Play one action, by the rules that a player follows. After going back, this starts a new line and keeps the old one",
    fields: {
      name: { type: "string", description: "Name of the action" }, args: { type: "object", description: "Its arguments" },
      tick: { type: "integer", description: "Refuse the action as stale if the page shows another turn" },
    }, required: ["name"],
  },
  {
    name: "simulate_action", description: "Try a version on the side, from the moment of a note. The page does not change. Look at your own change with it, also before you offer it",
    fields: {
      note: { ...NOTE, description: "Number of the note" }, actions: { type: "array", description: 'What to play, such as [{"name":"wait"},{"name":"attack","args":{"target":"guard"}}]. Default: nothing' },
      version: { type: "string", enum: ["old", "new"], description: "The code as it is, or with the change that was offered. Default: new" },
      branch: { type: "string", description: "Or a change that was not offered yet, as a branch" }, diff: { type: "string", description: "The same, as git diff writes it" },
      earlier: { type: "boolean", description: "Start one turn before the note, to play the turn again that the person writes about" },
      picture: { type: "boolean", description: "Also return a PNG of the end. It needs an open page" },
    }, required: ["note"],
  },
  { name: "pause", moves: true, description: "Stop the game, to point at things", fields: {} },
  { name: "resume", moves: true, description: "Play on from the turn that is shown", fields: {} },
  {
    name: "go_to", moves: true, description: "Show another turn. This stops the game",
    fields: { tick: { type: "integer", description: "The turn" }, line: { type: "integer", description: "The line of the timeline. Default: the one that is shown" } }, required: ["tick"],
  },
  {
    name: "point", moves: true, description: "Point at a thing: what it is, its state, and what changed it last. This stops the game",
    fields: { thing: { type: "string", nullable: true, description: 'ID of the thing, as in observe, such as "guard". Or a place in the picture as in "place(50,20)", in percent from its left and its top, in games that have it. Null: at nothing' } }, required: ["thing"],
  },
  {
    name: "answer_agent", description: "Look at what an agent asks to show, or do not. Only for the person",
    fields: { look: { type: "boolean", description: "True: do what the agent asked for" } }, required: ["look"],
  },
  { name: "write_note", description: "Pin a note to what is pointed at and to this moment, or only to the moment", fields: { words: { type: "string", description: "What to say" } }, required: ["words"] },
  {
    name: "read_notes", description: "All notes: what they are about, whether they were answered, kept or dropped. With a number, one note with its picture and the diff of its answer. The files have more, such as the recording",
    fields: { note: { ...NOTE, description: "Number of the note. Default: all" } },
  },
  {
    name: "wait_for_news", description: "Wait until the person writes a note, or keeps or drops a change. Answers at once if that has happened since the last call",
    fields: { seconds: { type: "integer", description: "How long at most. Default and limit: 50" } },
  },
  { name: "open_note", moves: true, description: "Show a note and its moment", fields: { note: { ...NOTE, description: "Number of the note" } }, required: ["note"] },
  {
    name: "offer_change", description: "Answer a note with a change of the rules or the drawing. The code of the person stays as it is until someone keeps the change. The answer says whether old and new differ from the moment of the note, and what was tried",
    fields: {
      note: { ...NOTE, description: "Number of the note" }, words: { type: "string", description: "What the change does, in a sentence for the person" },
      branch: { type: "string", description: "A branch of git with the change" }, diff: { type: "string", description: "Or the change itself, as git diff writes it" },
    }, required: ["note", "words"],
  },
  {
    name: "try_change", moves: true, description: "Play a version from the moment of the note. Call it again for the other one",
    fields: {
      note: NOTE, version: { type: "string", enum: ["old", "new", "A", "B"], description: "Default: new. A and B when blind" },
      blind: { type: "boolean", description: "Call them A and B, and do not say which is which" }, again: { type: "boolean", description: "Start this version over from the moment" },
    },
  },
  { name: "keep_version", description: "Decide. On the page of a person only they can. Keeping the new version puts the change into the code, where git diff shows it. Keeping the old one drops the change", fields: { version: { type: "string", enum: ["old", "new", "A", "B"], description: "The version to go on with" } }, required: ["version"] },
  {
    name: "say_why", description: "Say what was wrong with a change that was dropped. Only for the person",
    fields: { words: { type: "string", description: "The reason, in a few words" }, note: { ...NOTE, description: "Number of the note. Default: the open one" } }, required: ["words"],
  },
] as const satisfies readonly Tool[];

export type ToolName = (typeof tools)[number]["name"];
export const TOOLS: readonly (Tool & { name: ToolName })[] = tools;

/** As the MCP server lists them. */
export const MCP_TOOLS = TOOLS.map(({ name, description, fields, required = [] }) => ({
  name, description,
  inputSchema: {
    type: "object", additionalProperties: false, required,
    properties: Object.fromEntries(Object.entries(fields).map(([key, { nullable, type, ...field }]) => [key, { type: nullable ? [type, "null"] : type, ...field }])),
  },
}));

const typeOf = (value: unknown): string => value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;

/** Say what is wrong with a call, or return null. */
export function problemWith(name: string, args: Readonly<Record<string, unknown>>): string | null {
  const tool = TOOLS.find((one) => one.name === name);
  if (!tool) return `There is no tool "${name}"`;
  for (const [key, value] of Object.entries(args)) {
    const field = tool.fields[key];
    if (!field) return `${name} does not take "${key}"${Object.keys(tool.fields).length ? `. It takes ${Object.keys(tool.fields).join(", ")}` : ""}`;
    if (value === undefined || (value === null && field.nullable)) continue;
    if (typeOf(value) !== field.type) return `"${key}" must be of the type ${field.type}`;
    if (field.type === "string" && !(value as string).trim()) return `"${key}" is empty`;
    if (field.enum && !field.enum.includes(value as string)) return `"${key}" must be ${field.enum.join(", ")}`;
  }
  const missing = tool.required?.find((key) => args[key] === undefined);
  return missing === undefined ? null : `"${missing}" is missing`;
}
