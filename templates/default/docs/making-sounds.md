# Making Sounds

Say in a script how a sound goes, and get a file, its loudness in numbers, and a module that the game plays it from. "A deeper bell" is then a change of one number. The script needs Node 24, no packages and no network.

**It is the right tool** for jingles of a few notes, clicks, coins, bells, animals, growls, wind, engines, steps in grass and on boards, and all sounds of an old computer game. A person who was not told what they were found jingles, a cricket and both kinds of steps right. The others nobody has judged yet.

**Take a recording** for doors that creak, gates, steps on stone, gravel or earth, and tools on stone or metal. A person listened to these without being told what they were. Doors became balloons and coconuts, and two rounds of work did not change that. For music, crowds, rain and real instruments too. `/sound` opens packs that are free to use. The one called Impact Sounds has steps on five grounds, and blows on wood, metal and glass. None of them has a door that creaks: look for one elsewhere, and write down its license.

**It is the wrong tool** for speech that one understands.

**You cannot hear, so say so.** The numbers find what is broken, late, cut off or too loud. Whether a hammer sounds like a hammer, only a person can tell. Ask them to listen, and name the files.

## From Start to Finish

```typescript
// tools/forge.ts. Run it with: node tools/forge.ts
import { body, burst, hall, notes, sin, sounds, step, swell } from "../runtime/assets/sound.ts";

await sounds(import.meta.url, {
  id: "forge",
  sounds: {
    // A blow on metal: what rings, and a click of 2 ms for the blow itself. No two of the three are the same
    hammer: {
      seconds: 1.4, loud: 0.8, versions: 3,
      make: (version) => {
        const anvil = body("metal", 830, 0.32, version), head = body("metal", 1900, 0.03, version + 9);
        const click = burst(2000, 9000, 0.002, version), stump = burst(80, 400, 0.02, version + 3);
        return hall((t) => anvil(t) + 0.5 * head(t) + 0.9 * click(t) + 0.8 * stump(t), 0.15);
      },
    },
    // Boots on boards, in a small room
    step: { seconds: 0.35, loud: 0.6, versions: 4, make: (version) => hall(step(version), 0.18) },
    // A cricket: two chirps of three short pulses, high and nearly pure
    cricket: {
      seconds: 0.6, loud: 0.15,
      make: () => {
        const chirp = (t: number) => (t < 0 || t > 0.1 ? 0 : swell(t % 0.034, 0.01, 0.022, 0.01) * sin(4100, t));
        return (t) => chirp(t) + 0.7 * chirp(t - 0.39);
      },
    },
    // Three notes up: C, E, G
    done: { seconds: 1.4, loud: 0.5, make: () => notes([[0, 523, 0.2], [0.12, 659, 0.2], [0.24, 784, 0.3]]) },
  },
});
```

It writes `src/assets/sounds/`: the files, `forge.ts` for the game, and `forge.sounds.json`, by which it knows its own files. It prints this, and below it what is wrong:

```
             seconds  loud dB  phone dB  late ms  bright Hz
hammer-1.wav    1.40    -17.3     -19.7        0       3469
step-1.wav      0.35    -19.1     -28.3        0        614
```

| Number | Says |
| --- | --- |
| `loud dB` | How loud it seems, at its loudest. 0 is the most that there is, and 6 dB more is twice the wave. Steps lie 8 to 15 dB below a crash |
| `phone dB` | The same on a phone, which plays nothing deep. More than 20 dB less, and nobody there hears it |
| `late ms` | Until it can be heard. An answer to a key has 60 ms at most |
| `bright Hz` | 300 is dull, 3000 is bright. Two sounds that must not be mixed up need numbers that lie apart |

The game loads all of them, and a wrong name is a type error. Versions take turns:

```typescript
import { loadSounds } from "@arcane/runtime/rendering";
import { forge } from "./assets/sounds/forge.ts";

const sound = loadSounds(forge, { basePath: "assets/sounds/" });

// In onFrame, for what has happened. Rules emit events, and never play a sound
sound.play("step", { volume: 0.6, pitchVariation: 0.05 });
sound.playAt("hammer", { x: 400, y: 200 });
```

Commit the script and the folder. The script makes the files only if it, or a file that it imports, has changed. `node runtime/assets/build.mjs --check` fails if someone forgot to run it.

## What There Is

A sound is a function of the time `t` in seconds that gives the air pressure. Only the shape matters: afterwards it is made as loud as `loud`. Add sounds with `+`, and make one louder or quieter over time with `*`.

| These only need `t` | |
| --- | --- |
| `strike(t, fall, rise)` | How strong a blow is: at once, and then less. `fall` is the time to a third: 0.02 a knock, 0.2 a pot, 1 a bell |
| `swell(t, rise, long, fall)` | How strong something is that is blown, rubbed or said: up, and down in the last `fall` of `long` seconds |
| `sin(pitch, t)` | A pure tone of one pitch in Hz |
| `body(material, pitch, fall, spot)(t)` | A thing of `"wood"`, `"metal"`, `"glass"`, `"stone"` or `"skin"` that is hit. It rings in dozens of tones, and the high ones die first. Small things are high: a table 200, a pot 700, a coin 3000. `spot` is where it is hit: give it the version |
| `notes([[at, pitch, fall], ...])(t)` | Notes of a soft music box, one after the other or together |
| `slide([[at, value], ...])(t)` | From one value to the next, for the pitch of a `tone` |

| These remember something | Make them in `make`, and call them **once for each `t`** |
| --- | --- |
| `noise(seed)()` | A hiss. Everything that rubs, breaks, breathes or splashes has some |
| `burst(low, high, fall, seed)(t)` | A blow without a tone: a hiss between two pitches that is gone at once |
| `step(version)(t)` | A boot on boards |
| `tone(pitch, shape)(t)` | A tone whose pitch may change: a number or a `slide`. `"sine"`, `"reed"` (hollow), `"square"` (old game), `"saw"` (string, engine) |
| `dull(pitch)(x)`, `thin(pitch)(x)` | Takes away what is above, or below, a pitch |
| `ring(pitch, width)(x)` | Lets one pitch through. A hiss through `ring(900, 200)` is wind |
| `voice(pitch, mouth, loud, breath, seed)(t)` | An animal, or a person who says nothing that one understands. `mouth` gives three pitches: `[650, 1150, 2400]` is an "a", `[330, 800, 2200]` an "u" |
| `hall(sound, wet)` | The same sound in a room with hard walls |

So `const wind = ring(900, 200)` stands before the `return`, and `wind(air())` after it. A block that is called twice for one `t` runs twice as fast, so keep its value: `const hush = sole(air())`.

| Of a sound | |
| --- | --- |
| `seconds` | How long the file is |
| `make(version)` | Returns the function. `version` counts from 1 |
| `versions` | How many to make. 3 or 4 for steps and hits, which otherwise repeat like a machine. All are made equally loud |
| `loop` | `true` for wind, an engine or a fire: its end flows into its beginning, for `play("wind", { loop: true })`. Make it 3 seconds or longer |
| `loud` | The highest value of the wave, up to 0.95. Default: 0.9. For quiet things, so that `volume` in the game stays simple |

`folder` beside `id` says where the files go, seen from the script. Default: `../src/assets/sounds`.

## Make It Sound Good

- **A blow is two sounds:** a click of 2 to 5 ms, and what rings afterwards. More hiss than that is heard as static, and not as sand or splinters. Without the first it is a flute, without the second a tap on a microphone.
- **Not too bright.** In recordings of steps and knocks, what lies above 2500 Hz is 20 to 30 dB weaker than the rest.
- **What it is made of** is how long it rings and how high. Before you add a third part, change these two.
- **Something above 500 Hz in every sound**, or phones are silent.
- **A sound for an action of the player starts at once.** No `swell` with a slow start.
- **Three notes up are good news**, two notes down are bad news. Take pitches of one chord: C 523, E 659, G 784, and 1047.
- **Few and short.** A step lasts 0.2 seconds, a hit 0.5. What is heard every second has to be quiet and dull.

## Listen to the Whole Game

One sound alone says little. This plays ten seconds of the game and mixes what a player hears, left and right:

```typescript
// tools/listen.ts. Run it with: node --import ./runtime/node.mjs tools/listen.ts
import { listen } from "../runtime/assets/listen.ts";
import { playFrame, soundPath } from "../runtime/testing/index.ts";

await import("../src/visual.ts" as string);
await listen(import.meta.url, {
  file: ".arcane/game.wav",
  frames: 600,
  frame: (i) => playFrame({ keysDown: i < 300 ? ["ArrowRight"] : [] }),
  soundPath,
});
```

`playFrame` and `isKeyPressed` see the same keys: `keysPressed: ["Space"]` is one press. It says when it is loudest, whether anything is cut off, and how often and how loud each file is heard. Then ask the person to open `.arcane/game.wav`. It mixes WAV files with 16 bits, and names the others.

To test which sound an event plays, look at `recordFrame(draw).audio`. `soundPath(command.sound)` is the file. More about playing: [audio.md](audio.md).
