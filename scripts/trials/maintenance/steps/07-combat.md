# Combat, new

Who hits first decides too much. From now on all hits of a turn land at the same moment.

1. The hero's command happens. If it is a hit, it does not land yet.
2. Every enemy that is next to the hero now prepares its hit. The others move as before.
3. All hits land at once. So an enemy that dies in this turn still hits.
4. Poison, as before.

If the hero and the last enemy fall in the same turn, the hero has lost.

New command `{ "type": "block" }`: takes a turn. In this turn all hits on the hero do half of their damage, and the bite of the rat does not poison.
