import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { recordFrame } from "../../runtime/testing/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createRecorder, createWorld, defineGame, encodeRecording, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { compileLevel, findSpacePath, levelProblems, spaceToPixels, tileArea } from "../../runtime/spatial/index.ts";
import type { LevelSource, Space } from "../../runtime/spatial/index.ts";
import { hunt } from "./hunt.ts";
import { drawHunt } from "./ruin-view.ts";
import { ruinLevel, ruinSource, RUIN_VIEW } from "./ruin.ts";

const withFoliage = (density: number) => compileLevel({
  ...ruinSource, decoration: ruinSource.decoration.map((layer) => ({ ...layer, density })),
});
const pieces = ({ decoration }: { decoration: typeof ruinLevel.decoration }) => decoration.map((layer) => layer.pieces.length);

describe("the ruin as data", () => {
  it("compiles to the level that was written by hand before", () => {
    // Copied from ruin.ts as it was. A tile is 64 units.
    const byHand: Space = {
      solids: [
        { id: "ground", area: tileArea(0, 0, 5, 5), bottom: -16, top: 0 },
        { id: "upper", area: tileArea(0, 0, 5, 5), bottom: 176, top: 192, holes: [tileArea(4, 1, 1, 3), tileArea(3, 3)] },
        { id: "stairs.1", area: tileArea(4, 3), bottom: 0, top: 48 },
        { id: "stairs.2", area: tileArea(4, 2), bottom: 0, top: 96 },
        { id: "stairs.3", area: tileArea(4, 1), bottom: 0, top: 144 },
        { id: "east-wall", area: { x0: 320, y0: 0, x1: 336, y1: 320 }, bottom: -16, top: 256 },
        { id: "low-wall", area: { x0: 128, y0: 64, x1: 144, y1: 192 }, bottom: 0, top: 48 },
      ],
      connections: [{
        id: "stairs", kind: "stairs",
        path: [
          { surface: "ground", area: tileArea(4, 4) },
          { surface: "stairs.1", area: tileArea(4, 3) },
          { surface: "stairs.2", area: tileArea(4, 2) },
          { surface: "stairs.3", area: tileArea(4, 1) },
          { surface: "upper", area: tileArea(4, 0) },
        ],
      }],
    };
    assert.deepEqual(ruinLevel.space, byHand);
    assert.deepEqual(ruinLevel.places, {
      hero: { surface: "ground", gx: 0, gy: 4 }, relic: { surface: "upper", gx: 0, gy: 0 },
      ghoul: { surface: "upper", gx: 0, gy: 1 }, raven: { surface: "ground", gx: 1, gy: 4 },
    });
  });

  it("is one object for the rules, the agent and the picture", () => {
    let world = createWorld(hunt, { seed: 1 });
    const agent = registerAgent({
      game: hunt, world: () => world, commit: (result: StepResult<typeof hunt>) => { world = result.world; },
    });
    assert.equal(world.state.space, ruinLevel.space);
    assert.equal(agent.inspect("space"), ruinLevel.space);
    assert.equal(agent.inspect("space.connections.0.id"), "stairs");

    // The top of upper tile (0, 3), as the picture has it: two triangles that begin at its north corner.
    const corner = spaceToPixels(0, 192, 192, RUIN_VIEW);
    const tops = () => recordFrame(() => drawHunt(world.state, [])).shapes
      .filter(({ points: [[x, y], , [, last]] }) => x === corner.x && y === corner.y && last === y + 32);
    assert.equal(tops().length, 1);
    // A rule breaks it. The agent and the picture see the same hole.
    world = { ...world, state: { ...world.state, hero: { surface: "upper", gx: 0, gy: 2 } } };
    assert.equal(agent.executeAction("smash", '{"gx":0,"gy":3}').ok, true);
    assert.deepEqual(agent.inspect("space.solids.1.holes.2"), tileArea(0, 3));
    assert.equal(tops().length, 0);
    assert.equal(ruinLevel.space.solids[1].holes!.length, 2);
  });

  const [stairs] = ruinSource.connections;
  const broken: [string, Partial<LevelSource>, string[]][] = [
    ["stairs without their second step", { blocks: ruinSource.blocks.filter(({ id }) => id !== "stairs.2") },
      ['ground (4, 3) stairs: There is no block "stairs.2" for place 2 of the path']],
    ["stairs in the wrong order",
      { connections: [{ ...stairs, path: [stairs.path[0], "stairs.2", "stairs.1", "stairs.3", stairs.path[4]] }] },
      ["ground (4, 2) stairs: No way from place 0 to place 1: they have no tiles side by side",
        "ground (4, 1) stairs: No way from place 2 to place 3: they have no tiles side by side",
        'upper (0, 0) relic: The walker cannot get there from "hero"']],
    ["a floor over the stairs", { rooms: [ruinSource.rooms[0], { ...ruinSource.rooms[1], map: [".....", ".....", "....o", "...oo", "....."] }] },
      // stairs.3 ends 32 units below the floor, so there is no room for the head either.
      ['ground (4, 1) stairs: No way from place 2 to place 3: "upper" is in the way',
        'upper (4, 0) stairs: No way from place 3 to place 4: "upper" is in the way',
        'upper (0, 0) relic: The walker cannot get there from "hero"']],
    ["a wall that is moved into the stairs", { blocks: ruinSource.blocks.map((block) => block.id === "low-wall" ? { ...block, at: [4, 1] } : block) },
      ['ground (4, 2) low-wall: It shares space with "stairs.2"', 'ground (4, 1) low-wall: It shares space with "stairs.3"']],
  ];
  for (const [name, changes, expected] of broken) {
    it(`reports ${name}`, () => {
      const found = levelProblems({ ...ruinSource, ...changes });
      assert.deepEqual(found.map(({ room, at, object, message }) => `${room} (${at.join(", ")}) ${object}: ${message}`), expected);
    });
  }
});

describe("foliage in the ruin", () => {
  // Hit points and blows come from the world's dice. The level is compiled in the setup, where it could disturb them.
  const fight = defineGame({
    id: "ruin-fight", revision: 1, turnBased: true,
    setup(rng, { density }: { density: number }) {
      const { space, places } = withFoliage(density);
      const { ghoul, raven } = places;
      return { space, enemies: Object.entries({ ghoul, raven }).map(([id, spot]) => ({ id, spot, hp: rng.roll("2d6+3") })), blows: [] as number[] };
    },
    actions: {
      strike: {
        description: "Hit every enemy",
        run(state, _, { rng }) {
          const blow = rng.roll("1d6");
          return { ...state, blows: [...state.blows, blow], enemies: state.enemies.map((enemy) => ({ ...enemy, hp: enemy.hp - blow })) };
        },
      },
    },
  });

  it("changes neither the layout, nor the encounters, nor the dice", () => {
    const play = (density: number) => {
      const recorder = createRecorder(fight, { seed: 7, options: { density } }, { checkpointEvery: 1 });
      for (let i = 0; i < 5; i++) recorder.record(step(fight, recorder.world, [{ type: "strike" }]));
      return recorder.world;
    };
    const bare = play(0);
    assert.equal(new Set(bare.state.blows).size > 1, true);
    assert.deepEqual(bare.state.enemies.map(({ id }) => id), ["ghoul", "raven"]);
    for (const density of [0.1, 0.4, 1, 50]) {
      const level = withFoliage(density);
      assert.notDeepEqual(pieces(level), [0, 0]);
      assert.deepEqual({ ...level, decoration: [] }, { ...withFoliage(0), decoration: [] });
      assert.deepEqual(play(density), bare);
      const { hero, relic } = level.places;
      assert.equal(findSpacePath(level.space, ruinSource.walker, hero, relic).cost, 12); // 4 to the stairs, 4 up, 4 along the edge.
    }
  });

  it("is not part of a recording of the hunt", () => {
    const recorder = createRecorder(hunt, { seed: 1 }, { checkpointEvery: 1 });
    recorder.record(step(hunt, recorder.world, [{ type: "wait" }]));
    assert.equal(/ferns|ivy/.test(encodeRecording(recorder.recording())), false);
  });

  it("stops at the last free tile of each floor", () => {
    // Ground: 25 tiles without 3 steps, 2 at the low wall, 2 starts and the foot of the stairs.
    // Upper floor: 25 tiles without 4 holes, the ghoul, the relic and the top of the stairs.
    const full = withFoliage(1000);
    assert.deepEqual(pieces(full), [17, 18]);
    assert.deepEqual(full.decoration.map(({ wanted }) => wanted), [25_000, 21_000]);
    for (const { pieces } of full.decoration) assert.equal(new Set(pieces.map(({ gx, gy }) => `${gx},${gy}`)).size, pieces.length);
  });

  it("is drawn on the floors that are left", () => {
    const { state } = createWorld(hunt, { seed: 1 });
    const upstairs = { ...state, hero: ruinLevel.places.relic };
    const { decoration } = withFoliage(1000);
    const circles = (drawn: typeof state) => {
      const count = (layers: typeof decoration) => recordFrame(() => drawHunt(drawn, layers)).shapes.length;
      const one = recordFrame(() => drawHunt(drawn, [{ id: "one", wanted: 1, pieces: [decoration[0].pieces[0]] }])).shapes.length - count([]);
      return (count(decoration) - count([])) / one;
    };
    assert.equal(circles(state), 17);
    assert.equal(circles(upstairs), 35);
    const solids = state.space.solids.map((solid) => solid.id === "upper" ? { ...solid, holes: [...solid.holes!, tileArea(2, 2)] } : solid);
    assert.equal(circles({ ...upstairs, space: { ...state.space, solids } }), 34);
  });
});
