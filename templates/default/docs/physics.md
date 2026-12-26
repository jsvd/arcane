# Physics

Two different things: helpers for boxes that never turn, which most games need, and rigid bodies that fall, bounce, stack, swing and turn.

## Boxes That Never Turn

For platforms, bullets, pickups and a ball against bricks:

```typescript
import { aabbOverlap, circleAABBResolve } from "@arcane/runtime/physics";

if (aabbOverlap(a, b)) { /* AABB vs AABB overlap */ }
const normal = circleAABBResolve(cx, cy, radius, box);  // returns {nx, ny} or null
```

## Rigid Bodies

The bodies are plain data in the state of a game made with [`defineGame`](simulation.md). Every function takes the physics and returns new physics. So saves, recordings, going back, previews of agents and tests in Node work with them as with everything else.

```typescript
import { addBody, applyImpulse, createKind, createPhysics, getBody, stepPhysics } from "@arcane/runtime/physics";
import { defineGame } from "@arcane/runtime/sim";

// What bodies are made of. Once, outside the rules
const wall = createKind({ type: "box", halfW: 400, halfH: 20 }, { type: "fixed" });
const ball = createKind({ type: "circle", radius: 10 }, { bounce: 0.6 });

export const bounce = defineGame({
  id: "bounce", revision: 1, tickRate: 60,
  events: { knocked: { hard: "number" } },
  setup() {
    let physics = createPhysics({ gravity: { x: 0, y: 400 } });  // y goes down
    physics = addBody(physics, { id: "floor", kind: wall, x: 400, y: 580 });  // position = its middle
    physics = addBody(physics, { id: "ball", kind: ball, x: 400, y: 100 });
    return { physics };
  },
  actions: {
    kick: { description: "Kick the ball up", run: (s) => ({ ...s, physics: applyImpulse(s.physics, "ball", 0, -300) }) },
  },
  systems: [{
    id: "physics",
    run(s, ctx) {
      const { physics, contacts } = stepPhysics(s.physics, 1 / 60);
      // `push` is how hard. Small for a body that rests
      for (const { a, b, push } of contacts) if (push > 50 && (a === "ball" || b === "ball")) ctx.emit("knocked", { hard: push });
      return { ...s, physics };
    },
  }],
});
```

Draw from the state:

```typescript
const { x, y, angle } = getBody(world.state.physics, "ball");
drawCircle(x, y, 10, { color: rgb(255, 120, 60) });
for (const body of world.state.physics.bodies) drawBody(body, { color: rgb(90, 90, 110), w: 40, h: 40 });  // from game
```

## Kinds and Shapes

| Kind | |
| --- | --- |
| `type: "free"` | Falls and is pushed. The default |
| `type: "fixed"` | Walls and ground. Nothing moves it |
| `type: "moved"` | Goes as its velocity says, and pushes free bodies: lifts, flippers, doors. Set `vx`, `vy` or `spin` with `setBody` |
| `mass`, `bounce`, `friction` | Default: 1, 0.3 and 0.5 |
| `layer`, `mask` | Two bodies collide if each one's `layer` has a bit in common with the other one's `mask`. Default: 1 and 0xffff, which is everything |

| Shape | |
| --- | --- |
| `{ type: "circle", radius }` | |
| `{ type: "box", halfW, halfH }` | Never turns. Good for walls and characters |
| `createBox(halfW, halfH)` | A box that turns |
| `{ type: "polygon", points: [[0, -20], [20, 20], [-20, 20]] }` | Convex, from 3 points |

## Changing Bodies

```typescript
physics = setBody(physics, "lift", { vy: -40 });                 // place, speed, angle, spin or kind
physics = applyImpulse(physics, "ball", 0, -200);                // a hit, once
stepPhysics(physics, 1 / 60, { ball: { x: 100 } });              // wind: a force for this tick, by body
physics = removeBody(physics, "ball");                           // takes its joints along
```

Give each body a name of its own. For many alike, count in the state: `` id: `crate-${s.made}` ``.

## Joints

```typescript
physics = addPin(physics, "hinge", "post", "door", [120, 300]);                             // turn around a point
physics = addJoint(physics, { id: "rope", a: "hook", b: "lamp", hold: { length: 50 } });    // stay so far apart
physics = addJoint(physics, { id: "spring", a: "car", b: "wheel", hold: { length: 30 }, spring: { frequency: 5, damping: 0.7 } });
physics = removeJoint(physics, "rope");
```

## Asking Where Things Are

```typescript
const ground = castRay(s.physics, hero.x, hero.y, 0, 1, 20, { ignore: ["hero"] });  // does the hero stand on something?
bodiesAt(s.physics, mouse.x, mouse.y);                                              // names of the bodies under a point
bodiesIn(s.physics, { x: 0, y: 0, w: 200, h: 100 });                                // and in a box
```

## Good to Know

- **Fixed ticks.** Always step by the same time, `1 / tickRate`. A recording plays again exactly, in every host.
- **Cost.** In Node on a slow shared computer, a tick took about 0.1 ms for a pinball table and 1.3 ms for 100 bodies that all move. Bodies that rest fall asleep and cost little. Beyond a few hundred, think again.
- **Fast bodies stop at thin walls**, within limits. Not covered, and seen to fail in trials: polygons that spin, a long thin one from 1,000 units a second, a square at 6,000, and a resting body next to a wall that is hit by one at 6,000. Make walls thicker or limit the speed there, and test your fastest body.
- The demos `pinball` and `physics-playground` of the engine are whole games on it.
