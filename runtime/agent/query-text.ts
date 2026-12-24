// The answers of queries.ts and ask.ts as short text. It says less than the JSON, but never leaves out that
// something is unknown, approximate or cut.
import type { ExplainedChange } from "./ask.ts";
import type { Impact, Overview, Writers } from "./queries.ts";

const at = (source: string | null): string => `  ${source ?? "line unknown"}`;
const values = (value: unknown): string => {
  const text = JSON.stringify(value) ?? "nothing";
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
};

const wholeLine = (reads: readonly { path: string; whole?: true }[]): string[] => {
  const whole = reads.filter((read) => read.whole).map(({ path }) => path);
  return whole.length > 0 ? [`took whole, so it may use anything in: ${whole.join(", ")}`] : [];
};

/** A heading and its lines. An empty part says so, because "none seen" is an answer. */
function part(title: string, lines: readonly string[], more = 0, none = "none"): string {
  if (lines.length === 0) return `${title}: ${none}`;
  return [title + ":", ...lines.map((line) => `  ${line}`), ...(more ? [`  ... ${more} more`] : [])].join("\n");
}

const unknownPart = (unknown: Overview["unknown"], more = 0): string =>
  part("Unknown", unknown.map(({ about, reason }) => `${about}: ${reason}`), more);

export function _overviewText(view: Overview): string {
  const { more = {} } = view;
  const argsOf = (args: Overview["actions"][number]["args"]): string =>
    Object.entries(args).map(([name, field]) => `${name}: ${typeof field === "string" ? field : field.join("|")}`).join(", ");
  return [
    `${view.game}, revision ${view.revision}, ${view.turnBased ? "turn-based" : view.tickRate ? `${view.tickRate} ticks per second` : "no fixed ticks"}${at(view.source)}`,
    part("Actions", view.actions.map(({ id, args, description, source }) => `${id}(${argsOf(args)}): ${description}${at(source)}`), more.actions),
    part("Then systems, in order", view.systems.map(({ id, source }) => `${id}${at(source)}`), more.systems),
    part("Events", view.events.map(({ id, emitters, reactions }) => `${id}: from ${emitters.join(", ") || "unknown"}` +
      (reactions.length > 0 ? `, then ${reactions.map((reaction) => `${reaction.id}${at(reaction.source)}`).join(", ")}` : "")), more.events),
    ...(view.modifiable.length > 0 ? [part("Values that can be modified", view.modifiable.map(({ id, askers, modifiers }) =>
      `${id}: asked by ${askers.join(", ") || "nobody seen"}` +
      (modifiers.length > 0 ? `, changed by ${modifiers.map((modifier) => `${modifier.id}${at(modifier.source)}`).join(", then ")}` : "")), more.modifiable)] : []),
    part("Invariants", view.invariants.map(({ id, description, source }) => `${id}: ${description}${at(source)}`), more.invariants),
    part("Views", view.views.map(({ id, source }) => `${id}${at(source)}`), more.views),
    part("Fields, as seen in the runs. Rules that only copied an object are not listed as readers", view.fields.map(({ path, writers, readers }) =>
      `${path}: written by ${writers.join(", ") || "nobody seen"}; read by ${readers.join(", ") || "nobody seen"}`), more.fields, "nobody seen"),
    part("Runs", view.runs.map(({ id, ticks, test }) => `${id}: ${ticks} ticks, ${test ?? "no test"}`), more.runs),
    part("Problems", view.problems, more.problems),
    unknownPart(view.unknown, more.unknown),
  ].join("\n");
}

export function _writersText({ field, writers, unknown, more = {} }: Writers): string {
  return [
    part(`Seen to write ${field}`, writers.flatMap(({ by, source, runs, tests, reads, more }) => [
      `${by}${at(source)}  runs ${runs.join(", ")}  tests ${tests.join(", ") || "none named"}`,
      ...reads.filter(({ whole }) => !whole).map(({ path, at: line }) => `  reads ${path}${at(line)}`),
      ...wholeLine(reads).map((text) => `  ${text}`),
      ...(more?.reads ? [`  ... ${more.reads} more reads`] : []),
    ]), more.writers, "nobody"),
    unknownPart(unknown, more.unknown),
  ].join("\n");
}

export function _explanationText({ field, tick, attribution, from, to, writes, frames, run, unknown, more }: ExplainedChange): string {
  const chain = (causes: ExplainedChange["writes"][number]["causes"]): string => causes.flatMap(({ by, action, event }) => {
    if (action) return [`${by} ${values({ ...action, type: undefined })}`];
    return event ? [`${event.type} ${values(event.values)}`, by] : [by];
  }).join(" > ");
  return [
    `${field}${tick === null ? "" : ` at tick ${tick}`}${run === null ? "" : ` of run ${run}`}: ${values(from)} -> ${values(to)}, attribution ${attribution}`,
    ...writes.flatMap(({ by, before, after, causes, modified = [], reads, more }) => [
      `  ${values(before)} -> ${values(after)}  ${by ?? "outside every rule"}${by ? at(causes.at(-1)?.source ?? null) : ""}`,
      ...(causes.length > 1 || causes[0]?.action ? [`    because ${chain(causes)}`] : []),
      ...modified.map((one) => `    ${one.by} made ${one.of} ${values(one.about)} ${values(one.before)} -> ${values(one.after)}${at(one.source)}`),
      ...(reads ?? []).filter(({ whole }) => !whole).map((read) => `    read ${read.path}${"value" in read ? ` = ${values(read.value)}` : ""}${at(read.at)}`),
      ...wholeLine(reads ?? []).map((text) => `    ${text}`),
      ...(more ? [`    ... ${more.reads} more reads`] : []),
    ]),
    ...(more ? [`  ... ${more.writes} more changes`] : []),
    `Frames: ${frames ? `${frames.first} to ${frames.last}${frames.hidden ? ", hidden" : ""}` : "unknown"}`,
    part("Unknown", unknown),
  ].join("\n");
}

export function _impactText(impact: Impact): string {
  const { more = {}, tests } = impact;
  const reached = ({ by, distance, via, source }: Impact["possible"][number]): string => `${distance} ${by} via ${via}${at(source)}`;
  return [
    `Impact of ${impact.target}${impact.source ? at(impact.source) : ""}. Numbers say through how many rules.`,
    part("Made by", impact.producers.map(({ by, basis, source }) => `${by}, ${basis}${at(source)}`), more.producers, "nobody seen"),
    part("Used by", impact.consumers.map((entry) => `${reached(entry)}${entry.basis === "observed" ? "" : `, ${entry.basis}`}`), more.consumers, "nobody seen"),
    part("Invariants", impact.invariants.map(reached), more.invariants, "none seen"),
    part("Events", impact.events.map(({ id, distance, by, basis }) => `${distance} ${id} from ${by}, ${basis}`), more.events, "none seen"),
    part("Fields", impact.fields.map(({ path, distance, by }) => `${distance} ${path} by ${by}`), more.fields, "none seen"),
    part("May use it, took it as part of something larger", impact.possible.map(reached), more.possible),
    ...(impact.cycles.length > 0 ? [part("Loops", impact.cycles, more.cycles)] : []),
    part("Tests to run first, an approximate choice", tests.candidates.map(({ test, runs, distance, because }) =>
      `${distance} ${test} plays ${because} in ${runs.join(", ")}`), more.tests, "none known"),
    `  ${tests.note}.`,
    unknownPart(impact.unknown, more.unknown),
  ].join("\n");
}
