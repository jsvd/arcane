# Handoff

```
Revision:  the commit of this file. Rules revision 2, save version 2
Changed:   equipment has two slots, hand and arm, instead of one thing at a time (encounter.ts, saves.ts)
Check:     node --test demos/two-storey-encounter/*.test.ts: 33 passed
Expected:  a fight with sword and shield costs 2 HP. Fights without the shield and the trick are the same
Saves:     version 1 loads, and the hero wears what it wore (saves.test.ts, history.test.ts)
Not done:  nobody played it by hand
Risk:      the fight may be too easy with both. Nothing speaks against taking the shield in the first turn
Next:      move the stairs
```
