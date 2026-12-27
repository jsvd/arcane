# Two Players on Two Computers

**On trial.** For games in browsers. One player opens a lobby and sends a link. Whoever opens it is in the game. With a code too, the link alone is not enough.

Both computers play the whole game, and send each other only what is pressed. Nobody waits for the network: a computer guesses that the other player goes on pressing the same, and when that was wrong, it goes back and plays the last ticks again. So there is no game server.

```ts
import { createOnline, lobbyPanel, claudeRoom } from "@arcane/runtime/net";
import { newMatch, step } from "./rules.ts";
import type { Match, Press } from "./rules.ts";

const online = createOnline<Match, Press, { seed: number }>({
  rules: { start: ({ seed }) => newMatch(seed), step, idle: { right: 0, jump: false } },
  through: claudeRoom,
});
const panel = lobbyPanel(online, { setup: () => ({ seed: Date.now() }) });

app.onFrame(({ dt }) => {
  panel.update();                 // "Play with a friend", the link, the code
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

| `through` | For | Needs |
| --- | --- | --- |
| `claudeRoom` | A page on claude.ai | The capability `room`. Both have to be signed in and may open the page |
| `meetingPoint(address)` with `direct` | A page anywhere else | A small program of your own on the internet: `scripts/net/meeting.mjs` of the engine |
| `tabs` | Trying it alone, in two windows of one browser | Nothing |

With `direct: { iceServers: [...] }`, the two connect to each other once they have met. That is the fastest way, and three things follow from it: each computer learns the internet address of the other one, a STUN server is needed between two homes, and in some networks nothing gets through without a relay (TURN), which costs money to run.

The link holds a secret after the `#`, which browsers send to nobody. All messages are closed with it, so the meeting point cannot read them. Five wrong codes close the lobby.

## Limits

- Two players. No spectators, and nobody can come back into a game that they left.
- A tab behind another one stands still, and a phone with another app open too. After 15 seconds without a word the game ends.
- A player can still cheat by changing their own page. It is for friends.
