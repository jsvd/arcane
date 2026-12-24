# Handoff

```
Revision:  the commit of this file. Rules revision 4, save version 4
Changed:   a bat flies to the hero, bites for 1 and rests (encounter.ts, saves.ts, level.ts, art.ts, encounter-view.ts)
Check:     node --test demos/two-storey-encounter/*.test.ts: 51 passed
Expected:  fights take one turn more. The trick needs the shield to stay unhurt. Standing still is lost in the same turn
Saves:     versions 1 to 3 load, with the bat on its perch (saves.test.ts), and can still be won (history.test.ts)
Not done:  nobody played it by hand
Risk:      nothing tells a player that the shield stops the bat. The bat may be a nuisance rather than a danger
Next:      let someone play it
```
