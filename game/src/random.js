// Deterministic pseudo-random number generator for OverSoccer.
// Uses splitmix32: 32-bit state, returns floats in [0, 1). Every screenshot scene builds its world
// from a fixed seed so the frames are identical on every machine.

export function createRandom(seed = 1) {
  let state = (seed >>> 0) || 1;

  function next() {
    state = (state + 0x9e3779b9) | 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  }

  function range(lo, hi) {
    return lo + (hi - lo) * next();
  }

  function int(lo, hi) {
    return Math.floor(range(lo, hi + 1));
  }

  function pick(array) {
    return array[int(0, array.length - 1)];
  }

  function chance(probability) {
    return next() < probability;
  }

  function gaussian(mean = 0, stdDev = 1) {
    let u = 0;
    let v = 0;
    while (u === 0) u = next();
    while (v === 0) v = next();
    const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    return mean + z * stdDev;
  }

  return { next, range, int, pick, chance, gaussian };
}
