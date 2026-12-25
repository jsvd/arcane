/** Says what the page knows about the player. check-browser.mjs reads it. */
import { isTouchDevice, onFrame, prefersReducedMotion } from "../../runtime/rendering/index.ts";

const seen: string[] = [];
const look = () => {
  const now = `touch ${isTouchDevice()}, reduced motion ${prefersReducedMotion()}`;
  if (now !== seen.at(-1)) seen.push(now);
};
look();
onFrame(look);
Object.assign(globalThis, { seen });
