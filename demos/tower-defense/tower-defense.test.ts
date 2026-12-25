import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import {
  createTDGame, placeTower, routeOf, sellTower, startWave, stepWave, towerDefense,
  TOWER_COSTS, TOWER_STATS, ENEMY_STATS,
} from "./tower-defense.ts";
import type { TDState } from "./tower-defense.ts";

describe("tower-defense", () => {
  describe("createTDGame", () => {
    it("creates valid initial state", () => {
      const s = createTDGame();
      assert.equal(s.mapWidth, 15);
      assert.equal(s.mapHeight, 10);
      assert.equal(s.gold, 200);
      assert.equal(s.lives, 10);
      assert.equal(s.score, 0);
      assert.equal(s.phase, "build");
      assert.equal(s.currentWave, 0);
      assert.equal(s.towers.length, 0);
      assert.equal(s.enemies.length, 0);
      assert.equal(s.waves.length, 5);
    });

    it("leads along every bend of the road from start to end", () => {
      const s = createTDGame();
      const route = routeOf(s);
      assert.deepEqual(route[0], s.startPos);
      assert.deepEqual(route.at(-1), s.endPos);
      assert.equal(route.length, 42);
      assert.ok(route.every(({ x, y }) => s.cells[y][x] === 0));
    });

    it("has correct cell types", () => {
      const s = createTDGame();
      // Start and end are path cells
      assert.equal(s.cells[s.startPos.y][s.startPos.x], 0);
      assert.equal(s.cells[s.endPos.y][s.endPos.x], 0);
      // Path cells exist
      let pathCells = 0;
      let buildableCells = 0;
      for (let y = 0; y < s.mapHeight; y++) {
        for (let x = 0; x < s.mapWidth; x++) {
          if (s.cells[y][x] === 0) pathCells++;
          if (s.cells[y][x] === 1) buildableCells++;
        }
      }
      assert.ok(pathCells > 0, "should have path cells");
      assert.ok(buildableCells > 0, "should have buildable cells");
    });
  });

  describe("placeTower", () => {
    it("succeeds on buildable cell", () => {
      const s = createTDGame();
      // Find a buildable cell
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      assert.ok(bx >= 0, "should find a buildable cell");
      const s2 = placeTower(s, bx, by, "arrow");
      assert.equal(s2.towers.length, 1);
      assert.equal(s2.towers[0].type, "arrow");
      assert.equal(s2.towers[0].pos.x, bx);
      assert.equal(s2.towers[0].pos.y, by);
    });

    it("fails at the entrance and at the exit", () => {
      const s = createTDGame();
      for (const { x, y } of [s.startPos, s.endPos]) assert.equal(placeTower(s, x, y, "arrow"), s);
    });

    it("fails on blocked cell (already has tower)", () => {
      const s = createTDGame();
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      const s2 = placeTower(s, bx, by, "arrow");
      // Cell is now 2 (blocked), placing again should fail
      const s3 = placeTower(s2, bx, by, "arrow");
      assert.equal(s3.towers.length, 1);
    });

    it("fails with insufficient gold", () => {
      const s = { ...createTDGame(), gold: 10 };
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      const s2 = placeTower(s, bx, by, "arrow");
      assert.equal(s2.towers.length, 0);
      assert.equal(s2.gold, 10);
    });

    it("deducts correct gold amount", () => {
      const s = createTDGame();
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      const s2 = placeTower(s, bx, by, "splash");
      assert.equal(s2.gold, s.gold - TOWER_COSTS.splash);
    });
  });

  describe("sellTower", () => {
    it("refunds half cost", () => {
      const s = createTDGame();
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      const s2 = placeTower(s, bx, by, "arrow");
      const goldAfterPlace = s2.gold;
      const s3 = sellTower(s2, s2.towers[0].id);
      assert.equal(s3.towers.length, 0);
      assert.equal(s3.gold, goldAfterPlace + Math.floor(TOWER_COSTS.arrow / 2));
    });

    it("makes cell buildable again", () => {
      const s = createTDGame();
      let bx = -1, by = -1;
      for (let y = 0; y < s.mapHeight && bx < 0; y++) {
        for (let x = 0; x < s.mapWidth && bx < 0; x++) {
          if (s.cells[y][x] === 1) { bx = x; by = y; }
        }
      }
      const s2 = placeTower(s, bx, by, "arrow");
      assert.equal(s2.cells[by][bx], 2);
      const s3 = sellTower(s2, s2.towers[0].id);
      assert.equal(s3.cells[by][bx], 1);
    });
  });

  describe("startWave", () => {
    it("transitions to wave phase", () => {
      const s = createTDGame();
      const s2 = startWave(s);
      assert.equal(s2.phase, "wave");
      assert.equal(s2.spawnedThisWave, 0);
      assert.ok(s2.totalToSpawnThisWave > 0);
    });

    it("is no-op in wrong phase", () => {
      const s = { ...createTDGame(), phase: "wave" as const };
      const s2 = startWave(s);
      assert.equal(s2, s);
    });

    it("works from between-waves phase", () => {
      const s = { ...createTDGame(), phase: "between-waves" as const, currentWave: 1 };
      const s2 = startWave(s);
      assert.equal(s2.phase, "wave");
    });
  });

  describe("stepWave", () => {
    function gameInWave(): TDState {
      return startWave(createTDGame());
    }

    it("spawns enemies", () => {
      const s = gameInWave();
      const s2 = stepWave(s, 0.5);
      assert.ok(s2.enemies.length > 0);
      assert.ok(s2.spawnedThisWave > 0);
    });

    it("moves enemies along path", () => {
      let s = gameInWave();
      // Spawn an enemy
      s = stepWave(s, 0.5);
      const enemyBefore = s.enemies[0];
      assert.ok(enemyBefore.alive);
      // Step again — enemy should move
      s = stepWave(s, 0.5);
      const enemyAfter = s.enemies[0];
      assert.ok(
        enemyAfter.pos.x !== enemyBefore.pos.x ||
        enemyAfter.pos.y !== enemyBefore.pos.y ||
        enemyAfter.to !== enemyBefore.to,
        "enemy should have moved"
      );
    });

    it("tower damages enemy in range", () => {
      let s = createTDGame();
      // Place an arrow tower adjacent to path cell
      const pathCell = routeOf(s)[3];
      // Find a buildable cell near this path cell
      let tx = -1, ty = -1;
      for (let dy = -1; dy <= 1 && tx < 0; dy++) {
        for (let dx = -1; dx <= 1 && tx < 0; dx++) {
          const nx = pathCell.x + dx;
          const ny = pathCell.y + dy;
          if (nx >= 0 && nx < s.mapWidth && ny >= 0 && ny < s.mapHeight) {
            if (s.cells[ny][nx] === 1) { tx = nx; ty = ny; }
          }
        }
      }
      assert.ok(tx >= 0, "should find a buildable cell near path");
      s = placeTower(s, tx, ty, "arrow");
      s = startWave(s);
      // Step many times to let enemy reach tower range and get hit
      for (let i = 0; i < 40; i++) {
        s = stepWave(s, 0.1);
      }
      // At least one enemy should have taken damage
      const damaged = s.enemies.some((e) => e.hp < e.maxHp || !e.alive);
      assert.ok(damaged, "tower should have damaged at least one enemy");
    });

    it("tower ignores out-of-range enemy", () => {
      let s = createTDGame();
      // Place tower far from path start
      const farX = s.mapWidth - 2;
      const farY = 0;
      if (s.cells[farY][farX] === 1) {
        s = placeTower(s, farX, farY, "arrow");
      }
      s = startWave(s);
      // One step — enemy spawns near start, tower is far
      s = stepWave(s, 0.5);
      // Enemies should be at full hp since tower is far away
      const allFull = s.enemies.every((e) => e.hp === e.maxHp);
      assert.ok(allFull, "out-of-range tower should not damage enemies");
    });

    it("enemy reaching end loses a life", () => {
      let s = gameInWave();
      // Simulate many steps to push enemy to end
      for (let i = 0; i < 500; i++) {
        s = stepWave(s, 0.1);
      }
      assert.ok(s.lives < 10, "should have lost at least one life");
    });

    it("enemy death grants gold reward", () => {
      let s = createTDGame();
      // Place lots of towers near path
      const pathCell = routeOf(s)[3];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = pathCell.x + dx;
          const ny = pathCell.y + dy;
          if (nx >= 0 && nx < s.mapWidth && ny >= 0 && ny < s.mapHeight) {
            if (s.cells[ny][nx] === 1 && s.gold >= TOWER_COSTS.arrow) {
              s = placeTower(s, nx, ny, "arrow");
            }
          }
        }
      }
      const goldAfterTowers = s.gold;
      s = startWave(s);
      // Step many times
      for (let i = 0; i < 100; i++) {
        s = stepWave(s, 0.1);
      }
      const deadEnemies = s.enemies.filter((e) => !e.alive && e.hp <= 0);
      if (deadEnemies.length > 0) {
        assert.ok(s.gold > goldAfterTowers, "gold should increase from kills");
      }
    });

    it("slow tower applies slow effect", () => {
      let s = createTDGame();
      const pathCell = routeOf(s)[3];
      let tx = -1, ty = -1;
      for (let dy = -1; dy <= 1 && tx < 0; dy++) {
        for (let dx = -1; dx <= 1 && tx < 0; dx++) {
          const nx = pathCell.x + dx;
          const ny = pathCell.y + dy;
          if (nx >= 0 && nx < s.mapWidth && ny >= 0 && ny < s.mapHeight) {
            if (s.cells[ny][nx] === 1) { tx = nx; ty = ny; }
          }
        }
      }
      assert.ok(tx >= 0, "should find buildable cell near path");
      s = placeTower(s, tx, ty, "slow");
      s = startWave(s);
      for (let i = 0; i < 40; i++) {
        s = stepWave(s, 0.1);
      }
      const slowed = s.enemies.some((e) => e.slowed > 0);
      assert.ok(slowed, "slow tower should apply slow effect");
    });

    it("wave completion transitions to between-waves", () => {
      let s = createTDGame();
      // Place lots of towers to kill everything quickly
      for (let y = 0; y < s.mapHeight; y++) {
        for (let x = 0; x < s.mapWidth; x++) {
          if (s.cells[y][x] === 1 && s.gold >= TOWER_COSTS.arrow) {
            s = placeTower(s, x, y, "arrow");
          }
        }
      }
      s = startWave(s);
      // Sim long enough for wave to finish
      for (let i = 0; i < 300; i++) {
        s = stepWave(s, 0.1);
        if (s.phase !== "wave") break;
      }
      assert.equal(s.phase, "between-waves");
      assert.equal(s.currentWave, 1);
    });

    it("last wave completion results in won", () => {
      let s = createTDGame();
      // Fill map with towers
      for (let y = 0; y < s.mapHeight; y++) {
        for (let x = 0; x < s.mapWidth; x++) {
          if (s.cells[y][x] === 1 && s.gold >= TOWER_COSTS.arrow) {
            s = placeTower(s, x, y, "arrow");
          }
        }
      }
      // Play through all 5 waves
      for (let w = 0; w < 5; w++) {
        s = startWave(s);
        for (let i = 0; i < 500; i++) {
          s = stepWave(s, 0.1);
          if (s.phase !== "wave") break;
        }
        if (s.phase === "won" || s.phase === "lost") break;
      }
      // Should have won — we have massive firepower
      assert.equal(s.phase, "won");
    });

    it("lives reaching 0 results in lost", () => {
      let s = { ...createTDGame(), lives: 1 };
      s = startWave(s);
      // No towers — enemies will reach end
      for (let i = 0; i < 500; i++) {
        s = stepWave(s, 0.1);
        if (s.phase === "lost") break;
      }
      assert.equal(s.phase, "lost");
      assert.equal(s.lives, 0);
    });
  });

  describe("full game", () => {
    it("complete wave 1", () => {
      let s = createTDGame();
      // Place a couple towers
      let placed = 0;
      for (let y = 0; y < s.mapHeight && placed < 3; y++) {
        for (let x = 0; x < s.mapWidth && placed < 3; x++) {
          if (s.cells[y][x] === 1 && s.gold >= TOWER_COSTS.arrow) {
            // Only place near path
            let nearPath = false;
            for (const p of routeOf(s)) {
              const dx = p.x - x;
              const dy = p.y - y;
              if (Math.sqrt(dx * dx + dy * dy) <= 3) { nearPath = true; break; }
            }
            if (nearPath) {
              s = placeTower(s, x, y, "arrow");
              placed++;
            }
          }
        }
      }
      s = startWave(s);
      assert.equal(s.phase, "wave");
      // Simulate wave 1
      for (let i = 0; i < 500; i++) {
        s = stepWave(s, 0.1);
        if (s.phase !== "wave") break;
      }
      // Wave should be done (either between-waves or lost)
      assert.notEqual(s.phase, "wave");
      assert.ok(s.score >= 0, "score should be non-negative");
    });
  });
});

describe("tower defense on fixed ticks", () => {
  type Action = ActionOf<typeof towerDefense>;
  const build = (x: number, y: number): Action => ({ type: "placeTower", x, y, tower: "arrow" });

  it("plays all five waves as it did in the frame callback", () => {
    let world = step(towerDefense, createWorld(towerDefense, { seed: 1 }), [build(3, 3), build(10, 5), build(6, 5), build(8, 6)]).world;
    const waves = [];
    for (let wave = 0; wave < 5; wave++) {
      const start = world.tick;
      world = step(towerDefense, world, [{ type: "startWave" }]).world;
      while (world.state.phase === "wave") world = step(towerDefense, world, []).world;
      const { phase, gold, score, lives } = world.state;
      waves.push([world.tick - start, phase, gold, score, lives]);
    }
    // Recorded at 60 frames per second before the rules moved to step()
    assert.deepEqual(waves, [
      [623, "between-waves", 50, 50, 10], [718, "between-waves", 160, 160, 10], [625, "between-waves", 310, 310, 10],
      [1136, "between-waves", 505, 505, 10], [1585, "won", 755, 755, 10],
    ]);
  });

  it("says why it refuses", () => {
    const start = createWorld(towerDefense, { seed: 1 });
    const reasons = (world: typeof start, actions: Action[]) => step(towerDefense, world, actions).rejected.map(({ reason }) => reason);
    assert.deepEqual(reasons(start, [build(0, 1), build(15, 0), { type: "sellTower", x: 1, y: 1 }, { type: "restart" }]),
      ["Nothing can be built at 0, 1", "Nothing can be built at 15, 0", "There is no tower at 1, 1", "The game is not over"]);
    assert.deepEqual(reasons({ ...start, state: { ...start.state, gold: 49 } }, [build(3, 3)]), ["This costs 50 gold, and there is 49"]);
    assert.deepEqual(reasons(start, [build(3, 3), { type: "startWave" }, { type: "startWave" }, { type: "sellTower", x: 3, y: 3 }]),
      ["Only between the waves", "Only between the waves"]);
  });
});

describe("towers in the way", () => {
  type Action = ActionOf<typeof towerDefense>;
  type World = ReturnType<typeof rich>;
  const build = (x: number, y: number): Action => ({ type: "placeTower", x, y, tower: "slow" });
  const at = (x: number, y: number) => ({ x, y });

  /** A game with money for many towers. */
  function rich() {
    const world = createWorld(towerDefense, { seed: 1 });
    return { ...world, state: { ...world.state, gold: 10_000 } };
  }
  /** Road is a dot, grass a comma and a tower T. A digit is a step of the route, counted from 0 to 9 again and again. */
  function picture(state: TDState): string[] {
    const route = routeOf(state);
    return state.cells.map((row, y) => row.map((cell, x) => {
      const step = route.findIndex((tile) => tile.x === x && tile.y === y);
      return step >= 0 ? step % 10 : ".,T"[cell];
    }).join(""));
  }

  it("sends everybody around a tower on the road, the cheapest way", () => {
    // Without the tower the road costs 23 from its first bend to the second row, and the grass 25
    assert.deepEqual(picture(rich().state), [
      ",,,,,,,,,,,,,,,",
      "0123456789012,,",
      ",,,,,,,,,,,,3,,",
      ",,,,,,,,,,,,4,,",
      ",,54321098765,,",
      ",,6,,,,,,,,,,,,",
      ",,7,,,,,,,,,,,,",
      ",,89012345678,,",
      ",,,,,,,,,,,,901",
      ",,,,,,,,,,,,,,,",
    ]);
    assert.deepEqual(picture(step(towerDefense, rich(), [build(6, 1)]).world.state), [
      ",,,,,,,,,,,,,,,",
      "012...T......,,",
      ",,3,,,,,,,,,.,,",
      ",,4,,,,,,,,,.,,",
      ",,5..........,,",
      ",,6,,,,,,,,,,,,",
      ",,7,,,,,,,,,,,,",
      ",,89012345678,,",
      ",,,,,,,,,,,,901",
      ",,,,,,,,,,,,,,,",
    ]);
  });

  it("leaves the ground as it was when a tower is sold", () => {
    const start = rich();
    const { world, rejected } = step(towerDefense, start, [build(6, 1), build(3, 3), { type: "sellTower", x: 6, y: 1 }, { type: "sellTower", x: 3, y: 3 }]);
    assert.equal(rejected.length, 0);
    assert.deepEqual(world.state.cells, start.state.cells);
  });

  it("refuses the tower that closes the last way, and says why", () => {
    const closed = (x: number, y: number) => [[build(x, y), `A tower at ${x}, ${y} would close the last way to the exit`]];
    const refused = (world: World, x: number, y: number) =>
      step(towerDefense, world, [build(x, y)]).rejected.map(({ action, reason }) => [action, reason]);

    // A wall from top to bottom, but for the last tile
    const { world, rejected } = step(towerDefense, rich(), Array.from({ length: 9 }, (_, y) => build(7, y)));
    assert.equal(rejected.length, 0);
    assert.deepEqual(routeOf(world.state).filter(({ x }) => x === 7), [at(7, 9)]);
    assert.deepEqual(refused(world, 7, 9), closed(7, 9));
    assert.deepEqual(refused(world, 6, 9), closed(6, 9)); // the only tile that leads to the gap
    assert.deepEqual(refused(world, 5, 9), []);
  });

  it("turns those who already walk when towers are built before them", () => {
    let world = step(towerDefense, rich(), [{ type: "startWave" }]).world;
    while (world.state.enemies.length < 5) world = step(towerDefense, world, []).world;
    const walls = [build(8, 1), ...[2, 3, 4, 5, 6, 7].map((y) => build(8, y))];
    world = step(towerDefense, world, walls).world;
    assert.equal(world.state.towers.length, 7);

    const seen = new Set<string>();
    while (world.state.phase === "wave") {
      world = step(towerDefense, world, []).world;
      for (const { alive, pos } of world.state.enemies) if (alive) seen.add(`${Math.round(pos.x)},${Math.round(pos.y)}`);
    }
    assert.ok(seen.has("7,1") || seen.has("7,0"), "they were already before the wall");
    assert.ok(seen.has("14,8"), "somebody got to the exit");
    for (const { pos: { x, y } } of world.state.towers) assert.ok(!seen.has(`${x},${y}`), `somebody walked through the tower at ${x}, ${y}`);
  });

  it("does not build on somebody, nor wall anybody in", () => {
    const started = step(towerDefense, rich(), [{ type: "startWave" }]).world;
    // Somebody has strayed to the lower edge, far from the route of the others
    const [enemy] = started.state.enemies;
    const world = { ...started, state: { ...started.state, enemies: [{ ...enemy, pos: at(9.4, 9), to: at(10, 9) }] } };
    const { rejected } = step(towerDefense, world, [build(9, 9), build(10, 9), build(8, 9), build(9, 8), build(10, 8), build(11, 9)]);
    assert.deepEqual(rejected.map(({ reason }) => reason), [
      "Somebody is at 9, 9", "Somebody is at 10, 9", "A tower at 11, 9 would close the last way to the exit",
    ]);
  });
});
