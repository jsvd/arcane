# A fresh agent makes the sounds of a game

For [#239](https://github.com/jsvd/arcane/issues/239), 26 December 2026. One run, so it shows that it can be done, and not how often.

An agent that had never seen the engine got the garden of the [trial for sculpting](sculpting-trial.md), without a sound, and the [guide for making sounds](../../templates/default/docs/making-sounds.md) somewhere in it. The task: steps on grass and on stones, a wooden gate, a spade on a stone, a jingle, something quiet for the night, a game that plays them, a test for it, and 20 seconds of playing as one file. It worked alone, without network, screen or loudspeaker. Model: Claude Sonnet 5.6.

| | |
| --- | --- |
| Time | 3 minutes 55 seconds |
| Tokens | 143,000, with all that it read |
| Made | 18 files of 7 sounds, from 150 lines of formulas |
| Changed after the numbers | Grass 4 times, stone 3 times |
| Checks | `arcane check` and its 11 tests passed |

**Nobody has heard them yet.** The maintainer listens, and what he says will stand here. The agent trusts the creak of the gate least: "it may sound like a ratchet or woodpecker".

**What the guide or the tool did not do**, and does now:

- The command to listen to a game failed for a game that imports `@arcane/runtime`. It needs `--import ./runtime/node.mjs`.
- Versions of one sound differed by 4 dB. They are made equally loud now.
- A sound for a loop faded at both ends, and so had a gap. `loop: true` joins them.
- Every new version of the engine made all pictures and sounds out of date. Only the files of the game count now.
