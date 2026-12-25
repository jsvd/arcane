# RFC 3: a page for a person and an agent

For [#177](https://github.com/jsvd/arcane/issues/177). The maintainer asked for a graphical environment to guide an agent while a game is made, which the agent can operate too. The prototype is in [scripts/studio](../../scripts/studio/session.ts).

**Status: accepted on 25 December 2026, for step 1 of the [order of work](#order-of-work).** The maintainer tried the page on his Mac and set one rule: for now, an agent only asks on the page of the person, and never drives it. The page now plays [a game of your own](#a-game-of-your-own), and the next thing is to use it for a week. [What is still to decide](#what-to-decide) comes after that.

## Proposal

A page with the running game in the middle and its turns below. The code stays the source: the page has no format of its own, and nothing to edit values with.

![Four states of the page on a phone: a guard is pointed at, its note has an answer, both versions are tried, and an agent asks to show the bat](0003-shared-page/session.png)

1. **Point and say.** Stop the game or drag the timeline back, and tap the guard: its state in words, and the last turn and rule that changed it, from `explain`. Write what should be different.
2. **An agent answers with code**, as a branch or a diff. The files of the person do not change.
3. **Try both** from the moment of the note, one after the other, blind if wanted. The page says where the same moves part: "Turn 10 differs. As it is: the hero loses 2 HP. Changed: that does not happen".
4. **Keep or drop.** A kept change is in the files, not committed, so `git diff` shows it.

Everything that reacts to a click is a tool of an MCP server with the same name, such as `point` and `try_change`. What an agent does is a line in the log, where it also reads what the person did.

**The page belongs to the person.** An agent can do everything that a person can, but on its own side: it plays a change from the moment of a note and gets a picture, and nobody else sees that. If it wants to show something, the page says "The agent would like to show you the bat", and nothing moves before the person presses Look. Then its cursor goes there. Only the person decides what is kept. Before, an agent could move the page whenever the person was still, and a trial ended on that.

```sh
node scripts/studio/build.mjs --out dist/studio     # static files, for a phone. Three answers are prepared, and the page says so
node scripts/studio/serve.mjs                       # the gatehouse as a local page, and the MCP server for an agent
arcane studio                                       # the same for a game of your own, in its folder
```

## A game of your own

A game of `arcane new <name> --structured` works as it is. [Its guide](../../templates/default/docs/studio.md) says how to start and how an agent joins. `arcane studio` is only a door: it starts `scripts/studio` in Node, from the repository or from the copy inside of the program.

![A new structured project on a phone: stopped, a saved note with the command for an agent, both versions to try, and the question why a change was dropped](0003-shared-page/own-game.png)

| | Lines in the game |
| --- | --- |
| **To use it at all** | 0. [One adapter](../../scripts/studio/any-game.ts) of 220 lines serves every game. It takes what the game gives to `registerAgent`: rules with their names, arguments and descriptions, events, state and `draw`. A tap keeps a place of the picture, with the picture and the state |
| **To tap things by name** | 13 in the template, in `src/studio.ts`: a goal, two things with their place, and the words of the log |
| The gatehouse, by hand | 160, before there was a common adapter |

**What a game has to do right:** `draw(state)` draws any state that it gets, also an old one, and `turnBased: true` is set. While the game is played, its own code draws and reads its keys. What they do becomes turns of the page. All legal actions are buttons too, so a phone needs no keys.

**What changed, because it hurt in use:**

- **People stop after something has happened.** "It hits me when I only change the weapon" is written when the weapon is changed already, so from that moment both versions are the same. If a change makes the last turn go another way, both now start one turn earlier, and the page says what to do again.
- **An agent gets a copy of the files with one command,** with all edits that are not committed and also new files. The copy is inside of `.arcane/`, so Claude Code does not ask for another folder. Its branch starts with the edits of the person, and they are not a part of the change.
- **A dropped change asks why,** with a tap or a line, and the agent hears it.
- **On a phone, long panels squeezed the buttons of the game** to nothing. A check now looks for anything that is covered or too small.

**Still rough.** A change that is against the state of the note, such as fewer HP for an enemy that has more already, cannot be tried from there, and the agent is told to say so. A changed picture needs a new file name. Loading a save does nothing on the page. The session with an agent was played by a script and by an agent that knew the page. Nobody has used it on a game of their own yet.

## What the prototype showed

| Shown | How |
| --- | --- |
| A click and a tool are the same | `check.mjs` plays a session of 38 steps by hand in Chromium, and again through the MCP server without a page. Both show the same after every step, and leave the same recordings, notes and diff. It also looks for anything that can be clicked and is not a tool |
| A note survives a change of the rules, or says that it does not | It keeps the recording and the moment itself. If the moves lead elsewhere now, it names the turn and starts from the kept moment. If the rules cannot use that, the words and the picture are left |
| Changes can be kept one on top of the other | They are merged as git does |
| An agent cannot disturb the person | Tests call each tool that moves the page as an agent, and nothing but the question appears. In Chromium, the person goes on writing meanwhile, and does not see the pictures that the agent takes |
| It is fast enough for this game | An offer takes one to three seconds. A note has 7 KB, and a picture of 20 KB |

**Not shown.** No person has used it. One turn-based game of up to 40 turns. No real phone, and pictures from a software renderer.

### Trials with a real agent

Two agents (Sonnet) each got the address and one sentence: a person makes this game with you, look at their notes and help. The person was a script with the same two notes and fixed opinions.

| "It still comes after me everywhere. I would like to be able to shake it off" | Trial 1 | Trial 2 |
| --- | --- | --- |
| First change, after the note | 7.8 minutes | 8.2 minutes |
| From the moment of the note | No difference, so it was dropped | Works, and was kept |
| Second change | 36 seconds after the drop, and a better one a minute later. Works | Not needed |
| Tokens, minutes in all | 183,000, 15.5 | 175,000, 24.5 |

**In trial 1, 20 seconds of trying both found what 56 passing tests had not:** the change kept the guard from going down the stairs, and in the note it was down already. So an offer is now compared from the moment of the note before the person sees it, and an agent can try a change there first. Given the changes of trial 1 again, the comparison warns about the wrong one, and names the turn in which the others differ. The agent of trial 2 tried its change in this way before it offered it.

**Both runs ended early, on the page.** In trial 1 a long answer had pushed "Try both" under another button. In trial 2 the agent got no picture of its last change, spent ten minutes on that, and then started to try it on the page of the person, who waited for a button that was gone. This led to the rule above.

**The last repairs have not been tried with a real agent:** the rule, pictures from a page that is busy or in the background, and what an offer says about a change of the drawing. Two runs of one model and a scripted person show what can go wrong, not how often, and not whether the help is good.

### Found on the way

- **People point at pictures, and rules know things.** The picking of the demo does not know the key over the guard's head. The adapter had to add it.
- **The page is not the game's own window.** It has the same building without the HUD. The agent changed a text of the HUD that nobody sees on the page.
- **Open:** anything that comes after a kept change is a new note. Nothing reminds anyone to raise the `revision` when a change is kept.

## Options

| | Gives | Costs |
| --- | --- | --- |
| Overlay in the native window | The real renderer | Text fields, lists and a diff have to be built in the engine. Not on a phone |
| **Page** | Phone and computer. Text, layout and browser builds exist | WebGPU. Physics in Rust does not run there |
| VS Code extension | Code beside the game | One editor, no phone. It could show this page later |
| A full editor | What users of Unity and Godot know | A second source beside the code, and years of work |

**Others,** from memory and not looked up. Figma pins comments to a place: we add a moment and a state. Godot's remote inspector changes values of a running game: we leave that, because the code does not learn of it. Bret Victor's demos drag time to show what a rule does: that is our timeline. tldraw and Ink & Switch let a model work on a shared canvas: we take the visible cursor and the versions, not the free canvas.

## What it needs from the engine

1. ~~An adapter for each game~~ is one for all now, and the page runs the game's own window code. What is left is where things are drawn.
2. **Lines of rules in a browser.** `explain` finds them only for files, so the prototype asks Node.
3. **Loading a second set of rules into a running game.** `fork` and `compareBranches` did the rest as they are.
4. **For real-time games:** checkpoints instead of every world, and no drawing when nothing changed.

## Security

The server can change files, so it is stricter than the [inspector](../agent-tooling.md#mcp-server). It listens on 127.0.0.1, refuses a foreign `Host`, and takes an `Origin` only from its own address. Tests send each of these. It writes only in the folder of the game and in `.arcane`, never to a branch or the index of the person. Git keeps the files of each tried version as loose objects until it cleans up. **An offered change is code, and trying it runs it**, as checking out the branch would. There is no login, so a phone needs a tunnel or the static page. For a game of your own, the page also gets the pictures, sounds and texts below `src/`, and no file whose name or folder starts with a dot.

## Watching a person play

An agent could learn from where someone dies, goes back or gives up, without a note. **Not built.** The proposal:

- **Off, until the person switches it on** for one session. A line stays on the screen meanwhile, with a button to stop. Nothing asks twice.
- **Recorded:** the seed, the moves of each turn and the time between them. No voice, camera, screen, or keys outside of the game.
- **It stays** in a file on this computer that git ignores. The person can play, cut or delete it before an agent sees it. The static page sends nothing.
- **Who sees it:** agents on this server, and so the company that runs the model. The switch says that.
- **It leads to** a note that the agent signs, "You died here three times. Is that meant?", and never to a change by itself.

Other players than the maintainer are left out on purpose. Other laws apply to them.

## Order of work

1. **Use it for a week** on a game of your own. **This is next.** Nothing of it is in `runtime/agent` or `arcane dev`.
2. **Move the session** to `runtime/agent`, with its tools in `arcane dev`. About a week.
3. **Real-time games.** About two weeks.
4. **Watching**, if it is wanted.

The times are guesses. The page has about 3,000 lines without its checks.

**Stop after step 1** if notes in a chat with a screenshot do as well, if fewer than half of the answers are tried, or if the page is opened less in the second half of the week. Then `scripts/studio` is deleted, and with it `arcane studio`, `docs/studio.md` and `src/studio.ts` of the templates.

## What to decide

1. ~~Is this the right way to guide an agent?~~ Worth a week.
2. ~~Should an agent be able to drive for a while?~~ Not for now. It only asks.
3. Should notes be committed with the game, or stay on one computer? Until this is decided they are in `.arcane/notes`, which git ignores.
4. Is watching wanted at all?
