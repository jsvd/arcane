/** A page without a picture that plays recordings of whole games. check-browser.mjs calls it. */
import { onFrame } from "../../runtime/rendering/index.ts";
import { decodeRecording } from "../../runtime/sim/index.ts";
import { traces } from "../parity/traces.ts";

/** Play a recording of another host here, and make the same run here. Null if every tick is the same. */
(globalThis as any).__replay = (name: string, text: string): string | null => {
  const { ticks } = decodeRecording(text);
  const { checked, divergence } = traces[name].replay(text);
  if (divergence) return divergence.message;
  if (checked !== ticks.length + 1) return `Only ${checked} of ${ticks.length + 1} worlds were compared`;
  const mine = decodeRecording(traces[name].record()).ticks;
  const tick = ticks.findIndex((actions, i) => JSON.stringify(actions) !== JSON.stringify(mine[i]));
  return tick < 0 && mine.length === ticks.length ? null : `Tick ${tick + 1}: the hosts disagree on which actions are allowed`;
};
onFrame(() => {});
