# Two Players on Two Computers

**On trial.** For games in browsers. One player opens a lobby and sends a link. Whoever opens it is in the game.

Both computers play the whole game, and send each other only what is pressed. Nobody waits for the network: a computer guesses that the other player goes on pressing the same, and when that was wrong, it goes back and plays the last ticks again. So there is no game server.

```ts
import { createOnline, lobbyPanel } from "@arcane/runtime/net";
import { newMatch, step } from "./rules.ts";
import type { Match, Press } from "./rules.ts";

const online = createOnline<Match, Press, { seed: number }>({
  rules: { start: ({ seed }) => newMatch(seed), step, idle: { right: 0, jump: false } },
});
const panel = lobbyPanel(online, { setup: () => ({ seed: Date.now() }) });

app.onFrame(({ dt }) => {
  panel.update();                 // "Play with a friend", and the link
  online.frame(dt, readKeys);     // asked once for each tick
  if (online.session) draw(online.session.state, online.me);
});
```

[demos/together](https://github.com/jsvd/arcane/tree/main/demos/together) is a whole game.

## What the Rules Need

- `step(state, inputs)` changes the state by one tick, of 60 in a second. `inputs[0]` is what the host pressed, `inputs[1]` the guest.
- **Everything of the game is in `state`**, as data that JSON can hold. A timer or a list outside of it is not taken back.
- **Nothing in `step` may differ between two computers:** no `Math.random`, no time, no size of the window. The seed for chance comes from `setup`.
- `sin` and `cos` come from `@arcane/runtime/sim`, and `Math.sqrt(x * x + y * y)` takes the place of `Math.hypot`. The last digit of `Math.sin`, `tan`, `atan2`, `exp`, `log` and `hypot` is not the same in Safari and Chrome.
- `step` has to be quick, because it runs several times when it goes back. Eight ticks should take less than a frame.
- It runs again for ticks that were played before. So play sounds and effects outside of `step`, from what has changed in the state.

If the two games still differ, the one of the guest takes over the state of the host. `online.session.stats.corrected` counts that, and it should stay 0.

## How the Two Find Each Other

The game looks where its page is, and takes what fits:

| The page is | It uses | That needs |
| --- | --- | --- |
| On claude.ai | `claudeRoom` | The capability `room`. Both have to be signed in and may open the page |
| On localhost | `tabs`: two windows of one browser, to try it alone | Nothing |
| Anywhere else | `meetingPoint(address)` | [A small program on Cloudflare](https://github.com/jsvd/arcane/tree/main/templates/meeting), on a free account of your own |

If the game lies on its meeting point, that is all. If it lies on another host, such as GitHub Pages, give the address: `through: anywhere("https://meeting.your-name.workers.dev")`. To choose yourself, give one of the three in the table.

The meeting point only introduces the two. Then the game goes over its relay. So no player learns the internet address of the other one, and it works in networks that let nothing else through.

`direct: { relay: false }` connects the two computers with each other instead. That saves the way over the relay, and each computer learns the address of the other. Some networks do not let it through.

The link holds a secret after the `#`, which browsers send to nobody. All messages are closed with it, so the meeting point cannot read them. If a link may get into the wrong hands, `lobbyPanel(online, { setup, code: true })` asks for four digits too, which the host tells in another way. Five wrong codes close the lobby.

## Limits

- Two players. No spectators, and nobody can come back into a game that they left.
- A tab behind another one stands still, and a phone with another app open too. After 15 seconds without a word the game ends.
- A player can still cheat by changing their own page. It is for friends.
