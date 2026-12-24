import { registerAgent } from "../../../runtime/agent/index.ts";
import { createWorld, defineGame } from "../../../runtime/sim/index.ts";

type State = { log: string[]; count: number; names: Record<string, number>; broken: boolean };

const add = (s: State, text: string): State => ({ ...s, log: [...s.log, text], count: s.count + 1 });

const game = defineGame({
  id: "protocol-fixture",
  revision: 1,
  setup: (): State => ({ log: [], count: 0, names: { "it's": 1 }, broken: false }),
  actions: {
    say: { description: "Append args.text to the log", args: { text: "string" }, run: (s, { text }) => add(s, text) },
    nod: { description: "Append a word of its own", run: (s) => add(s, "nods") },
    label: {
      description: "Take arguments whose names a request uses too",
      args: { name: "string", id: "int", text: "string" },
      run: (s, { name, id, text }) => add(s, `${name} ${id} ${text}`),
    },
    fail: { description: "Always throws", run: () => { throw new Error('bad "target"\nsecond line'); } },
    breakState: { description: "Make every look at the state throw from now on", run: (s) => ({ ...s, broken: true }) },
  },
});

let live = createWorld(game, { seed: 1 });
registerAgent({
  game,
  world: () => {
    if (live.state.broken) throw new Error('The world "broke"\non two lines');
    return live;
  },
  commit: ({ world }) => { live = world; },
  describe: (s, opts) => `count=${s.count} verbosity=${opts.verbosity ?? "none"}`,
});
