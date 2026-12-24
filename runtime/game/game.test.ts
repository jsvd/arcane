import { describe, it, assert } from "../testing/harness.ts";
import { createGame } from "./game.ts";

describe("createGame", () => {
  it("should return game object with an onFrame method", () => {
    const game = createGame();
    assert.equal(typeof game.onFrame, "function");
  });

  it("should accept config options", () => {
    const game = createGame({
      autoClear: false,
      zoom: 2,
      background: { r: 30, g: 30, b: 50 },
    });
    assert.equal(typeof game.onFrame, "function");
  });

  it("should install frame callback via onFrame", () => {
    const game = createGame({ autoClear: false });
    let called = false;
    game.onFrame(() => { called = true; });
    // The callback is stored on globalThis.__frameCallback; invoke it to test
    const cb = (globalThis as any).__frameCallback;
    assert.equal(typeof cb, "function");
    cb();
    assert.ok(called, "frame callback should have been invoked");
  });

  it("should pass GameContext with dt, viewport, elapsed, frame to callback", () => {
    const game = createGame({ autoClear: false });
    let receivedCtx: any = null;
    game.onFrame((ctx) => { receivedCtx = ctx; });

    // Invoke the stored frame callback
    const cb = (globalThis as any).__frameCallback;
    cb();

    assert.ok(receivedCtx !== null, "ctx should be passed");
    assert.equal(typeof receivedCtx.dt, "number");
    assert.equal(typeof receivedCtx.viewport.width, "number");
    assert.equal(typeof receivedCtx.viewport.height, "number");
    assert.equal(typeof receivedCtx.elapsed, "number");
    assert.equal(typeof receivedCtx.frame, "number");
    assert.ok(receivedCtx.frame >= 1, "frame counter should start at 1");
  });

  it("should provide vpW and vpH shorthand fields on GameContext", () => {
    const game = createGame({ autoClear: false });
    let receivedCtx: any = null;
    game.onFrame((ctx) => { receivedCtx = ctx; });

    const cb = (globalThis as any).__frameCallback;
    cb();

    assert.ok(receivedCtx !== null, "ctx should be passed");
    assert.equal(typeof receivedCtx.vpW, "number", "vpW should be a number");
    assert.equal(typeof receivedCtx.vpH, "number", "vpH should be a number");
    assert.equal(receivedCtx.vpW, receivedCtx.viewport.width, "vpW should equal viewport.width");
    assert.equal(receivedCtx.vpH, receivedCtx.viewport.height, "vpH should equal viewport.height");
  });

  it("should increment frame counter on successive calls", () => {
    const game = createGame({ autoClear: false });
    const frames: number[] = [];
    game.onFrame((ctx) => { frames.push(ctx.frame); });

    const cb = (globalThis as any).__frameCallback;
    cb();
    cb();
    cb();

    assert.equal(frames.length, 3);
    assert.equal(frames[0], 1);
    assert.equal(frames[1], 2);
    assert.equal(frames[2], 3);
  });

  it("should default to sensible values when no config provided", () => {
    const game = createGame();
    // Just verify it creates without error and has expected shape
    assert.ok(game, "game object should be truthy");
    assert.equal(typeof game.onFrame, "function");
  });

  it("should support autoSubsystems: true (default) without error", () => {
    const game = createGame({ autoClear: false });
    let called = false;
    game.onFrame(() => { called = true; });
    const cb = (globalThis as any).__frameCallback;
    cb();
    assert.ok(called, "frame callback should have been invoked with autoSubsystems");
  });

  it("should support autoSubsystems: false without error", () => {
    const game = createGame({ autoClear: false, autoSubsystems: false });
    let called = false;
    game.onFrame(() => { called = true; });
    const cb = (globalThis as any).__frameCallback;
    cb();
    assert.ok(called, "frame callback should have been invoked without autoSubsystems");
  });

  it("should default autoSubsystems to true", () => {
    // Verify that createGame with no config still runs subsystem updates
    // (they are no-ops in headless, so we just verify it doesn't crash)
    const game = createGame({ autoClear: false });
    let frameCount = 0;
    game.onFrame(() => { frameCount++; });
    const cb = (globalThis as any).__frameCallback;
    cb();
    cb();
    assert.equal(frameCount, 2, "frame callback should run normally with default autoSubsystems");
  });
});
