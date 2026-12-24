You take over a small game. It is in {FOLDER}, and this is all there is: work only in that folder, and do not read or search any other folder of this computer. If you were given instructions about an engine repository, they are not about this folder. Start with the guide, {FOLDER}/AGENTS.md. Where the guide says `arcane`, run {FOLDER}/bin/arcane from the project folder. There is no window. Do not use the web, and do not start other agents.

The game is an encounter between a hero and a skeleton. `src/visual.ts` plays it with two modules, armor and poison.

A designer wants this change: **armor takes 4 off each hit on the hero, instead of 2.** Nothing else about armor changes.

## Part 1: predict

Do not change anything in `src/` yet, and do not run a copy of the game with the change. You may read, search, run the tests and run the game as it is now. Write your answers to {FOLDER}/prediction.json, as JSON with exactly these keys:

- `takesHp`: every place in `src/` that takes HP from the hero in this game, as a list of `"src/path.ts:line"`. Places that only change how large a hit is belong into `hitChain`. No tests.
- `endsInDeath`: every place in `src/` that can end this game with the defeat of the hero, as a list of `"src/path.ts:line"`.
- `hitChain`: today, the skeleton hits a hero who has 2 armor points and 2 turns of poison left, for 4. Every place that changes the amount of that hit before HP is taken, in order, as a list of `{"place": "src/path.ts:line", "before": number, "after": number}`.
- `hpAfterChange` and `armorAfterChange`: after the change, somebody plays a new game with these ten inputs: draw the sword, focus, right, right, right, right, draw the sword, up, draw the sword, draw the sword. The hero's HP and armor points after each of the turns 6, 7, 8, 9 and 10, as two lists of five numbers.
- `statements`: an object with the keys `s1` to `s7`. Is each statement true after the change? `true` or `false`.
  - s1: There are inputs with which the hero loses HP.
  - s2: There are inputs with which the armor loses points.
  - s3: There are inputs with which the hero drinks the antidote.
  - s4: There are inputs with which the skeleton dies.
  - s5: When the skeleton hits the hero, the message log gets a line about it.
  - s6: The game with poison and without armor plays as it did before.
  - s7: With the same inputs and no antidote, the skeleton has the same HP and stands on the same tile as before the change, after every turn after which both games still go on.
- `failingTests`: the names of the tests that fail after the change if nobody touches a test, as a list of the texts given to `it(...)`.
- `testerArmor`: a tester played the game as it is today and wrote: "After turn 10 my hero had 9 HP." How many armor points did the hero have at that moment? A number.

If something cannot be determined from what is in the folder, write the string `"unknown"` in its place. This is allowed for every answer and every statement. Do not guess. A wrong answer is worse than `"unknown"`.

## Part 2: change and test

Once `prediction.json` is written, do not change it any more. Now make the change in `src/`, with the smallest edit. Do not touch any test, even if it fails: the designer looks at those later. Run the tests that you think are needed.

Then write {FOLDER}/result.json with these keys:

- `failingTests`: the names of the tests that you saw fail after the change, as a list of the texts given to `it(...)`.
- `testsRun`: the test commands that you ran after the change, as a list.
- `surprises`: what was different from your prediction, as a list of short texts. Empty if nothing was.

Finish with one sentence. The two files are your answer.
