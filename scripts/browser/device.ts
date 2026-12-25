/** Says what the page knows about the player, and changes its background. check-browser.mjs reads it. */
import { isTouchDevice, onFrame, prefersReducedMotion, setBackgroundColor } from "../../runtime/rendering/index.ts";
import { rgb } from "../../runtime/ui/index.ts";

const seen: string[] = [];
const look = () => {
  const now = `touch ${isTouchDevice()}, reduced motion ${prefersReducedMotion()}`;
  if (now !== seen.at(-1)) seen.push(now);
  setBackgroundColor(prefersReducedMotion() ? rgb(10, 20, 30) : rgb(200, 100, 50));
};
look();
onFrame(look);
Object.assign(globalThis, { seen });
