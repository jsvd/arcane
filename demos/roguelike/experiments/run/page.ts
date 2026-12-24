/** The page for the person who decides. The numbers come from the log and from playing its games again. The words are about `pause-4`. */
import { estimateMean } from "../../../../runtime/testing/estimate.ts";
import type { Estimate } from "../../../../runtime/testing/estimate.ts";
import { playCorpus } from "../../../../runtime/testing/corpus.ts";
import type { Experiment, PolicyId } from "../experiment.ts";
import { examplesOf, explainingPlan, playAgain, reportedRuns } from "./findings.ts";
import type { Example } from "./findings.ts";
import type { Log, Run } from "./harness.ts";
import { rooms } from "./playtest-data.ts";
import { pursuitWith } from "./pursuit.ts";

/** How many turns the runner of a run needed to get away, for each seed where it did. */
function escapes(experiment: Experiment, run: Run): number[] {
  const plan = explainingPlan(experiment, run.seeds.map(({ seed }) => seed));
  const { games } = playCorpus(pursuitWith(experiment, run.rules), { ...plan, policies: plan.policies.filter(({ id }) => id === "break-away") });
  return games.flatMap(({ measures }) => measures.turnsToGetAway ?? []);
}

export type Facts = ReturnType<typeof factsOf>;

/** Everything that the page and the report say in numbers. */
export function factsOf(experiment: Experiment, log: Log) {
  const [original, chosen] = reportedRuns(log);
  const damage = (run: Run, policy: PolicyId) => run.seeds.map(({ rows }) => rows.find(([id]) => id === policy)![3]);
  const lost = (policy: PolicyId) => {
    const [before, after] = [damage(original, policy), damage(chosen, policy)];
    return { before: estimateMean(before), after: estimateMean(after), change: estimateMean(after.map((value, i) => value - before[i])) };
  };
  const hit = (run: Run) => damage(run, "loiter").filter((value) => value > 0).length;
  const game = (run: Run, example: Example) => {
    const { recording, outcome } = playAgain(experiment, run.rules, example);
    return { outcome, turns: recording.ticks.length };
  };
  const examples = ([[original, chosen], [chosen, original]] as const).map(([mine, other]) =>
    examplesOf(mine, other).map((example) => ({ ...example, room: rooms.indexOf(example.seed) + 1, mine: game(mine, example), other: game(other, example) })));
  const away = (run: Run) => ({ share: run.result!.scores.disengageShare!, turns: escapes(experiment, run) });
  return {
    games: log.trials, seconds: log.seconds, starts: original.seeds.length, met: chosen.result!.effect!.n,
    away: { original: away(original), chosen: away(chosen) },
    stairs: lost("goal-seeking"), stumbling: lost("random-legal"), hit: { original: hit(original), chosen: hit(chosen) },
    examples: { original: examples[0], chosen: examples[1] },
    tuning: log.runs.filter(({ set, status, id }) => set === "tuning" && status === "finished" && id !== "baseline" && id !== experiment.control.id)
      .map((run) => ({ id: run.id, rules: run.rules, ...away(run) })),
  };
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const one = (value: number) => value.toFixed(1).replace("-", "−");
const signed = (value: number) => (value > 0 ? "+" : "") + one(value);
const change = ({ value, interval }: Estimate) => `${signed(value!)} (${interval!.map(signed).join(" to ")})`;

export function pageHtml({ games, starts, met, away, stairs, stumbling, hit, examples, tuning }: Facts, playLink: string): string {
  const turns = away.chosen.turns;
  const faster = tuning.find(({ id }) => id === "pause-2")!;
  const [win, loss, strange] = examples.original;
  const [, theirLoss, theirStrange] = examples.chosen;
  if (JSON.stringify([theirLoss.seed, theirLoss.policy]) !== JSON.stringify([theirStrange.seed, theirStrange.policy])) throw new Error("The words of the page are about another game");
  const row = (what: string, before: string, after: string) => `<tr><th>${what}<td>${before}<td>${after}`;
  return `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Should the skeleton rest?</title>
<link rel="icon" href="data:,">
<style>
:root { color-scheme: light dark; --ink: #1b2430; --soft: #566273; --line: #d5dbe2; --back: #fbfbf9; --mark: #0b6e66; }
@media (prefers-color-scheme: dark) { :root { --ink: #e8edf2; --soft: #a3b0be; --line: #2f3b48; --back: #10171f; --mark: #66ded1; } }
body { margin: 0 auto; max-width: 40rem; padding: 10px 14px; font: 13px/1.32 system-ui, sans-serif; color: var(--ink); background: var(--back); }
h1 { font-size: 20px; line-height: 1.15; margin: 0 0 3px; } h2 { font-size: 13px; margin: 8px 0 1px; } p { margin: 0 0 3px; }
a.play { display: block; margin: 7px 0; padding: 11px; border-radius: 8px; text-align: center; font-weight: 700; text-decoration: none; color: var(--back); background: var(--mark); }
table { width: 100%; border-collapse: collapse; } th, td { text-align: left; font-weight: 400; padding: 2px 6px 2px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
thead th { font-weight: 700; } td { white-space: nowrap; font-variant-numeric: tabular-nums; } small { font-size: 11.5px; color: var(--soft); }
</style>
<h1>Should the skeleton rest?</h1>
<p>You decide whether one enemy rule in the roguelike room changes. Nothing has changed yet. Play before you read on: the rest tells you what to look for.</p>
<a class="play" href="${playLink}">Play both first, without knowing which is which</a>
<p><b>Asked:</b> can players get away from the skeleton more often, while it stays dangerous?</p>
<p><b>Original:</b> it walks as fast as you. Once it is beside you, you cannot shake it off.<br>
<b>Proposed:</b> the same, but it takes no step in every 4th turn. It still hits if you stand beside it.</p>
<table><thead>${row(`<b>Scripted players, ${starts} new starts</b>`, "<b>Original</b>", "<b>Proposed</b>")}</thead><tbody>
${row("Got away after it had caught up", `${Math.round(away.original.share * met)} of ${met}`, `${Math.round(away.chosen.share * met)} of ${met}`)}
${row("Turns of running that took", "never", `${Math.round(mean(turns))} (${Math.min(...turns)} to ${Math.max(...turns)})`)}
${row(`HP lost on the way to the stairs<br><small>change ${change(stairs.change)}</small>`, one(stairs.before.value!), one(stairs.after.value!))}
${row(`HP lost when moving at random<br><small>change ${change(stumbling.change)}</small>`, one(stumbling.before.value!), one(stumbling.after.value!))}
${row("Hits someone who stands still", `${hit.original} of ${starts}`, `${hit.chosen} of ${starts}`)}
</tbody></table>
<p><small>Brackets after a change: 95% intervals. 128 of 128 means at least 97%. They cover other starts, not other players. You have 20 HP.</small></p>
<h2>Games, picked by a rule set before</h2>
<p><b>Win,</b> room ${win.room}, both: straight to the stairs in ${win.mine.turns} turns, unhurt. <b>Losses:</b> in room ${loss.room} the random hero dies in turn ${loss.mine.turns} of the original.
In room ${theirLoss.room} it dies in turn ${theirLoss.mine.turns} of the proposed one, which is also its <b>strangest</b> game: in the original that hero kills the skeleton and wins.
<b>Strangest original:</b> room ${strange.room}, dead in turn ${strange.mine.turns}, but in the proposed one it kills the skeleton.</p>
<h2>What the numbers cannot say</h2>
<p><b>Whether it is more fun.</b> And ${Math.round(mean(turns))} turns is a long run: the stairs are about 5 turns away, and two hits kill the skeleton. You may hardly notice the change.
Resting every 2nd turn also freed every hero, after ${Math.round(mean(faster.turns))} turns. On a tie the test takes the first one tried, and that was the smallest change.</p>
<h2>Your choice</h2>
<p><b>Apply it,</b> <b>leave the original,</b> or <b>test “every 2nd turn”</b> on new starts. If you felt no difference, take one of the last two. Applying is a small patch, but this room is the engine's reference, so 23 tests need new values. <small>${games.toLocaleString("en")} games. A skeleton that never attacks was rejected, as it should be.</small></p>
</html>
`;
}
