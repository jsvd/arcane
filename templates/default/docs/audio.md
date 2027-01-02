# Audio

> **Tip:** Use `/sound explosion laser` to find and download sound packs from Asset Palace. The skill generates ready-to-use code. Or [make your own](making-sounds.md) with a script.

## Loading & Playing Sounds

```typescript
import { loadSound, playSound, setInstanceVolume, stopInstance } from "@arcane/runtime/rendering";

const sfx = loadSound("explosion.ogg");  // cached by path
const id = playSound(sfx, { volume: 0.8, bus: "sfx", pitchVariation: 0.1 });

// Instance control
setInstanceVolume(id, 0.5);
stopInstance(id);
```

**Short sounds are not on time as an ordinary MP3.** An encoder puts a little silence in front, 576 samples in the files that were measured. Safari plays it and Chrome cuts it off, so on an iPhone every blow of a game came 18 ms late. WAV has no such silence. If the files get too large, take the silence out of the MP3 and listen on an iPhone.

## A Sound Without a File

`uploadSound()` takes numbers from -1 to 1. Work them out once, at module scope, and not in every frame:

```typescript
import { playSound, uploadSound } from "@arcane/runtime/rendering";

const rate = 44100;
const seconds = 0.2;
const beep = uploadSound("beep", Float32Array.from({ length: rate * seconds }, (_, i) =>
  Math.sin((i / rate) * 880 * Math.PI * 2) * 0.4 * (1 - i / (rate * seconds))), { rate });

playSound(beep);
```

For stereo, give a list with left and right. For sounds that you want to listen to, compare and keep, [make files](making-sounds.md) instead: a script says how loud and how bright each one is.

## Music

```typescript
import { playMusic, crossfadeMusic } from "@arcane/runtime/rendering";

playMusic("forest-theme.ogg", 0.8);  // path, volume (0.0-1.0)

// Crossfade between zones
crossfadeMusic("dungeon-theme.ogg", 2000, 0.8);  // 2s fade, 80% volume
```

## Giving Memory Back

A browser keeps every sound decoded, at 4 bytes for each sample: a minute takes 11.5 MB, and 23 MB in stereo, however small its file is. A window keeps the files as they are. `unloadSound()` frees a sound that only one part of a game needs, and `unloadSounds()` all of a set. Do that when the part ends, not in every frame.

```typescript
import { loadSound, loadSounds, playSound, unloadSound, unloadSounds } from "@arcane/runtime/rendering";

const harbor = { id: "harbor", sounds: { bell: { files: ["bell-1.mp3", "bell-2.mp3"], seconds: 2 } } };
const sounds = loadSounds(harbor, { basePath: "assets/harbor/" });
playSound(loadSound("assets/harbor/theme.mp3"), { loop: true, bus: "music" });
sounds.play("bell");

function leaveHarbor(): void {
  unloadSounds(sounds);
  unloadSound(loadSound("assets/harbor/theme.mp3")); // Stops the music too
}
```

- **It is gone for everybody**, because all who ask for a file get the same sound. What plays of it stops at once. To let music fade away, free it after the fade.
- **Do not keep the old number.** Loading the file again gives a new one. `playMusic()` and `crossfadeMusic()` take a path, so they are always right.
- **Silence with a message in the terminal** means that something still plays with the old number. `playSound()` returns 0 then.
- **Before you ask for a sound again, think of its file.** In a browser it is fetched and decoded anew, and a short sound that is played before it is there is not heard.

## Echo, and Sounds That Start Later

```typescript
playSound(sfx, { echo: 0.3, echoDelay: 180 });  // comes back once, 0.18 s later, at 30% of its volume
playSound(sfx, { lowPassFreq: 800 });           // as if behind a door

// Four notes in time with each other, whatever the frame rate is
[1, 1.25, 1.5, 2].forEach((pitch, i) => playSound(note, { pitch, delay: i * 400 }));
```

A note that waits for its frame is late by up to a frame. So play a bar at once, and the next bar shortly before this one ends. `stopInstance(id)` also stops a note that has not started.

## Sounds at a Place

A sound gets quieter with its distance from the listener, and comes from the side on which it is:

```typescript
import { loadSound, playSoundAt, setListenerPosition, updateSpatialAudio } from "@arcane/runtime/rendering";

const ambientSound = loadSound("torch.ogg");
const torch1 = playSoundAt(ambientSound, { x: 200, y: 100, loop: true, volume: 0.8 });
const torch2 = playSoundAt(ambientSound, { x: 600, y: 300, loop: true, volume: 0.8, maxDistance: 300 });

// In onFrame:
setListenerPosition(playerX, playerY);
updateSpatialAudio();  // for the sounds that play already
```

It has its full volume up to `refDistance`, none from `maxDistance` on, and gets evenly quieter between them. `maxDistance` is 500 world units and `refDistance` a tenth of it if you do not say them. All of `playSound()` works here too, except `pan`.

One listener is for both, distance and side. In a view from above you may want ears on the player, and left and right on the screen. Then work out `volume` and `pan` yourself and give them to `playSound()`.

To test this, look at `recordFrame(draw).audio`: each `play` has the `volume` and the `pan` that the player gets.

## Bus Mixing

Independent volume per category. Final volume = base * bus * master.

```typescript
import { setBusVolume, getBusVolume, playSound, loadSound } from "@arcane/runtime/rendering";

setBusVolume("sfx", 0.9);
setBusVolume("music", 0.6);
setBusVolume("ambient", 0.3);
setBusVolume("voice", 1.0);

const explosion = loadSound("boom.ogg");
playSound(explosion, { bus: "sfx", pitchVariation: 0.15 });
```

## Sound Pooling

Limit concurrent instances of the same sound:

```typescript
import { setPoolConfig } from "@arcane/runtime/rendering";

setPoolConfig(sfx, { maxInstances: 3, policy: "oldest" });
// With policy "reject", playSound() returns 0 for a sound that does not play
```

A sound makes room when it ends or is stopped, at the latest a few frames later. A test has no speakers, so there a sound ends only when you say so: `playFrame({ soundsEnded: [id] })`.

## Music Crossfade Between Zones

```typescript
let currentZone = "forest";

function onZoneChange(newZone: string) {
  if (newZone === currentZone) return;
  currentZone = newZone;
  crossfadeMusic(`${newZone}-theme.ogg`, 2000, 0.8);
}
```
