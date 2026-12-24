// Several demos draw from Math.random or animate from Date.now.
// Comparing two runs of them needs the same values in both.
let seed = 1;
Math.random = () => {
  seed = Math.imul(seed, 48271) >>> 0;
  return seed / 2 ** 32;
};
Date.now = () => 1_000_000_000_000;
