// Other rules for the skeleton of the encounter, to compare from a shared turn. They are examples for the
// tool and not a proposal: tuning the enemy is the experiment in experiments/.
import { defineGame } from "../../runtime/sim/index.ts";
import type { Policy } from "../../runtime/testing/corpus.ts";
import type { RuleSets } from "../../runtime/agent/index.ts";
import { isWalkable, STAIRS_DOWN } from "./dungeon.ts";
import { encounter, landing, report } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { DEFAULT_ENEMY_RULES, enemyTurn } from "./roguelike.ts";
import type { Level, Vec2 } from "./roguelike.ts";

export type SkeletonRules = Readonly<{
  /** The skeleton ignores a hero more than this many steps away. */
  alertRadius: number;
  /** With fewer HP than this it steps away from the hero, or waits if something is in the way. 0: never. */
  retreatBelow: number;
}>;

const NORMAL: SkeletonRules = { alertRadius: DEFAULT_ENEMY_RULES.alertRadius, retreatBelow: 0 };

/** One step away along the longer axis, as the pursuit goes along it. Null if the skeleton does not see a hero nearby. */
function retreat(level: Level, alertRadius: number): Level | null {
  const { player: { pos: hero }, entities: [skeleton], fov, dungeon } = level;
  const [dx, dy] = [skeleton.pos.x - hero.x, skeleton.pos.y - hero.y];
  if (!fov.visible[skeleton.pos.y][skeleton.pos.x] || Math.abs(dx) + Math.abs(dy) > alertRadius) return null;
  const away: Vec2 = Math.abs(dx) >= Math.abs(dy) ? { x: skeleton.pos.x + Math.sign(dx), y: skeleton.pos.y }
    : { x: skeleton.pos.x, y: skeleton.pos.y + Math.sign(dy) };
  const pos = isWalkable(dungeon.tiles[away.y][away.x]) ? away : skeleton.pos;
  // With no radius nobody chases or hits, and the hero still looks around
  return { ...enemyTurn(level, { alertRadius: 0, restEvery: 0 }), entities: [{ ...skeleton, pos }] };
}

/**
 * The encounter with other rules for the skeleton. Without options it is the encounter itself. Any other rules
 * have their own ID, so a recording says which ones made it.
 */
export function encounterWith(options: Partial<SkeletonRules> = {}): typeof encounter {
  const unknown = Object.keys(options).find((name) => !Object.hasOwn(NORMAL, name));
  if (unknown !== undefined) throw new Error(`Unknown rule "${unknown}". Use ${Object.keys(NORMAL).join(" or ")}`);
  const rules = { ...NORMAL, ...options };
  const { alertRadius, retreatBelow } = rules;
  const wrong = Object.entries(rules).find(([, value]) => !(Number.isInteger(value) && value >= 0));
  if (wrong) throw new Error(`${wrong[0]} must be a whole number from 0, not ${JSON.stringify(wrong[1])}`);
  const changed = (Object.keys(NORMAL) as (keyof SkeletonRules)[]).filter((name) => rules[name] !== NORMAL[name]);
  if (changed.length === 0) return encounter;

  return defineGame({
    ...encounter,
    id: `${encounter.id} with ${changed.map((name) => `${name} ${rules[name]}`).join(", ")}`,
    systems: encounter.systems!.map((system) => system.id !== "enemies" ? system : {
      id: "enemies",
      run(state: Encounter, ctx) {
        if (state.game.phase !== "playing") return state;
        const { hp } = state.game.entities[0];
        const game = (hp > 0 && hp < retreatBelow ? retreat(state.game, alertRadius) : null)
          ?? enemyTurn(state.game, { ...DEFAULT_ENEMY_RULES, alertRadius }, landing(ctx));
        report(state.game, game, ctx);
        return { ...state, game };
      },
    }),
  });
}

export const encounterRules: RuleSets<typeof encounter> = {
  make: encounterWith,
  sets: { "unchanged": {}, "short-sight": { alertRadius: 4 }, "retreat": { retreatBelow: 3 } },
};

/** Goes for the skeleton while it lives, then for the stairs. The room has no inner walls, so the way is always free. */
export const fighter: Policy<typeof encounter> = {
  id: "fighter",
  version: 1,
  play: () => ({ game: { player: { pos }, entities: [skeleton], dungeon: { tiles } } }) => {
    const y = tiles.findIndex((row) => row.includes(STAIRS_DOWN));
    const goal = skeleton.hp > 0 ? skeleton.pos : { x: tiles[y].indexOf(STAIRS_DOWN), y };
    const [dx, dy] = [goal.x - pos.x, goal.y - pos.y];
    const direction = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" as const : "left" as const) : (dy > 0 ? "down" as const : "up" as const);
    return [{ type: "move", direction }];
  },
};

export const encounterEnded = ({ game: { phase } }: Encounter) => phase === "playing" ? null : phase === "won" ? "won" as const : "lost" as const;
