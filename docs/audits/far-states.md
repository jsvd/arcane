# Going back to far states against plain random play

For [#209](https://github.com/jsvd/arcane/issues/209), 25 December 2026.

**`checkFarStates` does not go into the engine.** The rule asked that it finds a planted defect at least twice as often as `checkRandomPlay` in two of three games. It did so in one, with 2 of 10 seeds against 1. In the other two neither found the defect in any seed.

The idea is not dead. It reached more kinds of situations in two games, and after the count it looked better for defects at some distance in the dungeon and much worse for those late in a long card game. See [after the count](#after-the-count).

## Setup

The prototype follows [Go-Explore](https://arxiv.org/abs/2209.00570). The game names the kind of a situation with `cell`. One world is kept for each kind, the one that took the fewest steps. A seeded dice picks a kind that was seldom seen, and 20 random steps go on from there. One time in ten a new game begins instead.

| Way | What it is |
| --- | --- |
| random | `checkRandomPlay` as it is |
| far | The [prototype](../../scripts/far-states/far.ts). It picks actions as `checkRandomPlay` does |
| sample | The way of [`sample.ts`](../../runtime/testing/sample.ts), with other seeds, more steps and no time limit. It has its own idea of what is new. It does not count for the rule |

All get 20,000 steps and the seeds 1 to 10. All three games are made with `defineGame`, so none had to be replaced.

| Game | Kind of situation | Planted defect | Shown by hand in |
| --- | --- | --- | ---: |
| [Encounter](../../demos/roguelike/encounter.ts) | Place, weapon, skeleton alive or not | The hero walks into the wall in the far corner, if the skeleton is dead, the sword drawn, Focus began the turn before and 16 HP are left | 14 steps |
| [Card battler](../../demos/card-battler/card-battler.ts) | Phase, player, HP of both in fives | From turn 90 on, a reshuffle loses a card | 181 steps |
| [Generated roguelike](../../demos/roguelike/generated.ts), dungeon 1 | Place, number of defeated enemies | One goblin 41 steps away runs into the hero after it was hit | 43 steps |

An invariant that the game already had notices each of them.

**How the defects were chosen.** Each game got a list of defects from deep to shallow. Random play alone tried them, with 20 other seeds and with games of up to 100, 400 and 1,600 steps. The study took the deepest one that the best length found in 2 to 7 of 20 seeds: 6 in the encounter, 3 in the battler, 2 in the dungeon. It also gave random play that length, which is 400, 400 and 1,600.

The first version of this choice allowed up to 10 of 20, and random play found the deepest defect of the encounter 10 times. Twice as often would then have been always. So two deeper defects were added and the limit was lowered, before the prototype had played any of the three games.

Defects, kinds, steps and seeds were committed in `cd0a7fb` and pushed before the first counted run. The length of 20 steps was tried on two other games, the key puzzle and the gatehouse.

## Results

Node 24.24.0, Linux x64.

| Game | Way | Kinds, median (range) | Defect found |
| --- | --- | ---: | ---: |
| Encounter | random | 102 (98–105) | 1 of 10 |
| | far | 172.5 (165–182) | 2 of 10 |
| | sample | 96.5 (92–104) | 1 of 10 |
| Card battler | random | 156 (156–156) | 0 of 10 |
| | far | 156 (156–156) | 0 of 10 |
| | sample | 156 (156–156) | 0 of 10 |
| Generated | random | 451 (339–542) | 0 of 10 |
| | far | 710 (570–956) | 0 of 10 |
| | sample | 300.5 (283–361) | 0 of 10 |

Kinds were counted in the game without the defect.

```sh
node scripts/far-states/precheck.mjs                                        # how the defects were chosen
node scripts/far-states/study.mjs > /tmp/study.jsonl                        # the counted runs, an hour on a busy computer
node scripts/far-states/study.mjs --table scripts/far-states/results/study.jsonl
```

A [test](../../scripts/far-states/far.test.mjs) checks that each way does the same twice for one seed, that the plays by hand get to the defects, and that the prototype finds all 59 states of the key puzzle.

## Why

- **Battler.** Everyone reached the same 156 kinds, so `cell` had nothing left to lead to. The defect waits for a late turn, and `cell` does not name the turn. Keeping the world with the fewest steps even pulls the search back to early turns.
- **Generated roguelike.** It got to more places, but the goblin is behind several fights and 41 steps of corridor. 20,000 steps are not enough for any of the ways.
- **Encounter.** The kind says nothing about HP or Focus, and the defect needs both.

An author who knows the defect would write another `cell`. Nobody knows it before.

## After the count

This does not count for the rule. The other two ways played the 20 seeds of the choice too, with the whole list of defects. Some of it, in seeds of 20, with random play at its best length:

| Defect | Random | Prototype |
| --- | ---: | ---: |
| Encounter: the chosen one | 6 | 9 |
| Encounter: in the far corner, with Focus on and 12 HP or more | 15 | 19 |
| Card battler: a reshuffle from turn 20 on | 20 | 20 |
| Card battler: from turn 30 on | 20 | 0 |
| Card battler: from turn 70 on | 11 | 0 |
| Dungeon: the skeleton 25 steps away | 12 | 14 |
| Dungeon: the goblin 33 steps away | 0 | 9 |
| Dungeon: the skeleton 35 steps away | 3 | 8 |
| Dungeon: any of the 13 enemies from 42 steps on | 0 | 0 |

- **For places at a middle distance the prototype was better**, for those with a kind that names the place.
- **For long games it was much worse.** It found nothing from turn 30 on. Random play still found it every time from turn 50 on.
- **The three chosen defects** were found in 7 of all 30 seeds by random play and 11 by the prototype in the encounter, 3 and 0 in the battler, 2 and 2 in the dungeon. That is twice as often in none of the games.
- **Longer random games are the cheap gain.** With the same 20,000 steps, a goblin 22 steps away was found in 0 of 20 seeds by games of 100 steps, in 3 by games of 400 and in 10 by games of 1,600. The default of `checkRandomPlay` is 50.

All of it is in [results](../../scripts/far-states/results).

## Limits

- **Ten seeds are few for defects this rare.** At the rates of the choice, random play finds one or two in ten seeds, and none is common. Two zeros say that both ways are weak here, and not that they are equal. 2 against 1 is no evidence of a difference either.
- One person chose the defects and wrote `cell`, though before any run. One dungeon, one defect for each game and one number of steps were counted.
- Other settings of the prototype were not tried on these games: another length, another rule for which world to keep, or a finer `cell`.
- All three ways are samples. A defect that none of them found was still reached by hand.

## What would change this

A new study, with a rule set before it: defects that random play finds in about a quarter of the seeds, at least 30 seeds, and several defects for each game. The numbers above are a reason to look at games with places first. They cannot be its evidence, because they gave the idea.
