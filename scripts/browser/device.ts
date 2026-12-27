/** Says what the page knows about the player, and changes its background and a button. check-browser.mjs reads it. */
import { createInputMap, setTouchControls } from "../../runtime/input/index.ts";
import { isFullscreen, isKeyPressed, isTouchDevice, onFrame, prefersReducedMotion, setBackgroundColor, setFullscreen } from "../../runtime/rendering/index.ts";
import { rgb } from "../../runtime/ui/index.ts";

const input = createInputMap({ jump: ["Space"], paw: ["e"] });
const seen: string[] = [];
const look = () => {
  const now = `touch ${isTouchDevice()}, reduced motion ${prefersReducedMotion()}`;
  if (now !== seen.at(-1)) seen.push(now);
  setTouchControls(input, { buttons: { jump: "Jump", paw: "Paw" }, lit: prefersReducedMotion() ? ["paw"] : [] });
  setBackgroundColor(prefersReducedMotion() ? rgb(10, 20, 30) : rgb(200, 100, 50));
};
look();
onFrame(() => {
  look();
  if (isKeyPressed("f")) setFullscreen(!isFullscreen());
  Object.assign(globalThis, { wholeScreen: isFullscreen() });
});
Object.assign(globalThis, { seen });
