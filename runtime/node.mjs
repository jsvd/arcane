// Lets Node run scripts that import the game, whose files call the engine "@arcane/runtime/…":
// node --import ./runtime/node.mjs tools/measure.ts
import { registerHooks } from "node:module";

registerHooks({
  resolve(name, context, next) {
    const module = /^@arcane\/runtime\/(\w+)$/.exec(name)?.[1];
    return next(module ? new URL(`${module}/index.ts`, import.meta.url).href : name, context);
  },
});
