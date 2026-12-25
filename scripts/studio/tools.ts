/** The tools of the shared page. A button of the page and a tool of the MCP server with the same name are one thing. */

type Field = Readonly<{ type: "string" | "integer" | "boolean" | "object"; description: string; enum?: readonly string[]; nullable?: true }>;
type Tool = Readonly<{
  name: string;
  description: string;
  fields: Readonly<Record<string, Field>>;
  required?: readonly string[];
  /** It changes what the person sees. */
  moves?: true;
}>;

const NOTE: Field = { type: "integer", description: "Number of the note. Default: the open one" };

const tools = [
  { name: "observe", description: "All that the page shows: the turn, the things and their state, the open note, what is being tried, and the last calls of the person and of agents", fields: {} },
  { name: "capture_frame", description: "The picture of the game as the person sees it, as PNG. It needs an open page", fields: {} },
  { name: "list_actions", description: "What the hero can do now, and what a tap on each thing would do", fields: {} },
  {
    name: "execute_action", moves: true, description: "Play one action, by the rules that a player follows. After going back, this starts a new line and keeps the old one",
    fields: {
      name: { type: "string", description: "Name of the action" }, args: { type: "object", description: "Its arguments" },
      tick: { type: "integer", description: "Refuse the action as stale if the page shows another turn" },
    }, required: ["name"],
  },
  { name: "pause", moves: true, description: "Stop the game, to point at things", fields: {} },
  { name: "resume", moves: true, description: "Play on from the turn that is shown", fields: {} },
  {
    name: "go_to", moves: true, description: "Show another turn. This stops the game",
    fields: { tick: { type: "integer", description: "The turn" }, line: { type: "integer", description: "The line of the timeline. Default: the one that is shown" } }, required: ["tick"],
  },
  {
    name: "point", moves: true, description: "Point at a thing: what it is, its state, and what changed it last. This stops the game",
    fields: { thing: { type: "string", nullable: true, description: 'ID of the thing, as in observe, such as "guard" or "upper(2,1)". Null: at nothing' } }, required: ["thing"],
  },
  { name: "write_note", moves: true, description: "Pin a note to what is pointed at and to this moment, or only to the moment", fields: { words: { type: "string", description: "What to say" } }, required: ["words"] },
  { name: "read_notes", description: "All notes with what they are about, and the answers. The files have more, such as the recording and a picture", fields: {} },
  { name: "open_note", moves: true, description: "Show a note and its moment", fields: { note: { ...NOTE, description: "Number of the note" } }, required: ["note"] },
  {
    name: "offer_change", description: "Answer a note with a change of the rules. The code of the person stays as it is until someone keeps the change",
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
  { name: "keep_version", moves: true, description: "Decide. Keeping the new version puts the change into the code, where git diff shows it. Keeping the old one drops the change", fields: { version: { type: "string", enum: ["old", "new", "A", "B"], description: "The version to go on with" } }, required: ["version"] },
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

const typeOf = (value: unknown): string => value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value;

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
