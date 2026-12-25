// Fingers and a mouse for the shared page in Chromium, for checks. Nothing here calls a tool.
export function handsOf(tab, { touch }) {
  const press = async (x, y) => {
    if (touch) return tab.tap(x, y);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await tab.call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
  };
  const settled = async () => { await tab.frames(2); await tab.evaluate("__studio.session.call('observe').then(() => true)"); await tab.frames(2); };
  const middleOf = (find) => tab.evaluate(`(() => {
    const element = ${find}; if (!element) return null;
    element.scrollIntoView({ block: "nearest" });
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 }; })()`);
  const hands = {
    settled,
    /** Press the button with these words. */
    async button(words) {
      const at = await tab.until(`(() => { const all = [...document.querySelectorAll("button, summary")].filter((one) => !one.disabled && (one.textContent.trim() === ${JSON.stringify(words)} || one.getAttribute("aria-label") === ${JSON.stringify(words)})); return all.length === 1 })()`, `one button "${words}"`)
        .then(() => middleOf(`[...document.querySelectorAll("button, summary")].find((one) => one.textContent.trim() === ${JSON.stringify(words)} || one.getAttribute("aria-label") === ${JSON.stringify(words)})`));
      await press(at.x, at.y);
      await settled();
    },
    /** Tap a thing in the picture. */
    async thing(id) {
      // The building may still grow into its room
      let at;
      for (let last = null; JSON.stringify(at) !== last || !at;) {
        last = JSON.stringify(at);
        at = await tab.evaluate(`__studio.at(${JSON.stringify(id)})`);
        await tab.frames(2);
      }
      const { x, y } = at;
      await press(x, y);
      await settled();
    },
    async write(words) {
      const { x, y } = await middleOf(`document.querySelector("textarea")`);
      await press(x, y);
      // Key by key, as a person does. The game on this page once took the spaces
      for (const key of words) await tab.key(key, { code: key === " " ? "Space" : `Key${key.toUpperCase()}` });
      await settled();
    },
    /** Hold the timeline where the page is now, drag it to a turn and let go. */
    async drag(from, to) {
      const at = (tick) => tab.evaluate(`(() => { const { left, top, width } = document.querySelector("#track").getBoundingClientRect();
        const { lines, line } = __studio.session.observe(); const longest = Math.max(...lines.map(({ to }) => to), 8);
        return { x: left + 14 + ${tick} / longest * (width - 28), y: Number(document.querySelector("#track svg > circle").getAttribute("cy")) + top }; })()`);
      const [start, end] = [await at(from), await at(to)];
      const points = Array.from({ length: 7 }, (_, i) => ({ x: start.x + (end.x - start.x) * i / 6, y: start.y }));
      for (const [i, point] of points.entries()) {
        if (touch) await tab.touches(i === 0 ? "touchStart" : "touchMove", [point]);
        else await tab.call("Input.dispatchMouseEvent", { type: i === 0 ? "mousePressed" : "mouseMoved", ...point, button: "left", buttons: 1, clickCount: 1 });
        await tab.frames(1);
      }
      if (touch) await tab.touches("touchEnd", []);
      else await tab.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...end, button: "left", clickCount: 1 });
      await settled();
    },
  };
  return hands;
}
