# Handoff

```
Revision:  the commit of this file. Rules revision 3, save version 3
Changed:   the stairs are at the north wall instead of the east wall (level.ts, saves.ts, encounter-view.ts)
Check:     node --test demos/two-storey-encounter/*.test.ts: 41 passed
Expected:  every route needs other steps. The fights cost the same
Saves:     versions 1 and 2 load, with the hero and the guard anywhere (saves.test.ts), and can still be won (history.test.ts)
Not done:  nobody played it by hand
Risk:      the trick is 14 turns longer, and nothing in the game hints at it
Next:      add the flying enemy
```
