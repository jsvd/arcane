# {{PROJECT_NAME}}

Read [AGENTS.md](AGENTS.md) for the full guide on building this game with Arcane.

**Does the game already work?** Follow [Taking Over a Game](AGENTS.md#taking-over-a-game) before the first edit: look, find who writes it, see what it can reach, change one thing, run the tests. For one rule that is enough to read.

API declarations are in `types/*.d.ts` (one file per module: rendering, physics, game, ui, etc.). These files include JSDoc, return types, and full signatures, and are long: search them. Use `/api` to look up specific functions, or ask `@arcane-api` for "how do I...?" questions, pattern recommendations, and choosing between APIs.

**Topic guides** are in `docs/`. Read the one for what you touch: `drawing.md` before drawing code, `simulation.md` before a new action or effect. A [new game](AGENTS.md#building-a-game) has a reading order for each genre.

**Asset skills:** Use `/sprite` to find and setup sprite packs, `/sound` for audio. They search Asset Palace, download CC0 assets, and generate ready-to-use code.
