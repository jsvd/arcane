import { distanceField } from "../../runtime/pathfinding/index.ts";
import type { DistanceField } from "../../runtime/pathfinding/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import type { Vec2 } from "../../runtime/state/index.ts";

// --- Types ---

export type TowerType = "arrow" | "slow" | "splash";
export type EnemyType = "basic" | "fast" | "tank";
export type GamePhase = "build" | "wave" | "between-waves" | "won" | "lost";

export type Tower = {
  id: string;
  type: TowerType;
  pos: Vec2;
  damage: number;
  range: number;
  cooldown: number;
  cooldownTimer: number;
  /** What was here before: road or grass. */
  ground: number;
};

export type Enemy = {
  id: string;
  type: EnemyType;
  pos: Vec2;
  hp: number;
  maxHp: number;
  speed: number;
  /** The tile it walks to, or null once it has left through the exit. */
  to: Vec2 | null;
  alive: boolean;
  reward: number;
  slowed: number;
};

export type Wave = {
  enemies: { type: EnemyType; count: number }[];
};

/** ROAD, GRASS or TOWER for each tile, by row. */
export type Cells = readonly (readonly number[])[];

export type TDState = {
  mapWidth: number;
  mapHeight: number;
  cells: Cells;
  startPos: Vec2;
  endPos: Vec2;
  towers: readonly Tower[];
  enemies: readonly Enemy[];
  waves: readonly Wave[];
  currentWave: number;
  spawnTimer: number;
  spawnedThisWave: number;
  totalToSpawnThisWave: number;
  gold: number;
  lives: number;
  score: number;
  phase: GamePhase;
  nextId: number;
};

// --- Constants ---

export const ROAD = 0;
export const GRASS = 1;
export const TOWER = 2;
/** What it costs enemies to enter road and grass. The road has long bends, and with 12 they still follow all of them. */
const WALK_COST = [1, 12];

export const TOWER_COSTS: Record<TowerType, number> = {
  arrow: 50,
  slow: 75,
  splash: 100,
};

export const TOWER_STATS: Record<TowerType, { damage: number; range: number; cooldown: number }> = {
  arrow: { damage: 10, range: 3, cooldown: 0.5 },
  slow: { damage: 3, range: 2.5, cooldown: 1.0 },
  splash: { damage: 8, range: 2, cooldown: 1.5 },
};

export const ENEMY_STATS: Record<EnemyType, { hp: number; speed: number; reward: number }> = {
  basic: { hp: 30, speed: 2, reward: 10 },
  fast: { hp: 15, speed: 4, reward: 15 },
  tank: { hp: 80, speed: 1, reward: 25 },
};

// --- The way to the exit ---

/** Belongs to a map and not to the state: whoever has the same map gets the same field. */
const fields = new WeakMap<Cells, DistanceField>();

/** How far every tile is from the exit, and where to go next. One search for all enemies, until the map changes. */
export function wayOut({ cells, mapWidth, mapHeight, endPos }: TDState): DistanceField {
  let field = fields.get(cells);
  if (!field) {
    field = distanceField({
      width: mapWidth,
      height: mapHeight,
      isWalkable: (x, y) => cells[y][x] !== TOWER,
      cost: (x, y) => WALK_COST[cells[y][x]],
    }, [endPos]);
    fields.set(cells, field);
  }
  return field;
}

/** The tiles from the entrance to the exit. */
export function routeOf(state: TDState): Vec2[] {
  const route = [];
  for (let at: Vec2 | null = state.startPos; at; at = wayOut(state).next(at)) route.push(at);
  return route;
}

const replaced = (cells: Cells, x: number, y: number, by: number): Cells =>
  cells.map((row, ry) => ry === y ? row.map((cell, cx) => cx === x ? by : cell) : row);

const plans = new WeakMap<Cells, Map<string, Cells>>();

/** The map with a tower. Asking twice gives the same map, so that its field is worked out only once. */
function withTower(cells: Cells, x: number, y: number): Cells {
  const plan = plans.get(cells) ?? new Map<string, Cells>();
  plans.set(cells, plan);
  const name = `${x},${y}`;
  const planned = plan.get(name) ?? replaced(cells, x, y, TOWER);
  plan.set(name, planned);
  return planned;
}

// --- Map generation ---

function buildMap(mapWidth: number, mapHeight: number): { cells: number[][]; startPos: Vec2; endPos: Vec2 } {
  const cells: number[][] = [];
  for (let y = 0; y < mapHeight; y++) {
    cells.push(new Array(mapWidth).fill(GRASS));
  }

  // An S-curved road from left to right
  const startPos: Vec2 = { x: 0, y: 1 };
  const endPos: Vec2 = { x: mapWidth - 1, y: mapHeight - 2 };

  // Horizontal segment 1: row 1, x=0..12
  for (let x = 0; x <= 12; x++) cells[1][x] = ROAD;
  // Vertical segment 1: col 12, y=1..4
  for (let y = 1; y <= 4; y++) cells[y][12] = ROAD;
  // Horizontal segment 2: row 4, x=2..12
  for (let x = 2; x <= 12; x++) cells[4][x] = ROAD;
  // Vertical segment 2: col 2, y=4..7
  for (let y = 4; y <= 7; y++) cells[y][2] = ROAD;
  // Horizontal segment 3: row 7, x=2..12
  for (let x = 2; x <= 12; x++) cells[7][x] = ROAD;
  // Vertical segment 3: col 12, y=7..8
  for (let y = 7; y <= 8; y++) cells[y][12] = ROAD;
  // Horizontal segment 4: row 8, x=12..14
  for (let x = 12; x <= 14; x++) cells[8][x] = ROAD;

  return { cells, startPos, endPos };
}

function countWaveEnemies(wave: Wave): number {
  let total = 0;
  for (const group of wave.enemies) {
    total += group.count;
  }
  return total;
}

// --- Waves ---

const WAVES: Wave[] = [
  { enemies: [{ type: "basic", count: 5 }] },
  { enemies: [{ type: "basic", count: 8 }, { type: "fast", count: 2 }] },
  { enemies: [{ type: "basic", count: 5 }, { type: "fast", count: 5 }, { type: "tank", count: 1 }] },
  { enemies: [{ type: "tank", count: 3 }, { type: "fast", count: 8 }] },
  { enemies: [{ type: "basic", count: 10 }, { type: "fast", count: 5 }, { type: "tank", count: 3 }] },
];

// --- Create game ---

export function createTDGame(): TDState {
  const mapWidth = 15;
  const mapHeight = 10;
  const { cells, startPos, endPos } = buildMap(mapWidth, mapHeight);

  return {
    mapWidth, mapHeight, cells, startPos, endPos,
    towers: [], enemies: [], waves: WAVES, currentWave: 0,
    spawnTimer: 0, spawnedThisWave: 0, totalToSpawnThisWave: 0,
    gold: 200, lives: 10, score: 0, phase: "build",
    nextId: 1,
  };
}

// --- Place tower ---

function canPlace(state: TDState, x: number, y: number, type: TowerType): true | string {
  const is = (tile: Vec2 | null) => tile?.x === x && tile.y === y;
  if ((state.cells[y]?.[x] ?? TOWER) === TOWER || is(state.startPos) || is(state.endPos)) return `Nothing can be built at ${x}, ${y}`;
  if (state.gold < TOWER_COSTS[type]) return `This costs ${TOWER_COSTS[type]} gold, and there is ${state.gold}`;

  const walking = state.enemies.filter(({ alive }) => alive);
  if (walking.some(({ pos, to }) => is(to) || is({ x: Math.round(pos.x), y: Math.round(pos.y) }))) return `Somebody is at ${x}, ${y}`;
  // Everybody needs a way out: those who are here, and those who will come in.
  const way = wayOut({ ...state, cells: withTower(state.cells, x, y) });
  const isOpen = [state.startPos, ...walking.map(({ to }) => to!)].every((tile) => way.at(tile.x, tile.y) < Infinity);
  return isOpen || `A tower at ${x}, ${y} would close the last way to the exit`;
}

export function placeTower(state: TDState, x: number, y: number, type: TowerType): TDState {
  if (canPlace(state, x, y, type) !== true) return state;

  const stats = TOWER_STATS[type];
  const tower: Tower = {
    id: `tower-${state.nextId}`,
    type,
    pos: { x, y },
    damage: stats.damage,
    range: stats.range,
    cooldown: stats.cooldown,
    cooldownTimer: 0,
    ground: state.cells[y][x],
  };

  return {
    ...state,
    towers: [...state.towers, tower],
    cells: withTower(state.cells, x, y),
    gold: state.gold - TOWER_COSTS[type],
    nextId: state.nextId + 1,
  };
}

// --- Sell tower ---

export function sellTower(state: TDState, towerId: string): TDState {
  const tower = state.towers.find((t) => t.id === towerId);
  if (!tower) return state;

  const refund = Math.floor(TOWER_COSTS[tower.type] / 2);

  return {
    ...state,
    towers: state.towers.filter((t) => t.id !== towerId),
    cells: replaced(state.cells, tower.pos.x, tower.pos.y, tower.ground),
    gold: state.gold + refund,
  };
}

// --- Start wave ---

export function startWave(state: TDState): TDState {
  if (state.phase !== "build" && state.phase !== "between-waves") return state;
  if (state.currentWave >= state.waves.length) return state;

  const wave = state.waves[state.currentWave];
  return {
    ...state,
    phase: "wave",
    spawnTimer: 0,
    spawnedThisWave: 0,
    totalToSpawnThisWave: countWaveEnemies(wave),
  };
}

// --- Move single enemy to the exit ---

export function moveSingleEnemy(enemy: Enemy, way: DistanceField, dt: number): Enemy {
  if (!enemy.alive) return enemy;

  const speed = enemy.slowed > 0 ? enemy.speed * 0.5 : enemy.speed;
  let remaining = speed * dt;
  let { pos, to } = enemy;

  while (remaining > 0 && to) {
    const dx = to.x - pos.x;
    const dy = to.y - pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist <= remaining) {
      pos = to;
      remaining -= dist;
      to = way.next(to);
    } else {
      const ratio = remaining / dist;
      pos = { x: pos.x + dx * ratio, y: pos.y + dy * ratio };
      remaining = 0;
    }
  }

  const newSlowed = Math.max(0, enemy.slowed - dt);
  return { ...enemy, pos, to, slowed: newSlowed };
}

// --- Get next enemy type to spawn from wave ---

function getNextSpawnType(wave: Wave, spawnedSoFar: number): EnemyType {
  let count = 0;
  for (const group of wave.enemies) {
    count += group.count;
    if (spawnedSoFar < count) return group.type;
  }
  return "basic";
}

// --- Distance helper ---

function dist(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// --- Step wave ---

export function stepWave(state: TDState, dt: number): TDState {
  if (state.phase !== "wave") return state;

  let s = { ...state };
  const wave = s.waves[s.currentWave];

  // 1. Spawn enemies
  if (s.spawnedThisWave < s.totalToSpawnThisWave) {
    let spawnTimer = s.spawnTimer - dt;
    let spawnedThisWave = s.spawnedThisWave;
    const newEnemies: Enemy[] = [];

    while (spawnTimer <= 0 && spawnedThisWave < s.totalToSpawnThisWave) {
      const enemyType = getNextSpawnType(wave, spawnedThisWave);
      const stats = ENEMY_STATS[enemyType];
      const enemy: Enemy = {
        id: `enemy-${s.nextId + newEnemies.length}`,
        type: enemyType,
        pos: { ...s.startPos },
        hp: stats.hp,
        maxHp: stats.hp,
        speed: stats.speed,
        to: s.startPos,
        alive: true,
        reward: stats.reward,
        slowed: 0,
      };
      newEnemies.push(enemy);
      spawnedThisWave++;
      spawnTimer += 0.5;
    }

    s = {
      ...s,
      enemies: [...s.enemies, ...newEnemies],
      spawnTimer,
      spawnedThisWave,
      nextId: s.nextId + newEnemies.length,
    };
  }

  // 2. Move enemies
  const way = wayOut(s);
  const movedEnemies = s.enemies.map((e) => moveSingleEnemy(e, way, dt));

  // 3. Tower shooting
  let enemies = [...movedEnemies];
  const towers = s.towers.map((tower) => {
    let t = { ...tower, cooldownTimer: tower.cooldownTimer - dt };
    if (t.cooldownTimer > 0) return t;

    // Of the enemies in range, the one that is closest to the exit
    let bestTarget = -1;
    let shortest = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive) continue;
      const d = dist(t.pos, e.pos);
      if (d <= t.range) {
        const left = e.to ? way.at(e.to.x, e.to.y) : -1;
        if (left < shortest) {
          shortest = left;
          bestTarget = i;
        }
      }
    }

    if (bestTarget === -1) return t;

    // Apply damage
    const target = enemies[bestTarget];
    let newHp = target.hp - t.damage;

    if (t.type === "slow") {
      enemies[bestTarget] = { ...target, hp: newHp, slowed: 2.0 };
    } else if (t.type === "splash") {
      enemies[bestTarget] = { ...target, hp: newHp };
      // Splash damage to nearby enemies
      for (let i = 0; i < enemies.length; i++) {
        if (i === bestTarget || !enemies[i].alive) continue;
        if (dist(enemies[i].pos, target.pos) <= 1.5) {
          enemies[i] = { ...enemies[i], hp: enemies[i].hp - Math.floor(t.damage / 2) };
        }
      }
    } else {
      enemies[bestTarget] = { ...target, hp: newHp };
    }

    t = { ...t, cooldownTimer: t.cooldown };
    return t;
  });

  // 4. Check enemy death — add reward and score
  let gold = s.gold;
  let score = s.score;
  enemies = enemies.map((e) => {
    if (e.alive && e.hp <= 0) {
      gold += e.reward;
      score += e.reward;
      return { ...e, alive: false };
    }
    return e;
  });

  // 5. Check escape — enemies that went through the exit
  let lives = s.lives;
  enemies = enemies.map((e) => {
    if (e.alive && !e.to) {
      lives--;
      return { ...e, alive: false };
    }
    return e;
  });

  s = { ...s, enemies, towers, gold, score, lives };

  // 6. Check loss
  if (s.lives <= 0) {
    return { ...s, phase: "lost", lives: 0 };
  }

  // 7. Check wave end
  const allSpawned = s.spawnedThisWave >= s.totalToSpawnThisWave;
  const allDead = s.enemies.every((e) => !e.alive);
  if (allSpawned && allDead) {
    if (s.currentWave >= s.waves.length - 1) {
      return { ...s, phase: "won" };
    }
    return { ...s, phase: "between-waves", currentWave: s.currentWave + 1 };
  }

  return s;
}

// --- The game on step ---

const TICK_RATE = 60;
const TOWER_TYPES = Object.keys(TOWER_COSTS) as TowerType[];

export const isOver = ({ phase }: TDState): boolean => phase === "won" || phase === "lost";
export const isBetweenWaves = ({ phase }: TDState): boolean => phase === "build" || phase === "between-waves";
const betweenWaves = (state: TDState) => isBetweenWaves(state) || "Only between the waves";
const towerAt = ({ towers }: TDState, x: number, y: number) => towers.find(({ pos }) => pos.x === x && pos.y === y);

export const towerDefense = defineGame({
  id: "tower-defense",
  revision: 2,
  tickRate: TICK_RATE,
  setup: createTDGame,
  actions: {
    placeTower: {
      description: "Build a tower on road or grass, also during a wave. Enemies walk around it, and the last way stays open",
      args: { x: "int", y: "int", tower: TOWER_TYPES },
      choices: ({ cells }) => cells.flatMap((row, y) => row.flatMap((cell, x) => cell !== TOWER ? TOWER_TYPES.map((tower) => ({ x, y, tower })) : [])),
      available: (state, { x, y, tower }) => isOver(state) ? "The game is over" : canPlace(state, x, y, tower),
      run: (state, { x, y, tower }) => placeTower(state, x, y, tower),
    },
    sellTower: {
      description: "Sell a tower for half its price",
      args: { x: "int", y: "int" },
      choices: ({ towers }) => towers.map(({ pos }) => pos),
      available: (state, { x, y }) => towerAt(state, x, y) ? betweenWaves(state) : `There is no tower at ${x}, ${y}`,
      run: (state, { x, y }) => sellTower(state, towerAt(state, x, y)!.id),
    },
    startWave: { description: "Let the next wave in", available: betweenWaves, run: startWave },
    restart: {
      description: "Play again after the end",
      available: (state) => isOver(state) || "The game is not over",
      run: createTDGame,
    },
  },
  systems: [{ id: "wave", run: (state) => stepWave(state, 1 / TICK_RATE) }],
});
