// A plain solution of all steps in one file, to try the held-out tests and the harness. No agent gets to see it.
// `defects` breaks it on purpose, so that the tests can be tested too.
type Unit = { id: "rat" | "guard"; x: number; y: number; hp: number };
type State = {
  turn: number; phase: "playing" | "won" | "lost";
  hero: { x: number; y: number; hp: number; maxHp: number; weapon: string | null; poison: number };
  enemies: Unit[]; items: { item: string; x: number; y: number }[]; inventory: string[];
  chest: string[]; quest: "open" | "helped" | "refused"; ending: null | "friend" | "alone"; stuck: boolean;
};
type Command = { type: string; dir?: string; item?: string; choice?: string };
export type Defect = "no-migration" | "duplicates" | "forgets-poison" | "old-combat";

/** Not structuredClone: a project of Arcane has no types for it. */
const copy = <T>(data: T): T => JSON.parse(JSON.stringify(data)) as T;

const MAP = [
  "############", "#..........#", "#..........#", "#......#...#",
  "#......#...#", "#......#...#", "#.........>#", "############",
];
const MOVES: Record<string, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const PRISONER = { x: 5, y: 1 }, CHEST = { x: 1, y: 1 }, MUD = { x: 4, y: 2 };
const WATER = [[5, 5], [6, 4], [6, 5]];

export function make(step: number, defects: readonly Defect[] = []) {
  const scale = step >= 6 ? 10 : 1;
  const stats = { rat: { hp: 4, attack: 1 }, guard: step >= 4 ? { hp: 12, attack: 4 } : { hp: 10, attack: 3 } };
  const at = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x === b.x && a.y === b.y;
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const water = (x: number, y: number) => step >= 8 && WATER.some(([a, b]) => a === x && b === y);
  const solid = (state: State, x: number, y: number) =>
    MAP[y][x] === "#" || water(x, y) || (step >= 5 && state.quest !== "helped" && at(PRISONER, { x, y }));

  function newGame(): State {
    return {
      turn: 0, phase: "playing",
      hero: { x: 3, y: 2, hp: 20 * scale, maxHp: 20 * scale, weapon: null, poison: 0 },
      enemies: [{ id: "rat", x: 8, y: 2, hp: stats.rat.hp * scale }, { id: "guard", x: 9, y: 4, hp: stats.guard.hp * scale }],
      items: [{ item: "potion", x: 3, y: 5 }, ...(step >= 1 ? [{ item: "sword", x: 2, y: 6 }] : [])],
      inventory: [], chest: step >= 3 ? ["potion", "potion"] : [], quest: "open", ending: null, stuck: false,
    };
  }

  /** Null if the command is refused. */
  function perform(state: State, command: Command): { blow?: Unit; block?: boolean } | null {
    const { hero, inventory, chest } = state;
    const without = (list: string[]) => { list.splice(list.indexOf(command.item!), 1); return {}; };
    switch (command.type) {
      case "wait": return {};
      case "block": return step >= 7 ? { block: true } : null;
      case "use": {
        if (command.item !== "potion" || !inventory.includes("potion") || hero.hp === hero.maxHp) return null;
        hero.hp = Math.min(hero.maxHp, hero.hp + (step >= 4 ? 6 : 8) * scale);
        return without(inventory);
      }
      case "equip":
        if (step < 1 || command.item !== "sword" || !inventory.includes("sword") || hero.weapon) return null;
        hero.weapon = "sword";
        return {};
      case "store":
        if (step < 3 || !at(hero, CHEST) || !inventory.includes(command.item!)) return null;
        chest.push(command.item!);
        if (hero.weapon === command.item) hero.weapon = null;
        return without(inventory);
      case "take":
        if (step < 3 || !at(hero, CHEST) || !chest.includes(command.item!) || inventory.length >= 3) return null;
        inventory.push(command.item!);
        return defects.includes("duplicates") ? {} : without(chest);
      case "talk":
        if (step < 5 || state.quest !== "open" || distance(hero, PRISONER) !== 1) return null;
        if (command.choice === "refuse") { state.quest = "refused"; return {}; }
        if (command.choice !== "help" || !inventory.includes("potion")) return null;
        state.quest = "helped";
        inventory.splice(inventory.indexOf("potion"), 1);
        return {};
      case "move": {
        const move = MOVES[command.dir!];
        if (!move) return null;
        const to = { x: hero.x + move[0], y: hero.y + move[1] };
        if (solid(state, to.x, to.y)) return null;
        if (step >= 8 && at(hero, MUD) && !state.stuck) { state.stuck = true; return { stuck: true } as object; }
        const enemy = state.enemies.find((enemy) => at(enemy, to));
        if (enemy) return { blow: enemy };
        Object.assign(hero, to);
        const found = state.items.findIndex((item) => at(item, to));
        if (found >= 0 && (step < 3 || inventory.length < 3)) inventory.push(...state.items.splice(found, 1).map(({ item }) => item));
        return {};
      }
      default: return null;
    }
  }

  function act(game: State, command: Command): { game: State; accepted: boolean } {
    if (game.phase !== "playing") return { game, accepted: false };
    const state = copy(game);
    const done = perform(state, command);
    if (!done) return { game, accepted: false };
    const { hero } = state;
    state.turn++;
    if (!("stuck" in done)) state.stuck = false;
    const together = step >= 7 && !defects.includes("old-combat");
    const strike = () => {
      if (done.blow) done.blow.hp -= (3 + (hero.weapon ? 2 : 0)) * scale;
      state.enemies = state.enemies.filter(({ hp }) => hp > 0);
    };
    const escaped = MAP[hero.y][hero.x] === ">";
    if (!together) strike();
    if (escaped) {
      state.phase = "won";
      if (step >= 5) state.ending = state.quest === "helped" ? "friend" : "alone";
    } else {
      for (const enemy of state.enemies) {
        const far = distance(enemy, hero);
        const reach = enemy.id === "guard" && state.quest === "refused" ? Infinity : step >= 4 ? 4 : 5;
        if (far === 1) {
          hero.hp -= stats[enemy.id].attack * scale / (done.block ? 2 : 1);
          if (step >= 2 && enemy.id === "rat" && !done.block) hero.poison = 3;
        } else if (far <= reach) {
          const [dx, dy] = [hero.x - enemy.x, hero.y - enemy.y];
          const to = Math.abs(dx) >= Math.abs(dy) ? { x: enemy.x + Math.sign(dx), y: enemy.y } : { x: enemy.x, y: enemy.y + Math.sign(dy) };
          if (!solid(state, to.x, to.y) && !state.enemies.some((other) => at(other, to))) Object.assign(enemy, to);
        }
      }
    }
    if (together) strike();
    if (hero.poison > 0 && !(escaped && step >= 9)) {
      hero.hp -= scale;
      hero.poison--;
    }
    if (hero.hp <= 0) Object.assign(state, { phase: "lost", ending: null });
    hero.hp = Math.max(0, hero.hp);
    return { game: state, accepted: true };
  }

  function look({ turn, phase, hero, enemies, items, inventory, chest, quest, ending }: State): object {
    const { x, y, hp, maxHp, weapon, poison } = hero;
    return copy({
      turn, phase, hero: { x, y, hp, maxHp, ...(step >= 1 && { weapon }), ...(step >= 2 && !defects.includes("forgets-poison") && { poison }) },
      enemies, items, inventory, ...(step >= 3 && { chest }), ...(step >= 5 && { quest, ending }),
    });
  }

  const save = (state: State) => JSON.stringify({ version: step, state });

  function load(text: string): State {
    const { version, state } = JSON.parse(text) as { version: number; state: State };
    if (typeof version !== "number" || !state?.hero) throw new Error("This is not a save");
    if (defects.includes("no-migration")) return state;
    if (version < 1 && step >= 1) state.items.push({ item: "sword", x: 2, y: 6 });
    if (version < 3 && step >= 3) state.chest = ["potion", "potion"];
    const units = [state.hero, ...state.enemies];
    if (version < 5 && step >= 5) for (const unit of units) if (at(unit, PRISONER)) unit.y = 2;
    if (version < 6 && step >= 6) for (const unit of units) unit.hp *= 10;
    if (version < 6 && step >= 6) state.hero.maxHp *= 10;
    if (version < 8 && step >= 8) {
      for (const unit of units) {
        if (!water(unit.x, unit.y)) continue;
        while (solid(state, unit.x, unit.y) || units.some((other) => other !== unit && at(other, unit))) unit.y--;
      }
    }
    return state;
  }

  return { newGame, act, look, save, load, ...(step >= 10 && { version: "1.0.0" }) };
}
