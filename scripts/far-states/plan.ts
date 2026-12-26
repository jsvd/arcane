/**
 * What the study of #209 plays. Committed before its first run and not changed after it.
 *
 * precheck.mjs chose the defects and the length of random games, with seeds 101 to 120 and random play alone. In the
 * same 20 seeds random play found the defect of the encounter 6 times, of the battler 3 times and of the generated
 * roguelike twice.
 *
 * THE RULE: `checkFarStates` goes into the engine if `far` finds the defect in at least twice as many of the ten seeds
 * as `random`, and at least once, in two of the three games. `sample` does not count for the rule.
 */

/** Steps of each run. Every way gets as many. */
export const STEPS = 20_000;
export const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Plan = Readonly<{
  /** One of the subject's, by name. */
  defect: string;
  /** Longest random game, in steps. */
  length: number;
  /** A play by hand that gets to the defect with its last step. This one game shows that it can be reached. */
  seed: number;
  play: readonly (readonly Readonly<Record<string, unknown>>[])[];
}>;

const KEYS: Record<string, Readonly<Record<string, unknown>>> = {
  u: { type: "move", direction: "up" }, d: { type: "move", direction: "down" },
  l: { type: "move", direction: "left" }, r: { type: "move", direction: "right" },
  e: { type: "equip" }, f: { type: "focus" }, s: { type: "startTurn" }, n: { type: "endTurn" },
};
const play = (keys: string) => [...keys].map((key) => [KEYS[key]]);

export const PLAN: Readonly<Record<"encounter" | "battler" | "generated", Plan>> = {
  encounter: {
    defect: "in the far corner from below, skeleton dead, sword drawn, Focus begun the turn before, 16 HP or more",
    length: 400,
    seed: 1,
    // Draw the sword, meet the skeleton and hit it twice. Then to the corner, Focus, and up
    play: play("errr" + "rr" + "rrurrr" + "fu"),
  },
  battler: {
    defect: "a reshuffle from turn 90 on loses a card",
    length: 400,
    seed: 1,
    // Nobody plays a card for 90 turns. Player 1 shuffles in turn 91
    play: play("sn".repeat(90) + "s"),
  },
  generated: {
    defect: "enemy_20, a goblin 41 steps away, runs into the hero after it was hit",
    length: 1600,
    seed: 1,
    // Down through a goblin and a skeleton, on past a rat, and right to the goblin in the third room
    play: play("d".repeat(20) + "r" + "d".repeat(9) + "r".repeat(13)),
  },
};
