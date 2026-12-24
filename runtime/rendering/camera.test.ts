import { assert, describe, it } from "../testing/harness.ts";
import {
  setCamera,
  getCamera,
  followTarget,
  setCameraBounds,
  getCameraBounds,
  setCameraDeadzone,
  getCameraDeadzone,
  followTargetSmooth,
  followTargetWithShake,
  trackTarget,
  stopTracking,
  isTracking,
  updateCameraTracking,
} from "./camera.ts";
import { screenToWorld } from "./input.ts";
import { drawSprite } from "./sprites.ts";
import { hud } from "../game/hud.ts";
import { recordFrame } from "../testing/frames.ts";

describe("camera", () => {
  describe("setCamera / getCamera", () => {
    it("starts with the world origin at the top left", () => {
      assert.deepEqual(getCamera(), { x: 0, y: 0, zoom: 1 });
    });

    it("returns what was set, in whole units unless rounding is off", () => {
      setCamera(100.4, -200.6, 2.3);
      assert.deepEqual(getCamera(), { x: 100, y: -201, zoom: 2.3 });
      setCamera(100.4, -200.6, 2.3, { disableRounding: true });
      assert.deepEqual(getCamera(), { x: 100.4, y: -200.6, zoom: 2.3 });
    });

    it("moves what screenToWorld returns", () => {
      setCamera(100, 50, 2);
      assert.deepEqual(screenToWorld(400, 300), { x: 300, y: 200 });
      setCamera(0, 0);
    });
  });

  // The examples in templates/default/docs/coordinates.md. scripts/check-camera-window.mjs looks at real pixels.
  describe("where a world point lands on screen", () => {
    /** Draw a sprite at a world point, and say where it lands in a view of 800 by 600 at zoom 1. */
    function onScreen(x: number, y: number): { x: number; y: number } {
      const { camera, sprites } = recordFrame(() => drawSprite({ textureId: 1, x, y, w: 32, h: 32 }));
      assert.equal(camera.zoom, 1);
      return { x: sprites[0].x - camera.x, y: sprites[0].y - camera.y };
    }

    it("with a zero camera, the origin is the top-left corner and not the center", () => {
      setCamera(0, 0);
      assert.deepEqual(onScreen(0, 0), { x: 0, y: 0 });
      assert.deepEqual(screenToWorld(0, 0), { x: 0, y: 0 });
      assert.deepEqual(screenToWorld(400, 300), { x: 400, y: 300 });
    });

    it("scrolling moves the world the other way", () => {
      setCamera(200, 100);
      assert.deepEqual(onScreen(200, 100), { x: 0, y: 0 });
      assert.deepEqual(onScreen(210, 120), { x: 10, y: 20 });
      setCamera(0, 0);
    });

    it("a followed target is in the center", () => {
      followTarget(1000, 700);
      assert.deepEqual(getCamera(), { x: 600, y: 400, zoom: 1 });
      assert.deepEqual(onScreen(1000, 700), { x: 400, y: 300 });
      setCamera(0, 0);
    });

    it("a HUD stays where it is", () => {
      const places = [[0, 0], [200, 100]].map(([x, y]) => {
        setCamera(x, y);
        const [{ content: _, ...place }] = recordFrame(() => hud.text("HP 10", 10, 10)).texts;
        return place;
      });
      assert.deepEqual(places[1], places[0]);
      assert.deepEqual([places[0].x, places[0].y, places[0].screenSpace], [10, 10, true]);
      setCamera(0, 0);
    });
  });

  describe("followTarget", () => {
    // The headless view is 800 by 600
    it("puts the target in the middle of the view", () => {
      followTarget(1000, 2000, 2);
      assert.deepEqual(getCamera(), { x: 800, y: 1850, zoom: 2 });
      setCamera(0, 0);
    });
  });

  describe("setCameraBounds / getCameraBounds", () => {
    const map = { minX: 0, minY: 0, maxX: 1600, maxY: 1200 };

    it("returns the bounds until they are lifted", () => {
      assert.equal(getCameraBounds(), null);
      setCameraBounds(map);
      assert.deepEqual(getCameraBounds(), map);
      setCameraBounds(null);
      assert.equal(getCameraBounds(), null);
    });

    it("stops the camera at each edge", () => {
      setCameraBounds(map);
      setCamera(-100, -100);
      assert.deepEqual(getCamera(), { x: 0, y: 0, zoom: 1 });
      setCamera(1500, 1100);
      assert.deepEqual(getCamera(), { x: 800, y: 600, zoom: 1 });
      setCamera(10, 10, 2);
      assert.deepEqual(getCamera(), { x: 10, y: 10, zoom: 2 });
      setCameraBounds(null);
    });

    it("centers bounds that are smaller than the view", () => {
      setCameraBounds({ minX: 0, minY: 0, maxX: 400, maxY: 300 });
      setCamera(0, 0, 0.5); // shows 1600 by 1200
      assert.deepEqual(getCamera(), { x: -600, y: -450, zoom: 0.5 });
      setCameraBounds(null);
    });

    it("moves a camera that was set before the bounds, and leaves it there after them", () => {
      setCamera(5000, 5000);
      setCameraBounds(map);
      assert.deepEqual(getCamera(), { x: 800, y: 600, zoom: 1 });
      setCameraBounds(null);
      assert.deepEqual(getCamera(), { x: 800, y: 600, zoom: 1 });
      setCamera(0, 0);
    });
  });

  describe("setCameraDeadzone / getCameraDeadzone", () => {
    // Reset deadzone before each test
    it("returns null by default", () => {
      setCameraDeadzone(null);
      const dz = getCameraDeadzone();
      if (dz !== null) {
        throw new Error(`Expected null, got ${JSON.stringify(dz)}`);
      }
    });

    it("stores and returns deadzone", () => {
      setCameraDeadzone({ width: 200, height: 150 });
      const dz = getCameraDeadzone();
      if (!dz || dz.width !== 200 || dz.height !== 150) {
        throw new Error(`Expected { width: 200, height: 150 }, got ${JSON.stringify(dz)}`);
      }
      // Clean up
      setCameraDeadzone(null);
    });

    it("clears deadzone with null", () => {
      setCameraDeadzone({ width: 100, height: 100 });
      setCameraDeadzone(null);
      const dz = getCameraDeadzone();
      if (dz !== null) {
        throw new Error(`Expected null after clear, got ${JSON.stringify(dz)}`);
      }
    });
  });

  describe("followTarget with deadzone", () => {
    it("does not throw when deadzone is set", () => {
      setCameraDeadzone({ width: 200, height: 150 });
      followTarget(100, 100);
      // Clean up
      setCameraDeadzone(null);
    });
  });

  describe("followTargetSmooth", () => {
    it("does not throw in headless mode", () => {
      followTargetSmooth(100, 200, 1, 0.1);
    });

    it("does not throw with deadzone set", () => {
      setCameraDeadzone({ width: 200, height: 150 });
      followTargetSmooth(100, 200, 1, 0.1);
      setCameraDeadzone(null);
    });
  });

  describe("followTargetWithShake", () => {
    it("does not throw in headless mode", () => {
      followTargetWithShake(100, 200, 1, 0.1);
    });

    it("accepts default parameters", () => {
      followTargetWithShake(50, 50);
    });

    it("does not throw with deadzone set", () => {
      setCameraDeadzone({ width: 200, height: 150 });
      followTargetWithShake(100, 200, 2, 0.05);
      setCameraDeadzone(null);
    });
  });

  describe("trackTarget", () => {
    it("isTracking returns false by default", () => {
      stopTracking();
      if (isTracking()) {
        throw new Error("Expected isTracking() to be false");
      }
    });

    it("isTracking returns true after trackTarget", () => {
      trackTarget(() => ({ x: 100, y: 200 }));
      if (!isTracking()) {
        throw new Error("Expected isTracking() to be true");
      }
      stopTracking();
    });

    it("stopTracking disables tracking", () => {
      trackTarget(() => ({ x: 0, y: 0 }));
      stopTracking();
      if (isTracking()) {
        throw new Error("Expected isTracking() to be false after stopTracking");
      }
    });

    it("updateCameraTracking is no-op when not tracking", () => {
      stopTracking();
      updateCameraTracking(); // should not throw
    });

    it("trackTarget accepts zoom as number", () => {
      trackTarget(() => ({ x: 50, y: 50 }), { zoom: 2, smoothness: 0.05 });
      updateCameraTracking(); // no-op in headless
      stopTracking();
    });

    it("trackTarget accepts zoom as function", () => {
      let z = 1;
      trackTarget(() => ({ x: 0, y: 0 }), { zoom: () => z });
      z = 3;
      updateCameraTracking(); // should not throw
      stopTracking();
    });
  });
});
