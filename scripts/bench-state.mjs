// Node 24. Compare the store with plain state on one update and query workload.
// node scripts/bench-state.mjs
import assert from "node:assert/strict";
import { loadavg } from "node:os";
import { performance } from "node:perf_hooks";
import { createStore, set, update } from "../runtime/state/index.ts";

const ROUNDS = 7, WARMUPS = 2;
const HIT = 7;
const wounded = (entity) => entity.hp < 100;
const makeEntities = (count) => Array.from({ length: count }, (_, id) => ({ id, hp: 100, x: id % 64, y: id >> 6 }));

/** Each candidate returns { tick, entities }. A tick updates, then finds the wounded. */
const hitOne = {
  "Plain, in place": (count) => {
    const state = { entities: makeEntities(count) };
    return { entities: () => state.entities, tick: () => {
      state.entities[HIT].hp--;
      return state.entities.filter(wounded);
    } };
  },
  "Plain, copy on write": (count) => {
    let state = { entities: makeEntities(count) };
    return { entities: () => state.entities, tick: () => {
      const entities = [...state.entities];
      entities[HIT] = { ...entities[HIT], hp: entities[HIT].hp - 1 };
      state = { ...state, entities };
      return state.entities.filter(wounded);
    } };
  },
  "Store, path mutation": (count) => {
    const store = createStore({ entities: makeEntities(count) });
    return { entities: () => store.getState().entities, tick: () => {
      store.dispatch([update(`entities.${HIT}.hp`, (hp) => hp - 1)]);
      return store.query("entities", wounded);
    } };
  },
  "Store, custom mutation": (count) => {
    const store = createStore({ entities: makeEntities(count) });
    return { entities: () => store.getState().entities, tick: () => {
      store.dispatch([{ type: "hit", path: "root", description: "Hit", apply: (state) => {
        state.entities[HIT].hp--;
        return state;
      } }]);
      return store.query("entities", wounded);
    } };
  },
};

const move = (entity) => ({ ...entity, x: entity.x + 1 });
const moveAll = {
  "Plain, in place": (count) => {
    const state = { entities: makeEntities(count) };
    return { entities: () => state.entities, tick: () => {
      for (const entity of state.entities) entity.x++;
      return state.entities.filter(wounded);
    } };
  },
  "Plain, copy on write": (count) => {
    let state = { entities: makeEntities(count) };
    return { entities: () => state.entities, tick: () => {
      state = { ...state, entities: state.entities.map(move) };
      return state.entities.filter(wounded);
    } };
  },
  "Store, one set": (count) => {
    const store = createStore({ entities: makeEntities(count) });
    return { entities: () => store.getState().entities, tick: () => {
      store.dispatch([set("entities", store.getState().entities.map(move))]);
      return store.query("entities", wounded);
    } };
  },
  "Store, mutation per entity": (count) => {
    const store = createStore({ entities: makeEntities(count) });
    return { entities: () => store.getState().entities, tick: () => {
      store.dispatch(store.getState().entities.map((entity, i) => set(`entities.${i}.x`, entity.x + 1)));
      return store.query("entities", wounded);
    } };
  },
};

const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];
const format = (us) => us >= 1000 ? `${(us / 1000).toFixed(1)} ms` : `${us.toFixed(us < 10 ? 2 : 0)} µs`;

/** Run for about 40 ms per sample, and compare every candidate's result with the first. */
function compare(title, candidates, counts, check) {
  console.log(`\n${title}`);
  console.log(`| Implementation | ${counts.join(" | ")} |\n| --- | ${counts.map(() => "---:").join(" | ")} |`);
  const cells = Object.fromEntries(Object.keys(candidates).map((name) => [name, []]));
  for (const count of counts) {
    const samples = Object.fromEntries(Object.keys(candidates).map((name) => [name, []]));
    for (let round = 0; round < WARMUPS + ROUNDS; round++) {
      const order = Object.entries(candidates);
      for (const [name, make] of round % 2 ? order.reverse() : order) {
        const candidate = make(count);
        check(candidate);
        let ticks = 0;
        const start = performance.now();
        do { candidate.tick(); ticks++; } while (performance.now() - start < 40);
        const elapsed = performance.now() - start;
        if (round >= WARMUPS) samples[name].push(elapsed * 1000 / ticks);
      }
    }
    for (const name of Object.keys(candidates)) cells[name].push(format(median(samples[name])));
  }
  for (const [name, row] of Object.entries(cells)) console.log(`| ${name} | ${row.join(" | ")} |`);
}

console.log(`Node ${process.version}, load average ${loadavg()[0].toFixed(1)}, median of ${ROUNDS} samples per tick`);
compare("One hit, then query the wounded, by entity count", hitOne, [100, 1_000, 10_000], ({ tick, entities }) => {
  assert.deepEqual(tick().map(({ id, hp }) => [id, hp]), [[HIT, 99]]);
  assert.equal(entities().filter((entity) => entity.hp === 100).length, entities().length - 1);
});
compare("Every entity moves, then the same query", moveAll, [100, 1_000, 10_000], ({ tick, entities }) => {
  assert.equal(tick().length, 0);
  assert.ok(entities().every(({ id, x }) => x === id % 64 + 1));
});

// The store already ships an index. Find how many queries per hit repay its upkeep.
console.log("\nComponent index: entities keyed by ID, one in ten burning");
console.log("| Entities | Hit, no index | Hit, indexed | Scan | Index lookup | Queries per hit to break even |\n| ---: | ---: | ---: | ---: | ---: | ---: |");
for (const count of [100, 1_000, 10_000]) {
  const entities = Object.fromEntries(makeEntities(count).map((entity) =>
    [`e${entity.id}`, entity.id % 10 ? entity : { ...entity, burning: 3 }]));
  const time = (run) => median(Array.from({ length: WARMUPS + ROUNDS }, () => {
    let runs = 0;
    const start = performance.now();
    do { run(); runs++; } while (performance.now() - start < 40);
    return (performance.now() - start) * 1000 / runs;
  }).slice(WARMUPS));
  const plain = createStore({ entities }), indexed = createStore({ entities });
  indexed.enableComponentIndex("entities");
  const hit = update("entities.e7.hp", (hp) => hp - 1);
  const scan = () => Object.values(plain.getState().entities).filter((entity) => "burning" in entity);
  const lookup = () => Array.from(indexed.getEntitiesWithComponent("burning"), (id) => indexed.getState().entities[id]);
  assert.deepEqual(lookup(), scan());
  const [bare, upkeep, scanned, found] = [() => plain.dispatch([hit]), () => indexed.dispatch([hit]), scan, lookup].map(time);
  const breakEven = found < scanned ? Math.ceil((upkeep - bare) / (scanned - found)) : "never";
  console.log(`| ${count} | ${format(bare)} | ${format(upkeep)} | ${format(scanned)} | ${format(found)} | ${breakEven} |`);
}
