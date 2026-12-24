/**
 * {{PROJECT_NAME}} - Content
 *
 * Items and enemies as data. Add an entry here and the rules, the agent and the tests know it.
 */

export const ITEMS = {
  dagger: { name: "Dagger", attack: 1 },
  sword: { name: "Sword", attack: 4 },
};
export type ItemId = keyof typeof ITEMS;
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export const ENEMIES = {
  goblin: { name: "Goblin", hp: 6, attack: 2, loot: "sword" },
  ogre: { name: "Ogre", hp: 15, attack: 4, loot: null },
} satisfies Record<string, { name: string; hp: number; attack: number; loot: ItemId | null }>;
export type EnemyId = keyof typeof ENEMIES;

/** The enemies of the cellar, in the order they appear. */
export const CELLAR: readonly EnemyId[] = ["goblin", "ogre"];
