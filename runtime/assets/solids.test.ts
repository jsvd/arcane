import { describe, it, assert } from "../testing/harness.ts";
import { atan2, ball, both, box, clay, lathe, limb, moved, part, placed, without } from "./solids.ts";
import type { Solid, Vec } from "./solids.ts";

const near = (actual: number, expected: number, within = 1e-9): void =>
  assert.ok(Math.abs(actual - expected) <= within, `${actual} is not ${expected}`);
const at = ({ d }: Solid, [x, y, z]: Vec): number => d(x, y, z);

describe("solids", () => {
  it("say how far a place is from their surface, below 0 inside", () => {
    near(at(ball([1, 2, 3], 5), [1, 2, 11]), 3);
    near(at(ball([1, 2, 3], 5), [1, 2, 3]), -5);
    near(at(ball([0, 0, 0], [10, 4, 6]), [10, 0, 0]), 0);
    near(at(ball([0, 0, 0], [10, 4, 6]), [0, 4, 0]), 0);
    near(at(box([0, 0, 10], [4, 5, 10], 1), [0, 0, 22]), 2);
    near(at(box([0, 0, 10], [4, 5, 10], 0), [4 + 3, 5 + 4, 10]), 5);
    // As thick as 4 at one end and 2 at the other, so 3 in the middle
    const leg = limb([0, 0, 20], [0, 0, 0], 4, 2);
    near(at(leg, [4, 0, 20]), 0);
    near(at(leg, [0, 3, 10]), 0);
    near(at(leg, [0, 0, -2]), 0);
  });

  it("are turned around the upright axis from heights and radii", () => {
    const cup = lathe([0, 0, 5], [[0, 6], [10, 6]], 0);
    near(at(cup, [6, 0, 10]), 0);
    near(at(cup, [0, -8, 10]), 2);
    near(at(cup, [0, 0, 18]), 3);
    assert.ok(at(cup, [3, 3, 10]) < 0);
    // Half as wide halfway up
    near(at(lathe([0, 0, 0], [[0, 8], [8, 0]], 0), [4, 0, 4]), 0);
  });

  it("are joined, cut and sliced", () => {
    const [a, b] = [ball([0, 0, 0], 10), ball([12, 0, 0], 10)];
    // Halfway between the two, soft clay fills the notch by a quarter of its softness
    const far = at(a, [6, 0, 9]);
    near(at(clay(4, a, b), [6, 0, 9]), far - 1);
    near(at(clay(4, a, b), [-10, 0, 0]), 0);
    assert.ok(at(both(a, b), [0, 0, 0]) > 0 && at(both(a, b), [6, 0, 0]) < 0);
    assert.ok(at(without(a, b), [6, 0, 0]) > 0 && at(without(a, b), [-6, 0, 0]) < 0);
  });

  it("lie inside the ball that is said to be around them", () => {
    const solids: Record<string, Solid> = {
      ball: ball([3, 1, 2], [9, 4, 6]), limb: limb([0, 0, 0], [9, 3, 12], 2, 5), box: box([1, 2, 3], [7, 2, 9]),
      lathe: lathe([2, 0, 1], [[3, 4], [10, 9], [16, 2]]), "clay, all at one place": clay(8, ball([0, 0, 5], 6), ball([0, 0, 5], 6), ball([0, 0, 5], 6)),
      clay: clay(6, ball([0, 0, 5], 6), limb([4, 0, 5], [15, 0, 9], 3)), without: without(ball([0, 0, 0], 8), ball([8, 0, 0], 5)),
      moved: moved(limb([0, 0, 0], [9, 3, 12], 2, 5), { at: [20, -4, 6], turn: 1, tilt: 0.4, tip: 2 }),
    };
    for (const [name, solid] of Object.entries(solids)) {
      const { c: [cx, cy, cz], r } = solid;
      for (let x = -30; x <= 40; x += 1.5) for (let y = -30; y <= 30; y += 1.5) for (let z = -30; z <= 40; z += 1.5) {
        const [dx, dy, dz] = [x - cx, y - cy, z - cz];
        if (at(solid, [x, y, z]) < 0) assert.ok(dx * dx + dy * dy + dz * dz <= r * r * 1.0001, `${name} at ${x}, ${y}, ${z}`);
      }
    }
  });

  it("are tipped, tilted, turned and moved, in this order, and their paint with them", () => {
    const quarter = Math.PI / 2;
    // A stick that points ahead, to the right hand, and up
    const ahead = ball([10, 0, 0], 1);
    const there = (where: Parameters<typeof moved>[1], place: Vec): void => {
      const one = moved(ahead, where);
      near(at(one, place), -1);
      place.forEach((value, i) => near(one.c[i], value));
    };
    there({ turn: quarter }, [0, 10, 0]);
    there({ tilt: quarter }, [0, 0, 10]);
    there({ tip: quarter }, [10, 0, 0]);
    there({ tilt: quarter, turn: quarter, at: [1, 2, 3] }, [1, 2, 13]);
    near(at(moved(ball([0, 0, 10], 1), { tip: quarter }), [0, -10, 0]), -1);
    const [{ solid, paint }] = placed([part(ahead, (x) => [x, 0, 0])], { turn: quarter, at: [5, 0, 0] });
    near(at(solid, [5, 10, 0]), -1);
    assert.equal(typeof paint === "function" && Math.round(paint(5, 10, 0)[0]), 10);
  });

  it("have the angle of every place around them", () => {
    for (const [y, x, angle] of [[0, 1, 0], [1, 1, Math.PI / 4], [1, 0, Math.PI / 2], [1, -1, (3 * Math.PI) / 4], [0, -1, Math.PI], [-1, 0, -Math.PI / 2], [0, 0, 0]]) near(atan2(y, x), angle, 1e-15);
    for (let i = 0; i < 1000; i++) {
      const y = ((i * 37) % 101) - 50, x = ((i * 61) % 97) - 48;
      near(atan2(y, x), Math.atan2(y, x), 1e-15);
    }
  });
});
