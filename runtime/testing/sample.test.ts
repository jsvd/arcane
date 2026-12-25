import { encounter } from "../../demos/roguelike/encounter.ts";
import { encounterEvidence } from "../../demos/roguelike/encounter-manifest.ts";
import { defineGame, describeGame } from "../sim/index.ts";
import type { GameManifest, ManifestOptions } from "../sim/index.ts";
import type { AnyGame } from "../sim/types.ts";
import { assert, describe, it } from "./harness.ts";
import { sampleGame } from "./sample.ts";

/** A chest that opens only with a key from the other end of a corridor, too far for one random walk. */
const vault = defineGame({
  id: "vault", turnBased: true,
  events: { opened: { by: "string" }, creaked: {} },
  setup: () => ({ at: 0, key: false, open: false, steps: 0 }),
  actions: {
    go: { description: "Walk", args: { way: ["left", "right"] }, run: (s, { way }) => ({ ...s, at: Math.max(0, Math.min(24, s.at + (way === "right" ? 1 : -1))) }) },
    take: { description: "Take the key", available: (s) => (s.at === 24 && !s.key) || "Nothing here", run: (s) => ({ ...s, key: true }) },
    open: {
      description: "Open the chest", available: (s) => (s.at === 0 && s.key && !s.open) || "It is locked",
      run(s, _args, ctx) {
        ctx.emit("opened", { by: "hero" });
        return { ...s, open: true };
      },
    },
    pray: { description: "Never possible", available: () => "There is no altar", run: (s) => s },
  },
  systems: [{ id: "count", run: (s) => ({ ...s, steps: s.steps + 1 }) }],
  reactions: [{ id: "creak", on: "opened", run(s, _event, ctx) { ctx.emit("creaked"); return s; } }],
});
const idle = (manifest: GameManifest) => manifest.unknown.map(({ about }) => about).filter((about) => !about.startsWith("game:"));
const links = ({ paths }: GameManifest, kind: "readers" | "writers") => paths.flatMap(({ path, [kind]: list }) => (list as readonly { by: string }[]).map(({ by }) => `${path} ${by}`));
const manifestOf = (game: AnyGame) => describeGame(game, { runs: sampleGame(game, { seed: 1 }).runs } as ManifestOptions<AnyGame>);

describe("sampleGame", () => {
  it("goes on from what is new, so it opens a chest at the end of a way there and back", () => {
    assert.deepEqual(idle(manifestOf(vault)), ["action:pray", "guard:pray"]);
  });

  it("finds all that the runs of the roguelike encounter show", () => {
    const { runs } = encounterEvidence();
    const [byHand, sampled] = [describeGame(encounter, { runs }), manifestOf(encounter)];
    assert.deepEqual(idle(sampled).filter((about) => !idle(byHand).includes(about)), []);
    for (const kind of ["readers", "writers"] as const) {
      const found = new Set(links(sampled, kind));
      assert.deepEqual(links(byHand, kind).filter((link) => !found.has(link)), []);
    }
  });

  it("gives the same games every time, and keeps few", () => {
    const [first, second] = [sampleGame(vault, { seed: 1 }), sampleGame(vault, { seed: 1 })];
    assert.deepEqual(first, second);
    assert.ok(Object.keys(first.runs).length <= 3, String(Object.keys(first.runs)));
  });

  it("says what it could not play", () => {
    const { runs, gaps } = sampleGame(defineGame({
      id: "bank", setup: () => ({ gold: 5 }),
      actions: {
        pay: { description: "Pay", args: { amount: "int" }, run: (s, { amount }) => ({ gold: s.gold - amount }) },
        rob: { description: "Rob", run: () => { throw new Error("alarm"); } },
      },
    }), { seed: 1 });
    assert.deepEqual(gaps.map((gap) => gap.replace(/Action.*alarm|.*alarm/, "alarm")), ["pay was not played: declare `choices` for amount", "alarm"]);
    assert.deepEqual(Object.keys(runs), []);
  });
});
