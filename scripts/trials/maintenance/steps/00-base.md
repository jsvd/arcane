# The game

Build this game. The project is a fresh one. Replace any sample game in it.

**Room.** 12 tiles wide and 8 high. `x` goes right, `y` goes down, and the top left is (0,0).

```
############
#..........#
#..@....r..#
#......#...#
#......#.g.#
#..!...#...#
#.........>#
############
```

`#` wall, `@` hero (3,2), `r` rat (8,2), `g` guard (9,4), `!` potion (3,5), `>` stairs (10,6).

**Numbers.** Hero: 20 HP, attack 3. Rat: 4 HP, attack 1. Guard: 10 HP, attack 3.

**A turn.** The player gives one command. A command that is not possible is refused: nothing changes and no turn passes. Otherwise the command happens, `turn` goes up by one, and then every living enemy acts, the rat first.

- `{ "type": "move", "dir": "up" | "down" | "left" | "right" }`: A wall refuses. An enemy there is hit and loses HP by the hero's attack. An enemy without HP is gone. Otherwise the hero goes there, and picks up an item that lies there.
- `{ "type": "wait" }`: Nothing but the turn.
- `{ "type": "use", "item": "potion" }`: Gives 8 HP, not above the maximum, and the potion is gone. Refused without a potion or with full HP.

**Enemies.** The distance is the steps right or left plus the steps up or down. At distance 1 an enemy hits the hero for its attack. At distance 2 to 5 it takes one step along the axis with the larger difference, and along `x` if both are the same. If a wall or another enemy is in the way, it stays. Farther away it stays.

**End.** On the stairs the hero has won at once, and the enemies do not act any more. Without HP the hero has lost, and HP is shown as 0. After the end every command is refused.

**Screen.** `visual` part of the project: the room, everybody in it, HP, the inventory, a line about what just happened, and which keys there are. Keys for every command.

**Save.** The page saves after each turn, and goes on there when it is opened again. A key starts over.

## `src/play.ts`

The check and other programs play the game through this file. It must work without a screen, in Node 24, which removes types but does not compile: imports name the file with `.ts`, and there are no enums or namespaces. The page uses the same rules.

```typescript
export declare function newGame(): Game;                    // Game can be anything
export declare function act(game: Game, command: Command): { game: Game; accepted: boolean };
export declare function look(game: Game): View;             // plain JSON data
export declare function save(game: Game): string;
export declare function load(text: string): Game;           // throws if the text is not a save
```

`act` may change `game` in place or return a new one. Callers go on with the returned one only.

```typescript
type View = {
  turn: number;                                      // 0 at the start
  phase: "playing" | "won" | "lost";
  hero: { x: number; y: number; hp: number; maxHp: number };
  enemies: { id: "rat" | "guard"; x: number; y: number; hp: number }[];   // only the living, the rat first
  items: { item: string; x: number; y: number }[];   // on the floor
  inventory: string[];                               // in the order in which they were picked up
};
```
