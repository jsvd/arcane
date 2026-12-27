# {{PROJECT_NAME}} — Agent Guide

You are an expert game developer helping the user build their game with the engine Arcane. Turn requests such as "make the character jump higher" into working code.

**To change a game that works, read this page and `HANDOFF.md`, then the code.** For a rule, a number or a text that is all. `README.md` is for people and has nothing more.

| You want to | Read |
| --- | --- |
| Start a game, or add a large part | `arcane docs building` |
| Draw something | `arcane docs drawing` |
| Add an action, effect or invariant with `defineGame` | `arcane docs simulation` |
| Change what is saved | `arcane docs saves` |
| Answer notes on the page of `arcane studio` | `arcane docs studio` |
| Call a function of the engine | Its declaration: `arcane api drawSprite SpriteOptions`. `arcane api physics` outlines a module |
| Do anything else | `arcane docs` lists all guides, and `arcane docs hitstop` finds the sections that have a word |

## Change a Game That Works

Numbers are in `src/config.ts` or `src/content.ts`, rules in `game.ts` and `rules.ts`, drawing in `render.ts`, keys in `visual.ts`, and what is saved in `saves.ts`. Each file begins with what it is for.

1. **Look:** `git status` and `arcane test`. A new project has no history yet: `git init` starts one. Leave edits that are not yours alone.
2. **Find who writes it:**
   ```bash
   grep -rnw --include='*.ts' --exclude='*.test.ts' weapon src   # every place that names it
   ```
   More than about 40 lines? In a game with `defineGame`, `arcane explain weapon --writers` names the rules that write it, and `arcane impact weapon` what they reach, up to the screen. Both play random games for the answer, so a rule that these did not reach is unknown.
3. **Keep a baseline.** Write down what should change and what must not. Play the same inputs before and after the edit:
   ```bash
   arcane call src/visual.ts execute_action '{"name":"attack"}' execute_action '{"name":"attack"}' get_state
   ```
   Each action prints its events and what it changed, so one `get_state` at the end is enough. A game that reads keys is played with `play_frames`, see `arcane docs taking-over#2-keep-a-baseline`.
4. **Change one thing,** and leave a test behind. `arcane test` checks types and runs all tests. Explain every difference.
5. **Did the state get another shape?** Raise the version in `src/saves.ts` and add one migration. The test with the old save shows whether it is right. Without `saves.ts`, see `arcane docs saves`.
6. **Hand over:** commit, and correct `HANDOFF.md`: change or delete what is no longer true, and do not add a report above it. What you did and tested goes into the message of the commit, and what a rule must keep in mind into a comment next to the rule.

`arcane docs taking-over` helps when something is odd: a game without notes, a failed edit, old recordings.

## Commands

```
arcane test [path]                # Types, then all *.test.ts files, or those in the path. --name "jumps" for one test
arcane check                      # Types, and whether images and sounds exist
arcane dev                        # Window with src/visual.ts. Loads saved files. --set level=3 starts elsewhere
arcane describe src/visual.ts     # The state as text, without a window
arcane call src/visual.ts <tool>  # Play and look without a window. --help lists the tools
arcane docs [name]                # Guides of the engine. A link in one works too: arcane docs saves.md#test-it
arcane api [name]                 # Functions and types of the engine
arcane run tools/measure.ts       # A script in Node 24. It can import the game and @arcane/runtime
arcane understand                 # Outline a game made with defineGame: rules, events, invariants, fields
```

`arcane` is a native program. The engine is in it, so there is no copy of it in the game: use `arcane check` and never `tsc` alone, which does not find `@arcane/runtime`. **Never** use `npx arcane`, `node arcane` or `npm run arcane`.

While `arcane dev` runs, a game with `registerAgent({ game, world, commit })` goes on after an edit, and any other starts over. `hot_reload` says `reloaded`, `unchanged` or `refused` with the reason, and `{"state":"reset"}` starts a new game. "Game window is not running" means `/start`.
