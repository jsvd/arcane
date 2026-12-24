import { registerAgent } from "../../../runtime/agent/index.ts";

type State = { log: string[]; count: number; names: Record<string, number>; broken: boolean };

let state: State = { log: [], count: 0, names: { "it's": 1 }, broken: false };

registerAgent<State>({
  name: "protocol-fixture",
  getState: () => {
    if (state.broken) throw new Error('getState "broke"\non two lines');
    return state;
  },
  setState: (s) => { state = s; },
  describe: (s, opts) => `count=${s.count} verbosity=${opts.verbosity ?? "none"}`,
  actions: {
    say: {
      description: "Append args.text to the log",
      handler: (s, args) => ({ ...s, log: [...s.log, String(args.text ?? "nothing")], count: s.count + 1 }),
    },
    fail: {
      description: "Always throws",
      handler: () => { throw new Error('bad "target"\nsecond line'); },
    },
    breakState: {
      description: "Make getState throw from now on",
      handler: (s) => ({ ...s, broken: true }),
    },
  },
});
