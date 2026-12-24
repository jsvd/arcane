// A game without rules for `step`. Agents can look at it and press keys, and nothing else.
import { registerAgent } from "../../../runtime/agent/index.ts";

registerAgent({ name: "plain-fixture", probes: { hp: () => 10 } });
