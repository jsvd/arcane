---
name: sound
description: Launch built-in sound catalog browser. User selects sounds, you generate audio code.
allowed-tools: Bash, Read
---

# /sound - Sound Catalog Browser

Launches Arcane's built-in sound catalog. User selects sounds in their browser, you generate the code.

## Workflow

### Step 1: Launch Sound Catalog

Run `arcane catalog --sounds`:

```bash
arcane catalog --sounds
```

**Tell the user:**
> Opening sound catalog in your browser. Browse packs, select sounds, then click "Copy & Close" when done. For a pack that you do not have yet, the page shows where to download it and takes the zip file.

The command blocks until the user finishes, then outputs JSON to stdout.

### Step 2: Parse Selection & Generate Code

The catalog outputs JSON describing the selected sounds. Parse it and generate TypeScript:

**Step 3: Copy assets** from cache to project:

```bash
mkdir -p src/assets
cp -r "/Users/you/.cache/arcane/packs/impact-sounds" "src/assets/impact-sounds"
```

**Step 4: Generate TypeScript:**

```typescript
import { loadSound, playSound, playMusic } from "@arcane/runtime/rendering";

// Load sound effects (cached by path)
const explosion1 = loadSound("assets/impact-sounds/Audio/explosion_01.wav");
const explosion2 = loadSound("assets/impact-sounds/Audio/explosion_02.wav");
const laserSfx = loadSound("assets/impact-sounds/Audio/laserShoot.wav");

// Play one-shot sound
playSound(explosion1);

// Play with variation
playSound(laserSfx, { volume: 0.7, pitchVariation: 0.1 });

// Play music (pass path string, not SoundId)
playMusic("assets/music-loops/track_01.ogg", 0.5);
```

## Audio API Patterns

**Randomize variations:**
```typescript
const explosions = [loadSound("assets/sfx/exp1.wav"), loadSound("assets/sfx/exp2.wav")];
playSound(explosions[Math.floor(Math.random() * explosions.length)]);
```

**Spatial audio:**
```typescript
import { playSoundAt, setListenerPosition, updateSpatialAudio } from "@arcane/runtime/rendering";

setListenerPosition(player.x, player.y);
updateSpatialAudio(); // call every frame
playSoundAt(sfx, { x: enemy.x, y: enemy.y, maxDistance: 500 }); // silent from there on
```

**Music crossfade:**
```typescript
import { playMusic, crossfadeMusic } from "@arcane/runtime/rendering";

playMusic("assets/music/menu.ogg", 0.6);
crossfadeMusic("assets/music/battle.ogg", 2000, 0.7); // 2s fade
```

**Bus mixing:**
```typescript
import { setBusVolume } from "@arcane/runtime/rendering";

setBusVolume("sfx", 0.8);
setBusVolume("music", 0.5);
playSound(sfx, { bus: "sfx" });
```

## Notes

- Sounds are cached in `~/.cache/arcane/packs/`, copy to `src/assets/` for bundling
- `loadSound()` caches by path
- `playMusic()` and `crossfadeMusic()` take path strings, not SoundId
- Supported: `.wav`, `.ogg`, `.mp3`, `.flac`
