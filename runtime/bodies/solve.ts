// One tick of rigid bodies. A port of core/src/physics in 64-bit numbers, with sums in the same order,
// so that scripts/physics/study.mjs can compare every bit with Rust. What it leaves out is listed in scripts/physics/rust/build.rs.
import { cos, sin } from "../sim/trig.ts";
import { clamp, cornersOf, hit, placed, touch } from "./narrow.ts";
import type { Mover } from "./narrow.ts";
import type { Body, Contact, Force, Joint, Kind, Physics } from "./types.ts";

const SUB_STEPS = 4;
const ROUNDS = 10;
/** Bodies closer than this are looked at, so that fast ones do not pass through each other. */
const MARGIN = 5;

/** One spot of a pair. The names follow the usual formulas: `ra` is the arm from a's center, `jn` the push so far. */
type Spot = {
  readonly corner: number;
  /** The spot as seen from each body, before it turns. */
  readonly ax: number; readonly ay: number; readonly bx: number; readonly by: number;
  readonly depth: number;
  raX: number; raY: number; rbX: number; rbY: number;
  raN: number; rbN: number; raT: number; rbT: number;
  massN: number; massT: number;
  jn: number; jt: number;
};
type Pair = {
  readonly key: number; readonly a: Mover; readonly b: Mover; readonly ia: number; readonly ib: number;
  readonly spots: Spot[];
  nx: number; ny: number;
  readonly friction: number;
  bounce: number;
  /** How deep each spot is once the bodies have moved. */
  deep1: number; deep2: number;
  /** How far down it is. */
  readonly y: number;
};

/** What `Kind` implies. A kind is shared by all ticks, so this is worked out once. */
type Derived = Pick<Mover, "free" | "invMass" | "invInertia" | "corners">;
const derived = new WeakMap<Kind, Derived>();
function derive(kind: Kind): Derived {
  let known = derived.get(kind);
  if (!known) {
    const { type, mass } = kind;
    const heavy = type === "fixed" || mass <= 0;
    const inertia = heavy ? 0 : inertiaOf(kind);
    known = { free: type === "free", invMass: heavy ? 0 : 1 / mass, invInertia: inertia > 0 ? 1 / inertia : 0, corners: cornersOf(kind) };
    derived.set(kind, known);
  }
  return known;
}

function inertiaOf({ shape, mass }: Kind): number {
  if (shape.type === "circle") return 0.5 * mass * shape.radius * shape.radius;
  if (shape.type === "box") return 0;
  let sum = 0;
  let area = 0;
  shape.points.forEach(([x0, y0], i) => {
    const [x1, y1] = shape.points[(i + 1) % shape.points.length];
    const cross = Math.abs(x0 * y1 - x1 * y0);
    sum += cross * (x0 * x0 + x0 * x1 + x1 * x1 + y0 * y0 + y0 * y1 + y1 * y1);
    area += cross;
  });
  return area === 0 ? 0 : mass * sum / (6 * area);
}

export function moverOf({ kind, x, y, angle, vx, vy, spin, still, asleep }: Body): Mover {
  const { free, invMass, invInertia, corners } = derive(kind);
  return {
    kind, free, invMass, invInertia, corners, world: new Float64Array(corners.length), moved: true,
    x, y, angle, cos: cos(angle), sin: sin(angle), vx, vy, spin, still, asleep,
  };
}

/** The bodies one tick later, and which of them pushed each other. */
export function solve(physics: Physics, dt: number, forces: Readonly<Record<string, Force>> = {}): Readonly<{ physics: Physics; contacts: readonly Contact[] }> {
  const { gravity, bodies, joints } = physics;
  const movers = bodies.map(moverOf);
  const places = new Map(bodies.map(({ id }, i) => [id, i]));
  const place = (id: string): Mover => {
    const i = places.get(id);
    if (i === undefined) throw new Error(`A joint holds on to "${id}", which is not a body`);
    return movers[i];
  };
  const links = joints.map((joint) => ({ joint, a: place(joint.a), b: place(joint.b) }));
  const count = bodies.length;
  const sub = dt / SUB_STEPS;
  const pull = Math.sqrt(gravity.x * gravity.x + gravity.y * gravity.y);
  const pulled = Object.entries(forces).map(([id, { x = 0, y = 0, turn = 0 }]) => ({ m: movers[places.get(id)!], x, y, turn }));
  const contacts = new Map<number, { -readonly [K in keyof Contact]: Contact[K] }>();
  let pushes = readPushes(physics.pushes, count);
  let pairs: Pair[] = [];

  for (let i = 0; i < SUB_STEPS; i++) {
    // First only the velocities. A body that moved now could be behind a thin wall before anything looks
    for (const m of movers) {
      if (!m.free || m.asleep) continue;
      m.vx += gravity.x * m.kind.mass * m.invMass * sub;
      m.vy += gravity.y * m.kind.mass * m.invMass * sub;
    }

    for (const { m, x, y, turn } of pulled) {
      if (!m.free) continue;
      m.vx += x * m.invMass * sub;
      m.vy += y * m.invMass * sub;
      m.spin += turn * m.invInertia * sub;
    }

    pairs = findPairs(movers, sub);
    // The lowest first, which settles piles in fewer rounds
    pairs.sort((one, two) => two.y - one.y);
    for (const pair of pairs) prepare(pair, pull * sub * 1.5);
    for (const pair of pairs) {
      const known = pushes.get(pair.key);
      if (known) for (const spot of pair.spots) {
        for (const { corner, jn, jt } of known) {
          if (corner !== spot.corner) continue;
          spot.jn = jn * 0.95;
          spot.jt = jt * 0.95;
        }
      }
    }
    for (const { a, b, nx, ny, spots } of pairs) {
      for (const spot of spots) {
        const { jn, jt, raX, raY, rbX, rbY } = spot;
        if (jn === 0 && jt === 0) continue;
        const px = jn * nx + jt * -ny, py = jn * ny + jt * nx;
        if (a.free) {
          a.vx -= px * a.invMass;
          a.vy -= py * a.invMass;
          a.spin -= (raX * py - raY * px) * a.invInertia;
        }
        if (b.free) {
          b.vx += px * b.invMass;
          b.vy += py * b.invMass;
          b.spin += (rbX * py - rbY * px) * b.invInertia;
        }
      }
    }

    for (let round = 0; round < ROUNDS; round++) {
      if (round % 2 === 0) for (let k = 0; k < pairs.length; k++) push(pairs[k], sub);
      else for (let k = pairs.length - 1; k >= 0; k--) push(pairs[k], sub);
      for (const { joint, a, b } of links) if (a.free || b.free) pullJoint(joint, a, b, sub, round);
    }
    pushes = new Map(pairs.map(({ key, spots }) => [key, spots]));
    for (const m of movers) {
      if (m.kind.type === "fixed" || m.asleep) continue;
      m.x += m.vx * sub;
      m.y += m.vy * sub;
      if (m.spin !== 0) {
        m.angle += m.spin * sub;
        m.cos = cos(m.angle);
        m.sin = sin(m.angle);
      }
      m.moved = true;
    }
    for (const pair of pairs) {
      let push = pair.bounce > 0 ? bounce(pair) : 0;
      for (const { jn } of pair.spots) push += jn;
      if (push === 0) continue;
      const known = contacts.get(pair.key);
      if (known) known.push += push;
      else {
        const { a, ia, ib, nx, ny, spots: [{ ax, ay }] } = pair;
        const at = [ax * a.cos - ay * a.sin + a.x, ax * a.sin + ay * a.cos + a.y] as const;
        contacts.set(pair.key, { a: bodies[ia].id, b: bodies[ib].id, nx, ny, at, push });
      }
    }

    for (let round = 0; round < 3; round++) {
      for (const pair of pairs) {
        const near = touch(pair.a, pair.b, MARGIN);
        if (near) {
          pair.nx = hit.nx;
          pair.ny = hit.ny;
        }
        pair.deep1 = near ? hit.spots[0].depth : 0;
        pair.deep2 = near && hit.count > 1 ? hit.spots[1].depth : 0;
      }
      if (round % 2 === 0) for (let k = 0; k < pairs.length; k++) separate(pairs[k]);
      else for (let k = pairs.length - 1; k >= 0; k--) separate(pairs[k]);
      for (const { joint, a, b } of links) if (!joint.spring && (a.free || b.free)) moveJoint(joint, a, b);
    }

    // Bodies that still overlap must not go deeper
    for (const { a, b, nx, ny, deep1, deep2 } of pairs) {
      if (deep1 <= 0.01 && deep2 <= 0.01) continue;
      const vnA = a.vx * nx + a.vy * ny;
      if (a.free && vnA > 0) {
        a.vx -= vnA * nx;
        a.vy -= vnA * ny;
      }
      const vnB = b.vx * nx + b.vy * ny;
      if (b.free && vnB < 0) {
        b.vx -= vnB * nx;
        b.vy -= vnB * ny;
      }
    }
  }
  const joined = joints.map(({ a, b }) => [places.get(a)!, places.get(b)!] as const);
  fallAsleep(movers, [...pairs.map(({ ia, ib }) => [ia, ib] as const), ...joined], pull, dt);

  return {
    physics: { ...physics, bodies: bodies.map((body, i) => after(body, movers[i])), pushes: writePushes(pushes, count) },
    contacts: [...contacts.values()],
  };
}

/** A body that did not move stays the same object, so freezing and hashing the state skip it. */
function after(body: Body, { x, y, angle, vx, vy, spin, still, asleep }: Mover): Body {
  const same = x === body.x && y === body.y && angle === body.angle && vx === body.vx && vy === body.vy &&
    spin === body.spin && still === body.still && asleep === body.asleep;
  return same ? body : { id: body.id, kind: body.kind, x, y, angle, vx, vy, spin, still, asleep };
}

type Push = Pick<Spot, "corner" | "jn" | "jt">;
function readPushes(list: readonly number[], count: number): Map<number, readonly Push[]> {
  const pushes = new Map<number, Push[]>();
  for (let i = 0; i < list.length; i += 5) {
    const key = list[i] * count + list[i + 1];
    const push = { corner: list[i + 2], jn: list[i + 3], jt: list[i + 4] };
    const known = pushes.get(key);
    if (known) known.push(push);
    else pushes.set(key, [push]);
  }
  return pushes;
}
function writePushes(pushes: ReadonlyMap<number, readonly Push[]>, count: number): readonly number[] {
  const list: number[] = [];
  for (const [key, spots] of pushes) {
    for (const { corner, jn, jt } of spots) if (jn !== 0) list.push(Math.floor(key / count), key % count, corner, jn, jt);
  }
  return list;
}

export function edgesOf(m: Mover): { x0: number; y0: number; x1: number; y1: number } {
  if (m.kind.shape.type === "circle") {
    const { radius } = m.kind.shape;
    return { x0: m.x - radius, y0: m.y - radius, x1: m.x + radius, y1: m.y + radius };
  }
  const corners = placed(m);
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < corners.length; i += 2) {
    x0 = Math.min(x0, corners[i]);
    x1 = Math.max(x1, corners[i]);
    y0 = Math.min(y0, corners[i + 1]);
    y1 = Math.max(y1, corners[i + 1]);
  }
  return { x0, y0, x1, y1 };
}

/** Every pair that touches or is about to. Sorted along x, only neighbors are compared. */
function findPairs(movers: readonly Mover[], sub: number): Pair[] {
  const edges = movers.map((m, i) => {
    const { x0, y0, x1, y1 } = edgesOf(m);
    const wide = Math.abs(m.vx) * sub + MARGIN, high = Math.abs(m.vy) * sub + MARGIN;
    return { i, x0: x0 - wide, y0: y0 - high, x1: x1 + wide, y1: y1 + high };
  }).sort((one, two) => one.x0 - two.x0);
  const keys: number[] = [];
  for (let k = 0; k < edges.length; k++) {
    const { i, y0, x1, y1 } = edges[k];
    for (let l = k + 1; l < edges.length; l++) {
      const two = edges[l];
      if (two.x0 > x1) break;
      if (two.y0 <= y1 && y0 <= two.y1) keys.push(i < two.i ? i * movers.length + two.i : two.i * movers.length + i);
    }
  }
  const pairs: Pair[] = [];
  // The result depends on who is solved first, so it must not depend on where the bodies are
  for (const key of new Int32Array(keys).sort()) {
    const ia = Math.floor(key / movers.length), ib = key % movers.length;
    const a = movers[ia], b = movers[ib];
    if (!(a.free || b.free) || (a.kind.layer & b.kind.mask) === 0 || (b.kind.layer & a.kind.mask) === 0) continue;
    if (a.asleep && b.asleep) continue;
    if (!touch(a, b, MARGIN + (Math.abs(a.vx) + Math.abs(a.vy) + Math.abs(b.vx) + Math.abs(b.vy)) * sub)) continue;
    const spots = hit.count > 1 ? [spotOf(hit.spots[0], a, b), spotOf(hit.spots[1], a, b)] : [spotOf(hit.spots[0], a, b)];
    pairs.push({ key, a, b, ia, ib, spots, nx: hit.nx, ny: hit.ny, friction: Math.sqrt(a.kind.friction * b.kind.friction), bounce: 0, deep1: 0, deep2: 0, y: Math.max(a.y, b.y) });
  }
  return pairs;
}

function spotOf({ x, y, depth, corner }: (typeof hit.spots)[0], a: Mover, b: Mover): Spot {
  const ax = x - a.x, ay = y - a.y, bx = x - b.x, by = y - b.y;
  return {
    corner, depth,
    ax: ax * a.cos + ay * a.sin, ay: -ax * a.sin + ay * a.cos, bx: bx * b.cos + by * b.sin, by: -bx * b.sin + by * b.cos,
    raX: 0, raY: 0, rbX: 0, rbY: 0, raN: 0, rbN: 0, raT: 0, rbT: 0, massN: 0, massT: 0, jn: 0, jt: 0,
  };
}

/** Work out what does not change while the velocities do. */
function prepare(pair: Pair, slow: number): void {
  const { a, b, nx, ny, spots } = pair;
  const tx = -ny, ty = nx;
  let total = 0;
  for (const s of spots) {
    arms(s, a, b);
    const { raX, raY, rbX, rbY } = s;
    total += (b.vx + -b.spin * rbY - (a.vx + -a.spin * raY)) * nx + (b.vy + b.spin * rbX - (a.vy + a.spin * raX)) * ny;
    s.raN = raX * ny - raY * nx;
    s.rbN = rbX * ny - rbY * nx;
    s.raT = raX * ty - raY * tx;
    s.rbT = rbX * ty - rbY * tx;
    s.massN = a.invMass + b.invMass + s.raN * s.raN * a.invInertia + s.rbN * s.rbN * b.invInertia;
    s.massT = a.invMass + b.invMass + s.raT * s.raT * a.invInertia + s.rbT * s.rbT * b.invInertia;
  }
  const speed = -(total / spots.length);
  // Slow bodies come to rest instead
  pair.bounce = speed < slow ? 0 : Math.max(a.kind.bounce, b.kind.bounce) * Math.max(speed, 0);
}

function arms(s: Spot, a: Mover, b: Mover): void {
  s.raX = s.ax * a.cos - s.ay * a.sin + a.x - a.x;
  s.raY = s.ax * a.sin + s.ay * a.cos + a.y - a.y;
  s.rbX = s.bx * b.cos - s.by * b.sin + b.x - b.x;
  s.rbY = s.bx * b.sin + s.by * b.cos + b.y - b.y;
}

/** Bodies push each other apart, and rub. */
function push({ a, b, nx, ny, friction, spots }: Pair, sub: number): void {
  const tx = -ny, ty = nx;
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    if (s.massN === 0) continue;
    const vn = (b.vx + -b.spin * s.rbY - (a.vx + -a.spin * s.raY)) * nx + (b.vy + b.spin * s.rbX - (a.vy + a.spin * s.raX)) * ny;
    // Bodies that do not touch yet may come as close as touching
    const jn = Math.max(s.jn + -(vn - Math.min(s.depth, 0) / sub) / s.massN, 0);
    const j = jn - s.jn;
    s.jn = jn;
    if (Math.abs(j) > 1e-8) strike(a, b, j * nx, j * ny, s.raN * j, s.rbN * j);

    const vt = (b.vx + -b.spin * s.rbY - (a.vx + -a.spin * s.raY)) * tx + (b.vy + b.spin * s.rbX - (a.vy + a.spin * s.raX)) * ty;
    const jt = clamp(s.jt + -vt / s.massT, -s.jn * friction, s.jn * friction);
    const f = jt - s.jt;
    s.jt = jt;
    if (Math.abs(f) > 1e-8) strike(a, b, f * tx, f * ty, s.raT * f, s.rbT * f);
  }
}

function strike(a: Mover, b: Mover, jx: number, jy: number, turnA: number, turnB: number): void {
  if (a.free) {
    a.vx -= jx * a.invMass;
    a.vy -= jy * a.invMass;
    a.spin -= turnA * a.invInertia;
  }
  if (b.free) {
    b.vx += jx * b.invMass;
    b.vy += jy * b.invMass;
    b.spin += turnB * b.invInertia;
  }
}

/** Bodies that were stopped get back a part of the speed that they had. Returns how hard they were pushed. */
function bounce(pair: Pair): number {
  const { a, b, nx, ny, spots } = pair;
  const given = [0, 0];
  for (const s of spots) if (s.jn > 0) arms(s, a, b);
  // A push at one corner of a box turns it and changes the speed of the other corner
  for (let pass = 0; pass < 4; pass++) {
    spots.forEach((s, i) => {
      if (!(s.jn > 0)) return;
      const vn = (b.vx - b.spin * s.rbY - a.vx + a.spin * s.raY) * nx + (b.vy + b.spin * s.rbX - a.vy - a.spin * s.raX) * ny;
      const [raN, rbN] = [s.raX * ny - s.raY * nx, s.rbX * ny - s.rbY * nx];
      const mass = (a.free ? a.invMass + raN * raN * a.invInertia : 0) + (b.free ? b.invMass + rbN * rbN * b.invInertia : 0);
      if (mass === 0) return;
      const j = Math.max((pair.bounce - vn) / mass, -given[i]);
      given[i] += j;
      if (a.free) {
        a.vx += -j * nx * a.invMass;
        a.vy += -j * ny * a.invMass;
        a.spin += raN * -j * a.invInertia;
      }
      if (b.free) {
        b.vx += j * nx * b.invMass;
        b.vy += j * ny * b.invMass;
        b.spin += rbN * j * b.invInertia;
      }
    });
  }
  return given[0] + given[1];
}

/** Move bodies that overlap a bit apart. */
function separate(pair: Pair): void {
  if (pair.deep1 > 0.005) separateSpot(pair, pair.deep1);
  if (pair.deep2 > 0.005) separateSpot(pair, pair.deep2);
}
function separateSpot({ a, b, nx, ny }: Pair, depth: number): void {
  const total = a.invMass + b.invMass;
  if (total === 0) return;
  const by = Math.min((depth - 0.005) * 0.2, 0.2) / total;
  shift(a, b, -(by * a.invMass * nx), -(by * a.invMass * ny), by * b.invMass * nx, by * b.invMass * ny);
}

function shift(a: Mover, b: Mover, ax: number, ay: number, bx: number, by: number): void {
  if (a.free) {
    a.x += ax;
    a.y += ay;
    a.moved = true;
  }
  if (b.free) {
    b.x += bx;
    b.y += by;
    b.moved = true;
  }
}

const CENTER = [0, 0] as const;
/** The spots that a joint holds, relative to each center, and the way from the one to the other. */
const ends = { raX: 0, raY: 0, rbX: 0, rbY: 0, dx: 0, dy: 0 };
function endsOf({ hold }: Joint, a: Mover, b: Mover): typeof ends {
  const [pinA, pinB] = "pinA" in hold ? [hold.pinA, hold.pinB] : [CENTER, CENTER];
  const ax = a.x + pinA[0] * a.cos - pinA[1] * a.sin;
  const ay = a.y + pinA[0] * a.sin + pinA[1] * a.cos;
  const bx = b.x + pinB[0] * b.cos - pinB[1] * b.sin;
  const by = b.y + pinB[0] * b.sin + pinB[1] * b.cos;
  ends.raX = ax - a.x;
  ends.raY = ay - a.y;
  ends.rbX = bx - b.x;
  ends.rbY = by - b.y;
  ends.dx = bx - ax;
  ends.dy = by - ay;
  return ends;
}

/** Change velocities so that a joint holds. A spring between centers acts once in a sub-step. */
function pullJoint(joint: Joint, a: Mover, b: Mover, sub: number, round: number): void {
  const { hold, spring } = joint;
  const { raX, raY, rbX, rbY, dx, dy } = endsOf(joint, a, b);
  const relX = b.vx - b.spin * rbY - (a.vx - a.spin * raY);
  const relY = b.vy + b.spin * rbX - (a.vy + a.spin * raX);
  const omega = spring && spring.frequency > 0 ? 2 * Math.PI * spring.frequency : 0;
  if ("length" in hold) {
    if (omega > 0 && round > 0) return;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < 1e-8) return;
    const [nx, ny] = [dx / distance, dy / distance];
    const vn = relX * nx + relY * ny;
    const [raN, rbN] = [raX * ny - raY * nx, rbX * ny - rbY * nx];
    const mass = a.invMass + b.invMass + raN * raN * a.invInertia + rbN * rbN * b.invInertia;
    if (mass < 1e-8) return;
    const j = omega > 0
      ? -(omega * omega * (distance - hold.length) + 2 * spring!.damping * omega * vn) * sub * (1 / mass)
      : -(1 / mass) * vn;
    strike(a, b, j * nx, j * ny, raN * j, rbN * j);
    return;
  }
  const k11 = a.invMass + b.invMass + raY * raY * a.invInertia + rbY * rbY * b.invInertia;
  const k22 = a.invMass + b.invMass + raX * raX * a.invInertia + rbX * rbX * b.invInertia;
  const k12 = -raX * raY * a.invInertia - rbX * rbY * b.invInertia;
  const det = k11 * k22 - k12 * k12;
  if (Math.abs(det) < 1e-8) return;
  let [pull, share, damp] = [0, 1, 0];
  if (omega > 0) {
    const c = 2 * spring!.damping * omega;
    share = 1 / (1 + sub * c);
    pull = omega * omega * sub * share;
    damp = c * sub * share;
  }
  const x = -((1 + damp) * relX + pull * dx);
  const y = -((1 + damp) * relY + pull * dy);
  const jx = 1 / det * (k22 * x - k12 * y) * share;
  const jy = 1 / det * (-k12 * x + k11 * y) * share;
  strike(a, b, jx, jy, raX * jy - raY * jx, rbX * jy - rbY * jx);
}

/** Move the bodies of a rigid joint a bit back to where it holds them. */
function moveJoint(joint: Joint, a: Mover, b: Mover): void {
  const { dx, dy } = endsOf(joint, a, b);
  const total = a.invMass + b.invMass;
  if (total === 0) return;
  let x: number, y: number;
  if ("length" in joint.hold) {
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < 1e-8) return;
    const wrong = distance - joint.hold.length;
    const slack = wrong > 0 ? Math.max(wrong - 0.005, 0) : Math.min(wrong + 0.005, 0);
    const by = clamp(slack * 0.2, -0.2, 0.2) / total;
    [x, y] = [dx / distance, dy / distance];
    shift(a, b, by * a.invMass * x, by * a.invMass * y, -(by * b.invMass * x), -(by * b.invMass * y));
    return;
  }
  if (dx * dx + dy * dy < 1e-8) return;
  [x, y] = [clamp(dx * 0.2, -0.2, 0.2) / total, clamp(dy * 0.2, -0.2, 0.2) / total];
  shift(a, b, x * a.invMass, y * a.invMass, -(x * b.invMass), -(y * b.invMass));
}

/**
 * Bodies that touch or are joined fall asleep together, when all of them have hardly moved for half a second. On a
 * platform that moves they stay awake, however slow it is. Else they would stay behind.
 */
function fallAsleep(movers: readonly Mover[], links: readonly (readonly [number, number])[], pull: number, dt: number): void {
  const parent = movers.map((_, i) => i);
  function find(i: number): number {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  }
  const carried = new Set<Mover>();
  const moves = ({ vx, vy, spin }: Mover) => vx !== 0 || vy !== 0 || spin !== 0;
  for (const [ia, ib] of links) {
    const [a, b] = [movers[ia], movers[ib]];
    if (a.free && b.free) parent[find(ib)] = find(ia);
    else if (a.free && moves(b)) carried.add(a);
    else if (b.free && moves(a)) carried.add(b);
  }
  // With weak gravity a body in the air is slow for a while, and must not stop there
  const scale = clamp(pull / 40, 0.001, 1);
  const islands = new Map<number, { calm: boolean; still: number; members: Mover[] }>();
  movers.forEach((m, i) => {
    if (!m.free) return;
    const root = find(i);
    let island = islands.get(root);
    if (!island) islands.set(root, island = { calm: true, still: Infinity, members: [] });
    island.members.push(m);
    island.calm &&= !carried.has(m) && m.vx * m.vx + m.vy * m.vy < 8 * scale * (8 * scale) && Math.abs(m.spin) < 0.5 * scale;
    island.still = Math.min(island.still, m.still + dt);
  });
  for (const { calm, still, members } of islands.values()) {
    for (const m of members) {
      if (!calm) {
        m.still = 0;
        m.asleep = false;
        continue;
      }
      // Time stands still for a body that sleeps, so that nothing about it changes
      if (!m.asleep) m.still += dt;
      if (still > 0.5) {
        m.asleep = true;
        m.vx = m.vy = m.spin = 0;
      }
    }
  }
}
