/** Armor takes 2 off each hit on the hero, until four hits have worn it out. */
export type Armor = { points: number };

export const newArmor = (): Armor => ({ points: 4 });

export const absorb = (armor: Armor | null, amount: number): number =>
  armor && armor.points > 0 ? Math.max(0, amount - 2) : amount;

/** After a hit that hurt the hero. */
export const wear = (armor: Armor | null): Armor | null =>
  armor && armor.points > 0 ? { points: armor.points - 1 } : armor;
