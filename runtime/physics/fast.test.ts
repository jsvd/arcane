/** Fast bodies and what is in their way, from as many starts as the tests of the Rust physics had. */
import { assert, describe, it } from "../testing/harness.ts";
import { addBody, createBox, createKind, createPhysics, getBody, stepPhysics } from "./index.ts";
import type { Contact, Kind, Shape } from "./index.ts";

const circle = (radius: number): Shape => ({ type: "circle", radius });
const box = (halfW: number, halfH: number): Shape => ({ type: "box", halfW, halfH });

/** Fly from `x` at something in the middle. Returns the body, and all contacts on the way. */
function fly(target: Kind, body: Kind, x: number, speed: number, ticks: number) {
  let physics = addBody(createPhysics(), { id: "target", kind: target, x: 0, y: 0 });
  physics = addBody(physics, { id: "body", kind: body, x, y: 0, vx: speed });
  const contacts: Contact[] = [];
  for (let i = 0; i < ticks; i++) {
    const next = stepPhysics(physics, 1 / 60);
    physics = next.physics;
    contacts.push(...next.contacts);
  }
  return { ...getBody(physics, "body"), contacts };
}

// The starts are spread over the way of two sub-steps, so the last one before the target ends at many distances from it
describe("a fast body", () => {
  const bodies = { ball: circle(5), box: box(5, 5), "box that can turn": createBox(5, 5) };

  it("does not pass through a wall 2 units wide, in 1,920 flights", () => {
    let flights = 0;
    for (const [name, shape] of Object.entries(bodies)) {
      const body = createKind(shape, { bounce: 0 });
      for (const wall of [box(1, 50), createBox(1, 50)]) {
        const target = createKind(wall, { type: "fixed", bounce: 0 });
        for (const speed of [1_500, 2_000, 6_000, 20_000]) {
          for (let gap = 0; gap < 80; gap++) {
            const start = -6 - gap / 40 * speed / 240;
            const { x } = fly(target, body, start, speed, 15);
            assert.ok(x < -5.9, `${name} from ${start} at ${speed} ended at ${x}`);
            flights++;
          }
        }
      }
    }
    assert.equal(flights, 1_920);
  });

  it("leaves with the speed that the bounce says, and never without a contact", () => {
    for (const [name, shape] of Object.entries(bodies)) {
      for (const [type, bounce, speed] of [["fixed", 1, 100], ["fixed", 1, 2_000], ["fixed", 0.5, 600], ["moved", 1, 600]] as const) {
        const target = createKind(box(5, 50), { type, bounce, friction: 0 });
        for (let gap = 0; gap < 40; gap++) {
          const start = -10 - gap * 0.37;
          const { vx, contacts } = fly(target, createKind(shape, { bounce, friction: 0 }), start, speed, 20);
          const what = `${name} from ${start} at ${speed}`;
          assert.ok(Math.abs(-vx / speed - bounce) < 1e-4, `${what} leaves with ${vx}`);
          assert.ok(contacts.length > 0, `${what} had no contact`);
        }
      }
    }
  });
});
