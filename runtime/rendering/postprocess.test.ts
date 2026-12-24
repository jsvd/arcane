import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { addPostProcessEffect, setEffectParam, removeEffect, clearEffects } from "./postprocess.ts";

const active = () => [...headless!.effects.values()];

describe("post-processing effects", () => {
  it("stay on until they are removed", () => {
    const [bloom, crt, blur] = (["bloom", "crt", "blur"] as const).map(addPostProcessEffect);
    assert.equal(new Set([bloom, crt, blur]).size, 3);
    recordFrame(() => {});
    assert.deepEqual(active(), ["bloom", "crt", "blur"]);
    removeEffect(crt);
    removeEffect(crt);
    assert.deepEqual(active(), ["bloom", "blur"]);
    addPostProcessEffect("vignette");
    clearEffects();
    assert.deepEqual(active(), []);
  });

  it("get the parameters written in a frame, once", () => {
    const id = addPostProcessEffect("bloom");
    const { effectParams } = recordFrame(() => {
      setEffectParam(id, 0, 0.7, 0.5, 3);
      setEffectParam(id, 1, 0.25);
    });
    assert.deepEqual(effectParams, [
      { id, slot: 0, values: [0.7, 0.5, 3, 0] },
      { id, slot: 1, values: [0.25, 0, 0, 0] },
    ]);
    assert.deepEqual(recordFrame(() => {}).effectParams, []);
    clearEffects();
  });
});
