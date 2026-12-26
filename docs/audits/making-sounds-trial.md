# A fresh agent makes the sounds of a game

For [#239](https://github.com/jsvd/arcane/issues/239), 26 December 2026. One run, so it shows that it can be done, and not how often.

An agent that had never seen the engine got the garden of the [trial for sculpting](sculpting-trial.md), without a sound, and the [guide for making sounds](../../templates/default/docs/making-sounds.md) somewhere in it. The task: steps on grass and on stones, a wooden gate, a spade on a stone, a jingle, something quiet for the night, a game that plays them, a test for it, and 20 seconds of playing as one file. It worked alone, without network, screen or loudspeaker. Model: Claude Sonnet 5.6.

| | |
| --- | --- |
| Time | 3 minutes 55 seconds |
| Tokens | 143,000, with all that it read |
| Made | 17 files of 7 sounds, from 150 lines of formulas |
| Changed after the numbers | Grass 4 times, stone 3 times |
| Checks | `arcane check` and its 11 tests passed |

The agent trusted the creak of the gate least: "it may sound like a ratchet or woodpecker".

## What a person heard

The maintainer listened twice on 26 December, and was not told what each sound was before he had thought of something. One person, so this is a hint and no statistic. The sounds of the guide were among them.

| Sound | First | Made again |
| --- | --- | --- |
| Jingle, cricket, steps in grass | Right | |
| Boots on boards | So-so | **Right** |
| Steps on stone, a gate falls shut, a hammer on an anvil | Wrong | So-so |
| An old door | Wrong | Wrong: "coconuts", and an odd click at the end |
| A spade on a stone | So-so | Wrong: "a ton of static noise" |
| A gate opens | So-so: "a balloon being stretched" | Not judged |
| Steps on gravel, steps on earth | | Wrong. Earth was "a wooden board with a lot of echo" |

**The second round** was fitted to 27 recordings of steps, knocks and creaking doors from [ESC-50](https://github.com/karolpiczak/ESC-50) (CC BY-NC). They were measured and are not in this repository. Wood, stone and metal got dozens of uneven tones in place of three to five, creaks became uneven clicks with pauses, and steps got a heel and a ball of the foot.

**By the numbers, all steps and the door were then like the recordings:** how the energy spreads over six ranges of pitch, how fast it dies, and how many clicks there are. Two of them sounded right or nearly so, and three were wrong. So these numbers find what is certainly wrong, and do not tell that something is right.

**What followed:** `body()` with many tones, `burst()` and the step on boards stayed. The blocks for creaks, gravel, earth and stone were thrown away. The guide sends you to recordings for these, and the rule for that was written before the second round.

**What the guide or the tool did not do**, and does now:

- The command to listen to a game failed for a game that imports `@arcane/runtime`. It needs `--import ./runtime/node.mjs`.
- Versions of one sound differed by 4 dB. They are made equally loud now.
- A sound for a loop faded at both ends, and so had a gap. `loop: true` joins them.
- Every new version of the engine made all pictures and sounds out of date. Only the files of the game count now.
