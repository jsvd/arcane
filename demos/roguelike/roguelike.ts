import { createRng } from "../../runtime/state/index.ts";
import type { Rng } from "../../runtime/state/index.ts";
import type { DungeonMap, Room } from "./dungeon.ts";
import { generateDungeon, isWalkable, FLOOR, STAIRS_DOWN } from "./dungeon.ts";
import type { Look, VisibilityMap } from "./fov.ts";
import { computeFOV } from "./fov.ts";

export type Vec2 = { x: number; y: number };

export type Direction = "up" | "down" | "left" | "right" | "wait";

export type EntityType = "player" | "enemy" | "item";

export type Entity = {
  id: string;
  type: EntityType;
  pos: Vec2;
  hp: number;
  maxHp: number;
  attack: number;
  glyph: string;
  name: string;
};

export type RoguelikeState = {
  dungeon: DungeonMap;
  entities: Entity[];
  player: Entity;
  fov: VisibilityMap;
  messages: string[];
  turn: number;
  rng: Rng;
  phase: "playing" | "dead" | "won";
};

/** The part of the game that turns read and change. No turn draws a random number. */
export type Level = Omit<RoguelikeState, "rng">;

/** How enemies react to a visible hero. Saves do not store these rules. */
export type EnemyRules = Readonly<{
  /** Enemies ignore a hero more than this many steps away. At 0 they never act. */
  alertRadius: number;
  /** Enemies skip the pursuit step on every turn divisible by this. They still attack. 0 means never. */
  restEvery: number;
}>;

export const DEFAULT_ENEMY_RULES: EnemyRules = { alertRadius: 6, restEvery: 0 };

/** How much of a hit lands on its target. The game can ask others here before HP changes. */
export type Landing = (amount: number, target: Entity) => number;
const allOfIt: Landing = (amount) => amount;

const DIR_DELTA: Record<Direction, Vec2> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  wait: { x: 0, y: 0 },
};

const ENEMY_STATS: Record<string, { hp: number; attack: number; glyph: string }> = {
  goblin: { hp: 6, attack: 3, glyph: "g" },
  rat: { hp: 3, attack: 1, glyph: "r" },
  skeleton: { hp: 10, attack: 4, glyph: "s" },
};

/** `look` says what the hero sees. The generated game of the demo has another one than the encounter. */
export function createRoguelikeGame(gameSeed: number, look: Look = computeFOV): RoguelikeState {
  const rng = createRng(gameSeed);

  const dungeon = generateDungeon(rng, 50, 40);

  // Place player in first room
  const firstRoom = dungeon.rooms[0];
  const playerPos = roomCenter(firstRoom);

  const player: Entity = {
    id: "player",
    type: "player",
    pos: playerPos,
    hp: 20,
    maxHp: 20,
    attack: 5,
    glyph: "@",
    name: "Hero",
  };

  const entities = spawnEnemies(rng, dungeon, playerPos);

  const fov = look(dungeon, playerPos.x, playerPos.y, 8);

  return {
    dungeon,
    entities,
    player,
    fov,
    messages: ["Welcome to the dungeon! Use arrow keys or WASD to move."],
    turn: 0,
    rng,
    phase: "playing",
  };
}

/**
 * Place one or two enemies in every room after the first, never two on a tile.
 * A spawn whose room has no free walkable tile is skipped.
 */
export function spawnEnemies(rng: Rng, dungeon: DungeonMap, hero: Vec2): Entity[] {
  const enemies: Entity[] = [];
  for (const room of dungeon.rooms.slice(1)) {
    const numEnemies = rng.int(1, 2);

    for (let j = 0; j < numEnemies; j++) {
      // Draw before looking for a free tile, so that a taken tile or a skipped
      // spawn does not shift the random stream.
      const ex = rng.int(room.x, room.x + room.w - 1);
      const ey = rng.int(room.y, room.y + room.h - 1);
      const kind = rng.pick(["goblin", "rat", "skeleton"] as const);

      const taken = [hero, ...enemies.map(e => e.pos)];
      const pos = freeTile(dungeon, room, { x: ex, y: ey }, taken);
      if (!pos) continue;

      const stats = ENEMY_STATS[kind];
      enemies.push({
        id: `enemy_${enemies.length}`,
        type: "enemy",
        pos,
        hp: stats.hp,
        maxHp: stats.hp,
        attack: stats.attack,
        glyph: stats.glyph,
        name: kind,
      });
    }
  }
  return enemies;
}

/** First free walkable tile of the room, scanning rows from `from` and wrapping once. */
function freeTile(dungeon: DungeonMap, room: Room, from: Vec2, taken: Vec2[]): Vec2 | null {
  const cells = room.w * room.h;
  const start = (from.y - room.y) * room.w + (from.x - room.x);
  for (let i = 0; i < cells; i++) {
    const cell = (start + i) % cells;
    const x = room.x + (cell % room.w);
    const y = room.y + Math.floor(cell / room.w);
    if (isWalkable(dungeon.tiles[y][x]) && !taken.some(p => p.x === x && p.y === y)) {
      return { x, y };
    }
  }
  return null;
}

function roomCenter(room: Room): Vec2 {
  return {
    x: room.x + Math.floor(room.w / 2),
    y: room.y + Math.floor(room.h / 2),
  };
}

export function movePlayer<S extends Level>(
  state: S,
  direction: Direction,
  rules: EnemyRules = DEFAULT_ENEMY_RULES,
  look: Look = computeFOV,
): S {
  const acted = heroTurn(state, direction);
  return acted === state || acted.phase !== "playing" ? acted : enemyTurn(acted, rules, allOfIt, look);
}

/** The hero moves, waits or hits. Returns the given state if the game is over or the way is blocked. */
export function heroTurn<S extends Level>(
  state: S, direction: Direction, attack = state.player.attack, landing: Landing = allOfIt,
): S {
  if (state.phase !== "playing") return state;

  const delta = DIR_DELTA[direction];
  const newX = state.player.pos.x + delta.x;
  const newY = state.player.pos.y + delta.y;

  // Trim messages to last 20
  const newState = { ...state, messages: state.messages.slice(-20) };
  newState.turn++;
  if (direction === "wait") return newState;

  // Check bounds and walkability
  if (newX < 0 || newX >= state.dungeon.width || newY < 0 || newY >= state.dungeon.height) {
    return state;
  }
  if (!isWalkable(state.dungeon.tiles[newY][newX])) {
    return state;
  }

  // Check for enemy at target position -- bump attack
  const enemyIdx = newState.entities.findIndex(
    e => e.type === "enemy" && e.hp > 0 && e.pos.x === newX && e.pos.y === newY
  );

  if (enemyIdx >= 0) {
    const enemy = newState.entities[enemyIdx];
    const damage = landing(attack, enemy);
    const newHp = enemy.hp - damage;
    const updatedEntities = [...newState.entities];
    updatedEntities[enemyIdx] = { ...enemy, hp: newHp };
    newState.entities = updatedEntities;

    if (newHp <= 0) {
      newState.messages.push(`You defeated the ${enemy.name}!`);
    } else {
      newState.messages.push(`You hit the ${enemy.name} for ${damage} damage.`);
    }
    return newState;
  }

  // Move player
  newState.player = { ...newState.player, pos: { x: newX, y: newY } };

  // Check for stairs
  if (state.dungeon.tiles[newY][newX] === STAIRS_DOWN) {
    newState.messages.push("You descend the stairs... You win!");
    newState.phase = "won";
  }
  return newState;
}

/** Every visible enemy chases or hits the hero, then the hero looks around. */
export function enemyTurn<S extends Level>(
  state: S, rules: EnemyRules = DEFAULT_ENEMY_RULES, landing: Landing = allOfIt, look: Look = computeFOV,
): S {
  const newState = moveEnemies(state, rules, landing);
  const { x, y } = newState.player.pos;
  return { ...newState, fov: look(newState.dungeon, x, y, 8, newState.fov) };
}

function moveEnemies<S extends Level>(state: S, rules: EnemyRules, landing: Landing): S {
  const newEntities = [...state.entities];
  let player = { ...state.player };
  const messages = [...state.messages];
  const resting = rules.restEvery > 0 && state.turn % rules.restEvery === 0;

  for (let i = 0; i < newEntities.length; i++) {
    const enemy = newEntities[i];
    if (enemy.type !== "enemy" || enemy.hp <= 0) continue;

    // Simple AI: if within FOV (visible), move toward player
    if (!state.fov.visible[enemy.pos.y]?.[enemy.pos.x]) continue;

    const dx = player.pos.x - enemy.pos.x;
    const dy = player.pos.y - enemy.pos.y;
    const dist = Math.abs(dx) + Math.abs(dy);
    if (dist > rules.alertRadius) continue;

    if (dist <= 1) {
      // Adjacent: attack player
      const damage = landing(enemy.attack, player);
      player = { ...player, hp: player.hp - damage };
      messages.push(`The ${enemy.name} hits you for ${damage} damage!`);
    } else if (!resting) {
      // Move toward player (simple: prefer axis with greater distance)
      let moveX = 0, moveY = 0;
      if (Math.abs(dx) >= Math.abs(dy)) {
        moveX = dx > 0 ? 1 : -1;
      } else {
        moveY = dy > 0 ? 1 : -1;
      }

      const targetX = enemy.pos.x + moveX;
      const targetY = enemy.pos.y + moveY;

      if (targetX >= 0 && targetX < state.dungeon.width &&
          targetY >= 0 && targetY < state.dungeon.height &&
          isWalkable(state.dungeon.tiles[targetY][targetX]) &&
          !(targetX === player.pos.x && targetY === player.pos.y)) {
        // Check no other enemy at target
        const blocked = newEntities.some((other, j) =>
          j !== i && other.hp > 0 && other.pos.x === targetX && other.pos.y === targetY
        );
        if (!blocked) {
          newEntities[i] = { ...enemy, pos: { x: targetX, y: targetY } };
        }
      }
    }
  }

  let phase = state.phase;
  if (player.hp <= 0) {
    messages.push("You have been slain...");
    phase = "dead";
  }

  return { ...state, entities: newEntities, player, messages, phase };
}
