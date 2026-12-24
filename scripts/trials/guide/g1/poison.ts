/**
 * A hit of the skeleton poisons the hero for three turns. Each costs 1 HP, and hits do double damage meanwhile.
 * Drinking the antidote takes a turn.
 */
export type Poison = { turns: number; antidotes: number };

export const newPoison = (): Poison => ({ turns: 0, antidotes: 1 });

export const frail = (poison: Poison | null, amount: number): number =>
  poison && poison.turns > 0 ? amount * 2 : amount;

/** After a hit that hurt the hero. */
export const infect = (poison: Poison | null): Poison | null => poison && { ...poison, turns: 3 };

/** One turn of poison. The encounter takes the HP. */
export const sting = (poison: Poison): Poison => ({ ...poison, turns: poison.turns - 1 });

export const canDrink = (poison: Poison | null): boolean => !!poison && poison.turns > 0 && poison.antidotes > 0;
