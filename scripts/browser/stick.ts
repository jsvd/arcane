/** A dot that a stick on the screen moves, and how far it was pushed. check-browser.mjs reads it. */
import { createInputMap, getActionValue, isActionDown, setTouchControls, WASD_ARROWS } from "../../runtime/input/index.ts";
import { drawSprite, isGamepadConnected, onFrame, setMinViewport } from "../../runtime/rendering/index.ts";
import { rgb } from "../../runtime/ui/index.ts";

const input = createInputMap({ ...WASD_ARROWS, jump: ["j"] });
const seen = { right: 0, down: 0, isRight: false, jumps: false, pad: false };
setMinViewport(200, 200);
onFrame(() => {
  setTouchControls(input, { stick: "left", buttons: { action: "Open", jump: "Jump" } });
  const value = (action: string) => getActionValue(action, input);
  Object.assign(seen, { right: value("right") - value("left"), down: value("down") - value("up"), isRight: isActionDown("right", input), jumps: isActionDown("jump", input), pad: isGamepadConnected() });
  drawSprite({ color: rgb(240, 200, 60), x: 90 + seen.right * 60, y: 90 + seen.down * 60, w: 20, h: 20 });
});
Object.assign(globalThis, { seen });
