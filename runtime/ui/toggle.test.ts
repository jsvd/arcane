import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import {
  createCheckbox,
  updateCheckbox,
  drawCheckbox,
  createRadioGroup,
  updateRadioGroup,
  drawRadioGroup,
} from "./toggle.ts";

describe("createCheckbox", () => {
  it("creates checkbox with correct position and label", () => {
    const cb = createCheckbox(10, 20, "Sound");
    assert.equal(cb.x, 10);
    assert.equal(cb.y, 20);
    assert.equal(cb.label, "Sound");
  });

  it("defaults to unchecked", () => {
    const cb = createCheckbox(0, 0, "Test");
    assert.equal(cb.checked, false);
  });

  it("accepts initial checked state", () => {
    const cb = createCheckbox(0, 0, "Test", true);
    assert.equal(cb.checked, true);
  });

  it("defaults to non-disabled, not toggled, not hovered", () => {
    const cb = createCheckbox(0, 0, "Test");
    assert.equal(cb.disabled, false);
    assert.equal(cb.toggled, false);
    assert.equal(cb.hovered, false);
  });
});

describe("updateCheckbox", () => {
  it("detects hover over checkbox area", () => {
    const cb = createCheckbox(10, 10, "Test");
    // Box is 16px wide + 6px gap + text. Mouse inside the box area.
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.hovered, true);
  });

  it("no hover when mouse is far away", () => {
    const cb = createCheckbox(10, 10, "Test");
    updateCheckbox(cb, 500, 500, false);
    assert.equal(cb.hovered, false);
  });

  it("toggles on click (press then release)", () => {
    const cb = createCheckbox(10, 10, "Test");
    assert.equal(cb.checked, false);
    // Press
    updateCheckbox(cb, 18, 18, true);
    assert.equal(cb.toggled, false);
    // Release
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.checked, true);
    assert.equal(cb.toggled, true);
  });

  it("toggles back on second click", () => {
    const cb = createCheckbox(10, 10, "Test", true);
    // Press and release
    updateCheckbox(cb, 18, 18, true);
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.checked, false);
    assert.equal(cb.toggled, true);
  });

  it("toggled resets to false next frame", () => {
    const cb = createCheckbox(10, 10, "Test");
    updateCheckbox(cb, 18, 18, true);
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.toggled, true);
    // Next frame
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.toggled, false);
  });

  it("no toggle when release happens outside", () => {
    const cb = createCheckbox(10, 10, "Test");
    updateCheckbox(cb, 18, 18, true);
    updateCheckbox(cb, 500, 500, false);
    assert.equal(cb.checked, false);
    assert.equal(cb.toggled, false);
  });

  it("disabled checkbox ignores clicks", () => {
    const cb = createCheckbox(10, 10, "Test");
    cb.disabled = true;
    updateCheckbox(cb, 18, 18, true);
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.checked, false);
    assert.equal(cb.toggled, false);
  });

  it("disabled checkbox shows no hover", () => {
    const cb = createCheckbox(10, 10, "Test");
    cb.disabled = true;
    updateCheckbox(cb, 18, 18, false);
    assert.equal(cb.hovered, false);
  });

  it("focus activation via enter key", () => {
    const cb = createCheckbox(10, 10, "Test");
    cb.focused = true;
    updateCheckbox(cb, 500, 500, false, true);
    assert.equal(cb.checked, true);
    assert.equal(cb.toggled, true);
  });
});

describe("createRadioGroup", () => {
  it("creates radio group with correct options", () => {
    const rg = createRadioGroup(10, 20, ["A", "B", "C"]);
    assert.equal(rg.x, 10);
    assert.equal(rg.y, 20);
    assert.deepEqual(rg.options, ["A", "B", "C"]);
  });

  it("defaults to first option selected", () => {
    const rg = createRadioGroup(0, 0, ["A", "B"]);
    assert.equal(rg.selectedIndex, 0);
  });

  it("accepts initial selected index", () => {
    const rg = createRadioGroup(0, 0, ["A", "B", "C"], 2);
    assert.equal(rg.selectedIndex, 2);
  });

  it("clamps selected index to valid range", () => {
    const rg = createRadioGroup(0, 0, ["A", "B"], 5);
    assert.equal(rg.selectedIndex, 1);
  });

  it("clamps negative index to 0", () => {
    const rg = createRadioGroup(0, 0, ["A", "B"], -1);
    assert.equal(rg.selectedIndex, 0);
  });

  it("defaults to not changed, not disabled", () => {
    const rg = createRadioGroup(0, 0, ["A"]);
    assert.equal(rg.changed, false);
    assert.equal(rg.disabled, false);
    assert.equal(rg.hoveredIndex, -1);
  });
});

describe("updateRadioGroup", () => {
  it("detects hover on first option", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"]);
    updateRadioGroup(rg, 18, 18, false);
    assert.equal(rg.hoveredIndex, 0);
  });

  it("detects hover on second option", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"]);
    // spacing is 24, so second option Y = 10 + 24 = 34
    updateRadioGroup(rg, 18, 40, false);
    assert.equal(rg.hoveredIndex, 1);
  });

  it("no hover when mouse is far away", () => {
    const rg = createRadioGroup(10, 10, ["Alpha"]);
    updateRadioGroup(rg, 500, 500, false);
    assert.equal(rg.hoveredIndex, -1);
  });

  it("selects option on click", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"], 0);
    // Click second option (y = 34)
    updateRadioGroup(rg, 18, 40, true);
    updateRadioGroup(rg, 18, 40, false);
    assert.equal(rg.selectedIndex, 1);
    assert.equal(rg.changed, true);
  });

  it("changed is false when clicking already-selected option", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"], 0);
    // Click first option
    updateRadioGroup(rg, 18, 18, true);
    updateRadioGroup(rg, 18, 18, false);
    assert.equal(rg.selectedIndex, 0);
    assert.equal(rg.changed, false);
  });

  it("changed resets to false next frame", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"], 0);
    updateRadioGroup(rg, 18, 40, true);
    updateRadioGroup(rg, 18, 40, false);
    assert.equal(rg.changed, true);
    updateRadioGroup(rg, 18, 40, false);
    assert.equal(rg.changed, false);
  });

  it("disabled radio group ignores clicks", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"], 0);
    rg.disabled = true;
    updateRadioGroup(rg, 18, 40, true);
    updateRadioGroup(rg, 18, 40, false);
    assert.equal(rg.selectedIndex, 0);
    assert.equal(rg.changed, false);
  });

  it("keyboard arrow down navigates to next option when focused", () => {
    const rg = createRadioGroup(10, 10, ["A", "B", "C"], 0);
    rg.focused = true;
    updateRadioGroup(rg, 500, 500, false, false, true);
    assert.equal(rg.selectedIndex, 1);
    assert.equal(rg.changed, true);
  });

  it("keyboard arrow up navigates to previous option when focused", () => {
    const rg = createRadioGroup(10, 10, ["A", "B", "C"], 2);
    rg.focused = true;
    updateRadioGroup(rg, 500, 500, false, true, false);
    assert.equal(rg.selectedIndex, 1);
    assert.equal(rg.changed, true);
  });

  it("arrow up does not go below index 0", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"], 0);
    rg.focused = true;
    updateRadioGroup(rg, 500, 500, false, true, false);
    assert.equal(rg.selectedIndex, 0);
    assert.equal(rg.changed, false);
  });

  it("arrow down does not exceed last index", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"], 1);
    rg.focused = true;
    updateRadioGroup(rg, 500, 500, false, false, true);
    assert.equal(rg.selectedIndex, 1);
    assert.equal(rg.changed, false);
  });
});

describe("drawCheckbox", () => {
  it("produces border and fill rects", () => {
    const cb = createCheckbox(10, 20, "Test");
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    assert.ok(rects.length >= 2, "expected at least 2 rects (border + fill)");
  });

  it("produces checkmark rect when checked", () => {
    const cb = createCheckbox(10, 20, "Test", true);
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    const checkedCount = rects.length;
    const cb2 = createCheckbox(10, 20, "Test", false);
    const frame2 = recordFrame(() => drawCheckbox(cb2));
    const uncheckedCount = frame2.sprites.filter((s) => s.color).length;
    assert.ok(checkedCount > uncheckedCount, "checked should have more rects than unchecked");
  });

  it("produces label text call", () => {
    const cb = createCheckbox(10, 20, "Sound");
    const frame = recordFrame(() => drawCheckbox(cb));
    const textCalls = frame.texts;
    assert.ok(textCalls.length >= 1, "expected text call for label");
    assert.ok(textCalls[0].content.includes("Sound"));
  });

  it("draws everything in screen space", () => {
    const cb = createCheckbox(10, 20, "Test");
    const frame = recordFrame(() => drawCheckbox(cb));
    for (const call of [...frame.sprites, ...frame.texts]) {
      assert.equal(call.screenSpace, true);
    }
  });

  it("focus indicator at layer 89 when focused", () => {
    const cb = createCheckbox(10, 20, "Test");
    cb.focused = true;
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.ok(layers.includes(89));
  });

  it("no focus indicator when not focused", () => {
    const cb = createCheckbox(10, 20, "Test");
    cb.focused = false;
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.equal(layers.includes(89), false);
  });

  it("no focus indicator when disabled", () => {
    const cb = createCheckbox(10, 20, "Test");
    cb.focused = true;
    cb.disabled = true;
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.equal(layers.includes(89), false);
  });

  it("border at layer 90, fill at layer 91", () => {
    const cb = createCheckbox(10, 20, "Test");
    const frame = recordFrame(() => drawCheckbox(cb));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.ok(layers.includes(90));
    assert.ok(layers.includes(91));
  });
});

describe("drawRadioGroup", () => {
  it("produces rects for each option", () => {
    const rg = createRadioGroup(10, 10, ["A", "B", "C"]);
    const frame = recordFrame(() => drawRadioGroup(rg));
    const rects = frame.sprites.filter((s) => s.color);
    // 3 options: 3 border + 3 fill + 1 dot (selected) = 7 rects
    assert.ok(rects.length >= 7, `expected at least 7 rects, got ${rects.length}`);
  });

  it("produces text call for each option", () => {
    const rg = createRadioGroup(10, 10, ["Alpha", "Beta"]);
    const frame = recordFrame(() => drawRadioGroup(rg));
    const textCalls = frame.texts;
    assert.equal(textCalls.length, 2);
    assert.ok(textCalls[0].content.includes("Alpha"));
    assert.ok(textCalls[1].content.includes("Beta"));
  });

  it("selected dot produces extra rect at layer 92", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"], 0);
    const frame = recordFrame(() => drawRadioGroup(rg));
    const rects = frame.sprites.filter((s) => s.color);
    // 2 border + 2 fill + 1 dot = 5
    assert.equal(rects.length, 5);
    const dotRects = rects.filter((c) => c.layer === 92);
    assert.equal(dotRects.length, 1);
  });

  it("draws everything in screen space", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"]);
    const frame = recordFrame(() => drawRadioGroup(rg));
    for (const call of [...frame.sprites, ...frame.texts]) {
      assert.equal(call.screenSpace, true);
    }
  });

  it("focus indicator on selected option when focused", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"], 0);
    rg.focused = true;
    const frame = recordFrame(() => drawRadioGroup(rg));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.ok(layers.includes(89));
  });

  it("no focus indicator when not focused", () => {
    const rg = createRadioGroup(10, 10, ["A", "B"]);
    rg.focused = false;
    const frame = recordFrame(() => drawRadioGroup(rg));
    const rects = frame.sprites.filter((s) => s.color);
    const layers = rects.map((c) => c.layer);
    assert.equal(layers.includes(89), false);
  });
});
