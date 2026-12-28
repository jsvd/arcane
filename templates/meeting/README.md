# A meeting point for games for two

Two browsers cannot find each other by themselves. This small program on Cloudflare introduces them, and gives them a relay that their game goes over. It is for games made with [`@arcane/runtime/net`](../default/docs/multiplayer.md), and one can serve all of your games.

It cannot read what the players send, because the game closes it with the secret in the link. It keeps nothing but the number of games of the day.

## Put it on the internet

You need [Node](https://nodejs.org) and a free Cloudflare account. In this folder:

```sh
npx wrangler login                                  # opens the browser
npx wrangler deploy                                 # prints the address, such as https://meeting.your-name.workers.dev
```

Then the relay. In the Cloudflare dashboard, open **Realtime**, then **TURN Server**, and create a key. It shows an ID and a token, and the token only once. Give both to the meeting point. The commands ask for them, so they are in no file:

```sh
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_API_TOKEN
```

In the game:

```ts
through: meetingPoint("https://meeting.your-name.workers.dev"), direct: {},
```

The game can lie there too, at the same address. Build it for browsers, and give the folder to `deploy`, every time:

```sh
arcane web --out dist/web                                          # in the folder of the game
npx wrangler deploy --assets ../my-game/dist/web                   # here
```

Then `meetingPoint(location.origin)` is right for it, and it may always use the meeting point, whatever `PAGES` says.

## Keep it yours

The address is in your game, so everybody can see it. Three limits in `wrangler.jsonc` keep others from using up what is free. Run `npx wrangler deploy` after a change.

| | |
| --- | --- |
| `PAGES` | The pages that may use it, such as `"https://your-name.github.io"`. **Fill this in.** Browsers obey it. A program that lies about its page does not |
| `PASSES_PER_DAY` | How often the relay is given out in a day. A game takes two |
| `ratelimits` | How often one internet address may join in a minute |

## What it costs

On 28 December 2026, Cloudflare gave away 100,000 requests to such a program in a day, and 1,000 GB over the relay in a month. After that the relay costs $0.05 for each GB. A packet of the small game in `demos/together` has about 310 bytes, and each player gets 60 in a second. That is about 0.15 GB for an hour of two players, so 1,000 GB are thousands of hours. Look at [their prices](https://developers.cloudflare.com/realtime/pricing/) before you count on it, and set a budget alert if there is a card on the account.

A lobby in which nobody says anything sleeps, and costs nothing.

## Try it on your computer

```sh
npx wrangler dev                                    # http://localhost:8787, without a relay
```

Without a key, only games with `direct: { relay: false }` connect. `node scripts/net/meeting.mjs` of the engine does the same without Cloudflare's tools.
