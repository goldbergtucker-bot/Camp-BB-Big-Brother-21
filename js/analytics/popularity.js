// Audience popularity. Separate from game success: a dominant player can be disliked and
// an underdog on the block can be a fan favourite. (Phase 5 expands this with scene-level reactions.)
import { clamp } from '../core/util.js';

export function initPopularity(s) {
  for (const id of Object.keys(s.cast)) {
    const so = s.cast[id].social, t = s.cast[id].traits;
    let p = 50 + (so.likability - 50) * 0.35 + (t.includes('funny') ? 4 : 0) + (t.includes('charismatic') ? 3 : 0) - (t.includes('deceptive') ? 2 : 0);
    s.popularity[id] = clamp(Math.round(p), 5, 95);
  }
}

export function bump(s, id, delta, reason) {
  if (s.popularity[id] == null) return;
  const so = s.cast[id].social;
  // Likable people get more credit for good moments and less blame for bad ones.
  const mult = delta > 0 ? 0.8 + so.likability / 250 : 1.2 - so.likability / 250;
  s.popularity[id] = clamp(s.popularity[id] + delta * mult, 1, 99);
  (s.popEvents ||= []).push({ week: s.weekState?.week, id, delta: Number((delta * mult).toFixed(1)), reason });
}

export function snapshotPopularity(s, rng, label) {
  for (const id of Object.keys(s.popularity)) {
    s.popularity[id] = clamp(s.popularity[id] + (50 - s.popularity[id]) * 0.04 + rng.normal(0, 1.2), 1, 99);
  }
  s.popHistory.push({ week: s.weekState?.week, label, scores: Object.fromEntries(Object.entries(s.popularity).map(([k, v]) => [k, Math.round(v)])) });
}

export function americaPick(s, rng, eligible, count) {
  return rng.sample(eligible, count, id => Math.pow(Math.max(1, s.popularity[id]), 1.6));
}
