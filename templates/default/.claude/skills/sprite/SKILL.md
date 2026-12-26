---
name: sprite
description: Launch built-in sprite catalog browser. User selects sprites visually, you generate loadAtlasFromDef() code.
allowed-tools: Bash, Read
---

# /sprite - Visual Sprite Selector

Launches Arcane's built-in sprite catalog browser. User selects sprites in their browser, you generate the code.

## Workflow

### Step 1: Launch Catalog

Run `arcane catalog` which opens a browser and waits for selection:

```bash
arcane catalog
```

**Tell the user:**
> Opening sprite catalog in your browser. Browse packs and select sprites, name them, then click "Copy & Close" when done. The cart persists across packs. For a pack that you do not have yet, the page shows where to download it and takes the zip file.

The command blocks until the user clicks "Copy & Close", then outputs JSON to stdout and exits.

### Step 2: Parse Selection

The catalog outputs JSON to stdout when the user finishes:

**Single pack (type: "sheet"):**
```json
{
  "packId": "tiny-dungeon",
  "packName": "Tiny Dungeon",
  "source": "kenney",
  "type": "sheet",
  "sheetPath": "Tilemap/tilemap_packed.png",
  "sheetWidth": 192,
  "sheetHeight": 176,
  "tileSize": 16,
  "spacing": 0,
  "sprites": {
    "hero": { "x": 16, "y": 96, "w": 16, "h": 16 },
    "skeleton": { "x": 32, "y": 96, "w": 16, "h": 16 }
  },
  "cachePath": "/Users/you/.cache/arcane/packs/tiny-dungeon"
}
```

**Gallery pack (type: "gallery"):**
```json
{
  "packId": "rpg-urban",
  "type": "gallery",
  "sprites": {
    "barrel": { "path": "Sprites/barrel.png" },
    "crate": { "path": "Sprites/crate.png" }
  },
  "cachePath": "/Users/you/.cache/arcane/packs/rpg-urban"
}
```

**Multiple packs:** Output is a JSON array with multiple entries.

### Step 3: Copy Assets & Generate Code

Copy assets from cache to project and generate code:

**For sheet packs:**

```bash
mkdir -p src/assets
cp -r "/Users/you/.cache/arcane/packs/tiny-dungeon" "src/assets/tiny-dungeon"
```

```typescript
import { loadAtlasFromDef } from "@arcane/runtime/rendering";

// Sprites from Tiny Dungeon (kenney.nl, CC0)
const atlas = loadAtlasFromDef({
  id: "tiny-dungeon",
  primarySheet: "Tilemap/tilemap_packed.png",
  sheetWidth: 192,
  sheetHeight: 176,
  sprites: {
    "hero": { x: 16, y: 96, w: 16, h: 16 },
    "skeleton": { x: 32, y: 96, w: 16, h: 16 },
  },
}, { basePath: "assets/tiny-dungeon/" });

// Usage: atlas.draw("hero", { x: 100, y: 100 });
```

**For gallery packs:** Use `loadTexture()` for individual files:

```typescript
import { loadTexture } from "@arcane/runtime/rendering";

const barrel = loadTexture("assets/rpg-urban/Sprites/barrel.png");
const crate = loadTexture("assets/rpg-urban/Sprites/crate.png");
```

## Atlas API Reference

```typescript
// Draw sprite centered at position. Only x and y are required
atlas.draw("sprite-name", { x, y, scale, rotation, flipX, opacity, layer });

// Get SpriteOptions for manual drawSprite()
const opts = atlas.sprite("sprite-name", { x, y });

// Check existence / get info
atlas.has("sprite-name");
atlas.info("sprite-name"); // { w, h, frames? }
```

## Notes

- Assets are cached in `~/.cache/arcane/packs/` by the catalog
- Copy to `assets/` so they're bundled with your game
- Asset paths are relative to your entry file
- `atlas.draw()` centers sprites at position; use `atlas.sprite()` + `drawSprite()` for top-left positioning
