// Directed relationship matrix. rel[a][b] is how A feels about B; B's view of A is separate,
// so one-sided relationships are first-class.
import { clamp } from '../core/util.js';

export const REL_TYPES = {
  none: { label: 'Strangers', aff: 0, trust: 30 },
  acquaintance: { label: 'Acquaintances', aff: 8, trust: 35 },
  friend: { label: 'Friends', aff: 35, trust: 50 },
  close: { label: 'Close friends', aff: 55, trust: 65 },
  best: { label: 'Best friends', aff: 80, trust: 80 },
  bromance: { label: 'Bromance', aff: 72, trust: 72 },
  showmance: { label: 'Showmance', aff: 80, trust: 70 },
  secretPair: { label: 'Secret pair', aff: 65, trust: 80 },
  family: { label: 'Family / pre-existing', aff: 75, trust: 85 },
  final2: { label: 'Final Two deal', aff: 55, trust: 75 },
  rideOrDie: { label: 'Ride-or-die', aff: 85, trust: 90 },
  strategic: { label: 'Strategic partners', aff: 25, trust: 60 },
  rival: { label: 'Rivals', aff: -35, trust: 20 },
  enemy: { label: 'Enemies', aff: -70, trust: 5 },
};

// Types that make someone want to protect the other person, and how strongly.
export const PROTECT_WEIGHT = {
  best: 0.5, bromance: 0.45, showmance: 0.6, secretPair: 0.55, family: 0.6, final2: 0.65, rideOrDie: 0.8, strategic: 0.3, close: 0.3, friend: 0.12,
};

export function makeRelEntry(type = 'acquaintance', aff, trust) {
  const t = REL_TYPES[type] || REL_TYPES.acquaintance;
  return { type, aff: aff ?? t.aff, trust: trust ?? t.trust, preset: type !== 'acquaintance' && type !== 'none' };
}

// Build the in-game matrix from the pre-game editor data plus light random first impressions.
export function buildMatrix(cast, presets, rng) {
  const rel = {};
  for (const a of cast) {
    rel[a.id] = {};
    for (const b of cast) {
      if (a.id === b.id) continue;
      const p = presets?.[a.id]?.[b.id];
      if (p) rel[a.id][b.id] = { ...p };
      else {
        // First impressions: likability of the other person + chemistry noise.
        const aff = Math.round((b.social.likability - 50) / 6 + rng.normal(0, 7));
        rel[a.id][b.id] = { type: 'acquaintance', aff, trust: 30 + Math.round(rng.normal(0, 5)), preset: false };
      }
    }
  }
  return rel;
}

export function getRel(state, a, b) {
  return state.rel[a]?.[b] || { type: 'none', aff: 0, trust: 30 };
}

export function adjust(state, a, b, dAff = 0, dTrust = 0) {
  const r = state.rel[a]?.[b];
  if (!r) return;
  r.aff = clamp(Math.round(r.aff + dAff), -100, 100);
  r.trust = clamp(Math.round(r.trust + dTrust), 0, 100);
}

export function addGrudge(state, a, b, amount, reason, day) {
  const m = state.memory[a];
  if (!m) return;
  m.grudges[b] = clamp((m.grudges[b] || 0) + amount, 0, 100);
  m.log.push({ day, type: 'grudge', other: b, amount, reason });
}

export function addDebt(state, a, b, amount, reason, day) {
  const m = state.memory[a];
  if (!m) return;
  m.debts[b] = clamp((m.debts[b] || 0) + amount, 0, 100);
  m.log.push({ day, type: 'debt', other: b, amount, reason });
}
