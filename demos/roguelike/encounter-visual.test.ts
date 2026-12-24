import "./encounter-visual.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import type { Encounter } from "./encounter.ts";

const host = globalThis as unknown as { __arcaneAgent: AgentProtocol<Encounter> };

/** Press one key for one frame and return the text on the screen. */
const press = (key?: string) => playFrame({ keysPressed: key ? [key] : [] }).texts.map(({ content }) => content);
const ask = (method: string, params: object = {}) => JSON.parse(host.__arcaneAgent.request(method, JSON.stringify(params)).slice(3));
const has = (texts: readonly string[], ...lines: string[]) => {
  for (const line of lines) assert.ok(texts.some((text) => text.includes(line)), `${line}\nis not on the screen:\n${texts.join("\n")}`);
};

describe("comparing rules in the encounter viewer", () => {
  it("lets a person compare, take over a branch with the arrow keys and go back", () => {
    press("r");
    press("Space");
    press("Space");
    const before = ask("observe");
    assert.equal(before.tick, 2);

    has(press("c"), "Turn 2, same inputs: unchanged | short-sight", "First difference at turn 3", "entities[0].pos.x: 8 | 9");
    has(press("c"), "unchanged | retreat", "First difference at turn 6", "player.hp: 16 | 20", "entities[0].pos.x: 6 | 7");
    assert.equal(ask("observe").world, before.world);

    // The wounded skeleton has stepped back to 7. It goes on to 8 while the hero follows, and does not hit
    has(press("2"), 'Trying "retreat"', "Turn 6 / Playing", "HP 20/20", "2/10 HP", "retreatBelow 3");
    has(press("ArrowRight"), "Turn 7", "HP 20/20", "Hero moves.", "Skeleton moves.");
    has(press("Tab"), "Turn 7"); // The keys of the runs do nothing here
    has(press("1"), 'Trying "unchanged"', "Turn 6 / Playing", "HP 16/20");
    has(press("ArrowRight"), "Turn 7", "Defeated"); // The next hit kills the usual skeleton
    has(press("ArrowUp"), "Turn 8");

    has(press("x"), "Turn 2 / Playing", "Damage route  /  Step 2 of 6", "Next action: right");
    assert.equal(ask("observe").world, before.world);
    has(press("Space"), "Turn 3 / Playing");
  });

  it("shows a person what an agent compared, so that they can take over", () => {
    press("r");
    const blind = { rules: "short-sight", options: { alertRadius: 0 }, name: "blind" };
    // The first step brings the hero within six tiles, and only the usual skeleton follows
    assert.equal(ask("compare_branches", { branches: ["unchanged", blind], policy: "fighter" }).first.tick, 1);
    has(press(), "Turn 0, fighter v1: unchanged | blind", "First difference at turn 1", "entities[0].pos.x: 8 | 9");
    has(press("2"), 'Trying "blind"', "Turn 1 / Playing");
    assert.equal(ask("execute_action", { name: "move", args: { direction: "right" } }).status, "committed");
    has(press(), "Turn 2 / Playing", "Hero moves.");
    has(press("ArrowUp"), "Turn 3");
    has(press("ArrowUp"), "Turn 4");
    has(press("ArrowUp"), "Turn 4", "A wall is in the way");
    assert.equal(ask("discard_branches").tick, 0);
    has(press(), "Turn 0 / Playing", "Next action: equip");
  });
});
