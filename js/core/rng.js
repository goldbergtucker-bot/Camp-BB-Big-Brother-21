// Seeded, serializable random number generator (mulberry32).
// The generator state lives in the season save, so a save always replays identically.

export function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    get state() { return s; },
    float(min = 0, max = 1) { return min + next() * (max - min); },
    int(min, max) { return Math.floor(min + next() * (max - min + 1)); },
    chance(p) { return next() < p; },
    pick(arr) { return arr[Math.floor(next() * arr.length)]; },
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    // Standard normal via Box-Muller.
    normal(mean = 0, sd = 1) {
      let u = 0, v = 0;
      while (u === 0) u = next();
      while (v === 0) v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    // Pick from items using weights (non-negative).
    weighted(items, weightFn) {
      const ws = items.map(i => Math.max(0, weightFn(i)));
      const total = ws.reduce((a, b) => a + b, 0);
      if (total <= 0) return rng.pick(items);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
      return items[items.length - 1];
    },
    // Weighted sample without replacement.
    sample(items, n, weightFn = () => 1) {
      const pool = items.slice(); const out = [];
      while (out.length < n && pool.length) {
        const it = rng.weighted(pool, weightFn);
        out.push(it); pool.splice(pool.indexOf(it), 1);
      }
      return out;
    },
  };
  return rng;
}

export function randomSeed() {
  return (Math.floor(Math.random() * 2 ** 32)) >>> 0;
}
