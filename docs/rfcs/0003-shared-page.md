# RFC 3: a page for a person and an agent

For [#177](https://github.com/jsvd/arcane/issues/177). The maintainer asked for a graphical environment to guide an agent while a game is made, which the agent can operate too. The prototype is in [scripts/studio](../../scripts/studio/session.ts).

**Status: Proposed.** The maintainer decides, and [these are the questions](#what-to-decide). Nothing in the engine has changed.

## Proposal

A page with the running game in the middle and its turns below. It has four things to do and no format of its own: the code stays the source.

![Four states of the page on a phone: a guard is pointed at, its note has an answer, both versions are tried, and an agent points at the guard](0003-shared-page/session.png)

1. **Point and say.** Stop the game or drag the timeline back. Tap the guard: what it is, its state in words, and the last turn and rule that changed it, from `explain`. Write what should be different.
2. **An agent answers with code**, as a branch or a diff. The files of the person do not change.
3. **Try both** from the moment of the note, one after the other, and blind if wanted. Below it says where the same moves part: "Turn 10 differs. As it is: the hero loses 2 HP. Changed: that does not happen".
4. **Keep or drop.** A kept change is in the files, not committed, so `git diff` shows it.

Everything that reacts to a click is a tool of an MCP server with the same name: `go_to`, `point`, `write_note`, `try_change`, `keep_version` and the others. An agent's cursor moves over the page, and each thing it does is a line in the log. The agent reads what the person did in the same log.

## Try it

```sh
node scripts/studio/build.mjs --out dist/studio     # static files, for a phone. Three answers are prepared, and the page says so
node scripts/studio/serve.mjs                       # a local page, and the MCP server for an agent
```

## What the prototype showed

| Shown | How |
| --- | --- |
| A click and a tool are the same | `check.mjs` plays one session of 38 steps with fingers or a mouse in Chromium, and again through the MCP server without a page. After every step both show the same. In the end the recordings of 7 lines, the notes and the diff are equal |
| Nothing can be clicked that is not a tool | The same check looks at every element in every step |
| A note survives a change of the rules, or says that it does not | It keeps the recording and the moment itself. If the same moves still lead there, nothing changes. If not, it names the turn from which they differ and starts from the kept moment. If the rules cannot use that moment, only the words and the picture are left |
| Changes can be kept one on top of the other | They are merged as git does. An offer that was made for older code is made again |
| An agent and a person can share the page | The page belongs to the person for 3 seconds after each click, and while they drag or write. Without this, an agent that pointed at something stopped the game under their hands |
| It is fast enough for this game | An offer takes 0.4 s, most of it to load the new rules once in Node. Comparing six moves takes 0.04 s. A note has 7 KB and a picture of about 20 KB |

**Not shown.** Nobody but scripts has used it. One game of 30 turns, with a world kept for each. No real-time game, no second person, no real phone. Pictures come from a software renderer.

### The trial with a real agent

<!-- To be filled in from scripts/studio/trial.mjs: what the agent understood without help, calls and time for each note, what it did wrong, what was kept -->
Not run yet.

### Found on the way

- **The first prepared answer did nothing.** It read like an answer to the note, and trying both from the moment said "the same way in both". This is the best argument for step 3.
- **People point at pictures, and rules know things.** The key over the guard's head is not a thing for the picking of the demo. The adapter of the game had to add it.
- **A dropped change needs a reason.** Today that is a new note.
- **A kept change should raise the `revision`** of the game. The prepared ones do not, and nothing reminds anyone.

## Options

| | Gives | Costs |
| --- | --- | --- |
| Overlay in the native window | The real renderer. No browser | Text fields, lists and a diff would have to be built in the engine. Not on a phone |
| **Page** | Phone and computer, text and layout for free, browser builds exist | WebGPU. Physics in Rust does not run there |
| VS Code extension | Code beside the game | One editor, no phone. It could show this page later |
| A full editor with panels for scenes and values | What users of Unity and Godot know | A second source beside the code, and years of work |

**Others,** from memory and not looked up: Figma pins comments to a place, and we take the pin and add a moment and a state. Godot's remote inspector changes values of a running game. We leave that, because such a change is lost or has to be copied into the code. Bret Victor's demos drag time and show what a changed rule does to a jump, which is the idea behind the timeline. tldraw and Ink & Switch let a model draw or edit on a shared canvas with versions beside each other. We take the visible cursor and the versions, and leave the free canvas.

## What it needs from the engine

1. **An adapter for each game**, 160 lines for the gatehouse: names, words, picking, drawing. A part could come from the game: `description` for things as there is for actions, and picking as a function that every game exports.
2. **Lines of rules in a browser.** `explain` finds them only for files. The prototype asks Node.
3. **Loading a second set of rules into a running game.** The prototype has its own small module server. `compareBranches` and `fork` did the rest without a change.
4. **For real-time games** checkpoints instead of every world, and frames that are drawn only when something changed. A page with a still picture draws 60 times a second now.

## Security

The server can change files, so it is stricter than the [inspector](../agent-tooling.md#mcp-server). It listens on 127.0.0.1, refuses a foreign `Host`, and accepts an `Origin` only from its own address. Tests send each of these. It serves modules of the project and nothing else, and changes only the folder of the game, never the branch, the index or the engine. **An offered change is code, and trying it runs it** in Node and in the page, as running the agent's branch by hand does. There is no login: whoever can use this computer can use the page. A phone therefore needs a tunnel, or the static page.

## Watching a person play

An agent could learn from how someone plays, not only from notes: where they die, go back or give up. **Not built.** The proposal:

- **Off until the person switches it on** in the page, for one session. A line stays on screen while it is on, with a button to stop. No is the default, and nothing asks twice.
- **What is recorded:** the recording of the game, which is its seed, the moves of each turn and pauses between them. No voice, camera, screen or keys outside of the game.
- **Where it stays:** in a file of the project on this computer, which git ignores. The person can play it, cut it or delete it before an agent sees it. A static page keeps it in the page, and sends nothing.
- **Who sees it:** agents that are connected to this server, and through them the company that runs the model. The switch says so.
- **What it may lead to:** a note that the agent writes and signs, "You died here three times. Is that meant?" Never a change by itself.

Other players than the maintainer are another question, with other laws. It is left out on purpose.

## Order of work

1. **Use it for a week** on the gatehouse and on one other game, as it is. A few hours for the second adapter.
2. **Move the session** into `runtime/agent`, with its tools in the MCP server of `arcane dev`. About a week.
3. **`arcane studio`**: the page for any game with an adapter, and real-time games. About two weeks.
4. **Watching**, if it is wanted, after that.

The times are guesses for an agent with a reviewer. The prototype has about 2,000 lines without its checks.

**Stop after step 1** if notes in a chat with a screenshot do as well, if fewer than half of the answers are tried, or if the page is opened less often in the second half of the week. Nothing has to be undone, because `scripts/studio` can be deleted as a folder.

## What to decide

1. Is this the right way to guide an agent, or is something missing before it is worth a week of use?
2. May an agent keep a change by itself, as it can now, or only a person? The recommendation: only a person, unless they allow it for a session.
3. Should notes be committed with the game, so that others see them, or stay on one computer?
4. Is watching wanted at all?
