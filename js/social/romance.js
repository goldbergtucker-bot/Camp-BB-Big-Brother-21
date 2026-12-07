// Romantic attraction, kept separate from friendship.
//
// Every houseguest has romantic preferences: who they are attracted to (by gender) and how open
// they are to a showmance in the game (some came to play, some are married, some are looking).
// Chemistry between two specific people is fixed for the season (some pairs click, most don't),
// nudged by shared interests and sense of humor. Attraction is one-directional: A can be attracted
// to B while B feels nothing — that is an unrequited crush, not a flirtation.
//
// Romance can only grow where attraction exists. Being close friends, laughing together or
// sharing a bed in the have-not room never turns into romance by itself, and pairs who came in as
// best friends, a bromance or family stay platonic.
import { getRel } from './relationships.js';

const PLATONIC = new Set(['best', 'bromance', 'family', 'close', 'friend', 'rideOrDie']);

export function romanceProfile(s, id) {
  const c = s.cast[id];
  const r = c.romance || {};
  const attractedTo = Array.isArray(r.attractedTo) ? r.attractedTo : defaultAttraction(c);
  const openness = Number.isFinite(r.openness) ? r.openness : defaultOpenness(c);
  return { attractedTo, openness };
}

function defaultAttraction(c) { return c.gender === 'M' ? ['F'] : c.gender === 'F' ? ['M'] : ['M', 'F', 'NB']; }
function defaultOpenness(c) {
  const t = new Set(c.traits || []);
  let o = 35;
  if (t.has('flirtatious')) o += 40;
  if (t.has('outgoing')) o += 10;
  if (t.has('strategic') || t.has('superfan')) o -= 15;
  if (t.has('introverted') || t.has('shy')) o -= 10;
  return Math.max(0, Math.min(100, o));
}

// Fixed chemistry for the pair (0..100), the same in both directions.
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
export function chemistry(s, a, b) {
  const base = hash([a, b].sort().join('|') + ':' + (s.seed >>> 0)) * 100;
  const ia = new Set(s.profiles?.[a]?.interests || s.cast[a].profile?.interests || []), ib = s.profiles?.[b]?.interests || s.cast[b].profile?.interests || [];
  const shared = ib.filter(x => ia.has(x)).length;
  const humor = 20 - Math.abs((s.cast[a].voice?.humor ?? 40) - (s.cast[b].voice?.humor ?? 40)) / 4;
  return Math.max(0, Math.min(100, base * 0.8 + shared * 4 + humor * 0.3));
}

// How attracted a is to b (0 if b isn't someone a could be attracted to).
export function attraction(s, a, b) {
  if (!s.cast[a] || !s.cast[b] || a === b) return 0;
  const pa = romanceProfile(s, a);
  // Not interested in romance at all (set in the profile): no attraction to anyone.
  if (s.cast[a].romance?.interested === false) return 0;
  if (!pa.attractedTo.includes(s.cast[b].gender || 'NB')) return 0;
  if (isPlatonicPair(s, a, b)) return 0;
  // A configured crush is real attraction to that one person (still subject to the above).
  const crush = (s.cast[a].romance?.crushOn || []).includes(b) ? 45 : 0;
  return Math.min(100, chemistry(s, a, b) * (0.1 + pa.openness / 110) + crush);
}

export function isPlatonicPair(s, a, b) {
  return PLATONIC.has(s.rel[a]?.[b]?.type) || PLATONIC.has(s.rel[b]?.[a]?.type);
}

// Romance can only move where there is attraction to move it.
export function romanceCap(s, a, b) {
  const at = attraction(s, a, b);
  if (at <= 0) return 0;
  return Math.min(100, at * 1.6);
}

export function canFlirt(s, a, b) { return attraction(s, a, b) >= 32 && getRel(s, a, b).aff > -10; }

export const ATTRACT_LABELS = { M: 'Men', F: 'Women', NB: 'Non-binary people' };
