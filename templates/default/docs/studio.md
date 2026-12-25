# The Shared Page

Play the game in a browser, stop it, point at something and write what should be different. An agent answers with a change of the code. You try the old and the new version from the same moment, and keep one. **This is on trial:** it plays turn-based games made with `defineGame`, such as those of `arcane new <name> --structured`.

## Start

You need [Node 24](https://nodejs.org), Chrome or another browser with WebGPU, and git, which holds the versions.

```bash
git init && git add -A && git commit -m "Start"   # once, if the game has no commit yet
arcane studio
```

Open the address that it prints. On the page, **Let an agent join** has a command to paste into another terminal. It starts Claude Code with the tools of the page. Another agent takes the address of the MCP server, which is there too. Claude Code asks before it uses a tool for the first time.

1. **Play** with the buttons or the keys of the game.
2. **Stop, tap something and write a note.** The note keeps the moment, a picture and the state. Drag the timeline to go back to an earlier turn.
3. **Play on.** The note says when it has an answer.
4. **Try both,** then keep the change or drop it. If you drop it, one tap tells the agent why.

A kept change is in your files and not committed, so `git diff` shows it. Notes are in `.arcane/notes`, which git ignores. If you edit a file yourself, the next move uses it.

**The page belongs to the person.** An agent can ask to show something, and nothing moves before they press *Look*. It never decides what is kept.

**An offered change is code, and trying it runs it.** The page is for this computer only. Do not open its port to others.

## What a Game Has to Say

Nothing for a first use. The page reads what `src/visual.ts` gives to `registerAgent({ game, world, commit, draw })`: actions become buttons, events become words, and the fields of the state become things with a name. Without more, a person can point at any place of the picture.

`src/studio.ts` says what nobody can guess. Everything in it is optional:

```typescript
import type { State } from "./rules.ts";

/** What a new player has to know. */
export const goal = "Find the way out. The torch burns down by one with every step.";

/** What can be tapped. `at` takes the numbers of your drawing functions, and null means that it is not in the picture. */
export const things = {
  torch: { name: "The torch", fields: ["light"], at: (state: State) => (state.light > 0 ? { x: 120, y: 80, r: 20 } : null) },
};
```

For things that come and go, `things` can be a function of the state. `action(action)` and `event(event)` return other words than the default, or `undefined` for the default. A place on the HUD has `screenSpace: true`. Take the numbers from one function that your drawing uses too, as `placesOf()` in `src/render.ts` of a structured project. Two copies drift apart.

`draw(state)` has to draw any state that it gets, because the page shows earlier turns with it.

## For an Agent

Without the tools of the page, ask the person to paste the command that it shows. With them, everything you need is in their descriptions: `read_notes`, make the change in the copy that it names, `simulate_action`, `offer_change`, `wait_for_news`. Do not edit the files of the person meanwhile.

## Limits

- No real-time games, and nothing that needs physics or another program.
- The page keeps the turns, so loading a save does nothing there. Go back on the timeline.
- Changes to `src/` and `HANDOFF.md` can be tried. A picture or sound that changes needs a new name, because both versions read the files of the game first.
