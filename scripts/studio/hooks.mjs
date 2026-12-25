// Lets Node load a version of a game, whose files call the engine "@arcane/runtime/…". modules.mjs does it for browsers.
import { registerHooks } from "node:module";
import { engineFile } from "./modules.mjs";

registerHooks({
  resolve(name, context, next) {
    const file = engineFile(name);
    return next(file ? new URL(`../../${file}`, import.meta.url).href : name, context);
  },
});
