# RFC 3: a page for a person and an agent

For [#177](https://github.com/jsvd/arcane/issues/177). The maintainer asked for a graphical environment to guide an agent while a game is made, which the agent can operate too. The prototype is in [scripts/studio](../../scripts/studio/session.ts).

**Status: Proposed.** The maintainer decides, and [these are the questions](#what-to-decide). Nothing in the engine has changed.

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
node scripts/studio/serve.mjs                       # a local page, and the MCP server for an agent
```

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
- **Open:** a reason for a dropped change is a new note, and so is anything that comes after a kept one, such as its tests. Nothing reminds anyone to raise the `revision` when a change is kept.

## Options

| | Gives | Costs |
| --- | --- | --- |
| Overlay in the native window | The real renderer | Text fields, lists and a diff have to be built in the engine. Not on a phone |
| **Page** | Phone and computer. Text, layout and browser builds exist | WebGPU. Physics in Rust does not run there |
| VS Code extension | Code beside the game | One editor, no phone. It could show this page later |
| A full editor | What users of Unity and Godot know | A second source beside the code, and years of work |

**Others,** from memory and not looked up. Figma pins comments to a place: we add a moment and a state. Godot's remote inspector changes values of a running game: we leave that, because the code does not learn of it. Bret Victor's demos drag time to show what a rule does: that is our timeline. tldraw and Ink & Switch let a model work on a shared canvas: we take the visible cursor and the versions, not the free canvas.

## What it needs from the engine

1. **An adapter for each game:** names, words, picking and drawing, 160 lines here. Things could have a `description` as actions do, and games could export their picking. Then the page could run the game's own window code.
2. **Lines of rules in a browser.** `explain` finds them only for files, so the prototype asks Node.
3. **Loading a second set of rules into a running game.** `fork` and `compareBranches` did the rest as they are.
4. **For real-time games:** checkpoints instead of every world, and no drawing when nothing changed.

## Security

The server can change files, so it is stricter than the [inspector](../agent-tooling.md#mcp-server). It listens on 127.0.0.1, refuses a foreign `Host`, and takes an `Origin` only from its own address. Tests send each of these. It writes only in the folder of the game and in `.arcane`, never to a branch or the index of the person. Git keeps the files of each tried version as loose objects until it cleans up. **An offered change is code, and trying it runs it**, as checking out the branch would. There is no login, so a phone needs a tunnel or the static page.

## Watching a person play

An agent could learn from where someone dies, goes back or gives up, without a note. **Not built.** The proposal:

- **Off, until the person switches it on** for one session. A line stays on the screen meanwhile, with a button to stop. Nothing asks twice.
- **Recorded:** the seed, the moves of each turn and the time between them. No voice, camera, screen, or keys outside of the game.
- **It stays** in a file on this computer that git ignores. The person can play, cut or delete it before an agent sees it. The static page sends nothing.
- **Who sees it:** agents on this server, and so the company that runs the model. The switch says that.
- **It leads to** a note that the agent signs, "You died here three times. Is that meant?", and never to a change by itself.

Other players than the maintainer are left out on purpose. Other laws apply to them.

## Order of work

1. **Use it for a week** as it is, on the gatehouse and one more game. A few hours for the second adapter.
2. **Move the session** to `runtime/agent`, with its tools in `arcane dev`. About a week.
3. **A command for any game** with an adapter, and real-time games. About two weeks.
4. **Watching**, if it is wanted.

The times are guesses. The prototype has 2,200 lines without its checks.

**Stop after step 1** if notes in a chat with a screenshot do as well, if fewer than half of the answers are tried, or if the page is opened less in the second half of the week. Then `scripts/studio` is deleted, and nothing else has to be undone.

## What to decide

1. Is this the right way to guide an agent, or is something missing before it is worth a week?
2. Is it right that an agent only asks on your page, or should you be able to let it drive for a while?
3. Should notes be committed with the game, or stay on one computer?
4. Is watching wanted at all?
