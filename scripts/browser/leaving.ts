/** Counts how often the player left, and saves only then. check-browser.mjs reads it. */
import { createFileStorage } from "../../runtime/persistence/index.ts";
import { getDeltaTime, isKeyDown, isLeaving, onFrame } from "../../runtime/rendering/index.ts";

const storage = createFileStorage();
let left = 0;
onFrame(() => {
  if (!isLeaving()) return;
  left++;
  storage.write("left", JSON.stringify({ left, dt: getDeltaTime(), held: isKeyDown("a") }));
});
