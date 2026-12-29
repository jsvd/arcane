type Id = string | number;
/** The names of the fields that hold a number. */
type NumberField<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T] & string;

/**
 * Where things are between two ticks, for drawing them on a screen that shows more pictures than there are ticks.
 *
 * Returns what is there `now`, in the same order, with `x` and `y` on the way from `before`. Everything else
 * comes from `now`: which drawing of an animation somebody shows cannot be mixed. Things that are new stand where
 * they are, and things that are gone are not in the list. Neither list is changed.
 *
 * @param before - The same things one tick earlier, found by their `id`. If your rules change things in place,
 *   copy the places at the start of each tick, or both lists are the same.
 * @param now - The things after the last tick.
 * @param fraction - How far to go, from 0 for `before` to 1 for `now`. Take `fraction` of the ticker.
 * @param options.jump - Whoever moved further than this in one tick went to another place, and does not slide
 *   there. Default: no limit.
 * @param options.also - More fields with numbers to mix, such as `["z"]`. Not for angles, which would turn the
 *   long way round at 360 degrees.
 *
 * @example
 * let before: { id: number; x: number; y: number }[] = [];
 * ticker.advance(dt, () => {
 *   before = birds.map(({ id, x, y }) => ({ id, x, y }));
 *   moveBirds(birds);
 * });
 * for (const bird of mixPlaces(before, birds, ticker.fraction, { jump: 100 })) drawBird(bird);
 */
export function mixPlaces<
  T extends Readonly<{ id: Id; x: number; y: number }>, F extends NumberField<T> = never,
>(
  before: readonly Readonly<Pick<T, "id" | "x" | "y" | F>>[], now: readonly T[], fraction: number,
  options: Readonly<{ jump?: number; also?: readonly F[] }> = {},
): T[] {
  const { jump = Infinity, also = [] } = options;
  const fields = ["x", "y", ...also] as const;
  const places = new Map<Id, (typeof before)[number]>(before.map((thing) => [thing.id, thing]));
  if (places.size < before.length) {
    const twice = before.find((thing) => places.get(thing.id) !== thing)!;
    throw new Error(`Two things have the id ${JSON.stringify(twice.id)}, so it is unknown which one moved. Give each an id of its own`);
  }
  return now.map((thing) => {
    const from = places.get(thing.id);
    if (!from) return thing;
    const ways = fields.map((field) => (thing[field] as number) - (from[field] as number));
    if (Math.hypot(...ways) > jump) return thing;
    return { ...thing, ...Object.fromEntries(fields.map((field, i) => [field, (from[field] as number) + ways[i] * fraction])) };
  });
}
