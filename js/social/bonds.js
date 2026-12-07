// Relationship strands. Overall closeness (affinity) and trust still exist and drive the game,
// but underneath them every directed pair now has separate strands:
//   fun        — they enjoy each other's company (games, jokes, hanging out)
//   intimacy   — they confide in each other (personal stories, comfort, vulnerability)
//   strategic  — they protect each other in the game (deals, alliances, kept promises)
//   romance    — attraction / showmance (can be one-sided)
//   betrayal   — an open wound from something this person did (heals slowly)
// Two pairs can have the same closeness score and mean completely different things.
// Every change is logged with its cause, so relationships evolve for identifiable reasons.
import { clamp } from '../core/util.js';
import { adjust } from './relationships.js';
import { romanceCap } from './romance.js';

const DIMS = ['fun', 'intimacy', 'strategic', 'romance', 'betrayal'];

const PRESETS = {
  best: { fun: 55, intimacy: 55, strategic: 30 }, close: { fun: 40, intimacy: 35, strategic: 15 }, friend: { fun: 30, intimacy: 15 },
  bromance: { fun: 65, intimacy: 35, strategic: 30 }, showmance: { fun: 35, intimacy: 40, romance: 70, strategic: 25 },
  secretPair: { strategic: 60, intimacy: 25, fun: 15 }, family: { fun: 40, intimacy: 65, strategic: 50 }, final2: { strategic: 65, fun: 15 },
  rideOrDie: { fun: 45, intimacy: 50, strategic: 75 }, strategic: { strategic: 50 }, rival: { fun: 0, betrayal: 10 }, enemy: { betrayal: 30 },
};

export function bond(s, a, b) {
  s.bonds ||= {};
  const row = (s.bonds[a] ||= {});
  return (row[b] ||= { fun: 0, intimacy: 0, strategic: 0, romance: 0, betrayal: 0, history: [], jokes: [] });
}

export function seedBonds(s) {
  for (const a of Object.keys(s.rel)) for (const b of Object.keys(s.rel[a])) {
    const r = s.rel[a][b];
    const p = PRESETS[r.type];
    if (!p) continue;
    const x = bond(s, a, b);
    for (const k of DIMS) if (p[k]) x[k] = p[k];
    x.history.push({ day: 0, note: `Came into the house as ${r.type === 'secretPair' ? 'a secret pair' : r.type}` });
  }
}

// Change strands for a→b (and optionally b→a), log why, and keep closeness/trust consistent.
export function bondEvent(s, a, b, d, day, note, mutual = true, mutualScale = 1) {
  if (!s.cast[a] || !s.cast[b] || a === b) return;
  apply(s, a, b, d, day, note, 1);
  if (mutual) apply(s, b, a, d, day, note, mutualScale);
}

function apply(s, a, b, d, day, note, scale) {
  const x = bond(s, a, b);
  let dAff = 0, dTrust = 0;
  for (const k of DIMS) {
    if (!d[k]) continue;
    let v = d[k] * scale;
    const before = x[k];
    if (v > 0) v *= Math.max(0.15, 1 - before / 125); // closeness grows more slowly as it deepens
    x[k] = clamp(x[k] + v, 0, 100);
    // Romance only grows where there is attraction to grow it (romance.js).
    if (k === 'romance' && v > 0 && s.cast[a] && s.cast[b]) x[k] = Math.min(x[k], Math.max(before, romanceCap(s, a, b)));
    const real = x[k] - before;
    if (k === 'fun') { dAff += real * 0.35; dTrust += real * 0.05; }
    if (k === 'intimacy') { dAff += real * 0.45; dTrust += real * 0.35; }
    if (k === 'strategic') { dAff += real * 0.2; dTrust += real * 0.55; }
    if (k === 'romance') { dAff += real * 0.5; dTrust += real * 0.15; }
    if (k === 'betrayal') { dAff -= real * 0.5; dTrust -= real * 0.9; }
  }
  if (dAff || dTrust) adjust(s, a, b, dAff, dTrust);
  if (note) {
    x.history.push({ day, note, d: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Math.round(v * scale)])) });
    if (x.history.length > 30) x.history.splice(0, x.history.length - 30);
  }
}

// Weekly: fun fades without time together, betrayal heals slowly (and never fully on its own).
export function bondUpkeep(s) {
  for (const a of Object.keys(s.bonds || {})) for (const b of Object.keys(s.bonds[a])) {
    const x = s.bonds[a][b];
    x.fun = Math.round(x.fun * 0.95);
    x.betrayal = Math.max(x.betrayal > 30 ? 12 : 0, Math.round(x.betrayal * 0.88));
  }
}

export function addInsideJoke(s, a, b, text, day) {
  for (const [p, q] of [[a, b], [b, a]]) {
    const x = bond(s, p, q);
    if (!x.jokes.includes(text)) x.jokes.push(text);
  }
  bondEvent(s, a, b, { fun: 6 }, day, `Started an inside joke: ${text}`);
}

// What kind of closeness is this? Used by feeds, Diary Room, episodes and decisions.
export function classify(s, a, b) {
  const x = bond(s, a, b), y = bond(s, b, a);
  const aff = s.rel[a]?.[b]?.aff ?? 0;
  const warm = x.fun + x.intimacy + x.romance + x.strategic;
  if (x.romance >= 40 && y.romance < 20) return { kind: 'unrequited', label: 'One-sided crush' };
  if (x.romance >= 40) return { kind: 'romantic', label: 'Romance' };
  if (x.betrayal >= 25 && warm >= 60) return { kind: 'wounded', label: 'Close, but recently betrayed' };
  if (aff <= -35 || x.betrayal >= 45) return { kind: 'rival', label: 'Rivalry' };
  if (warm < 35) return { kind: 'acquaintance', label: aff > 20 ? 'Friendly' : 'Acquaintances' };
  const top = ['fun', 'intimacy', 'strategic'].sort((p, q) => x[q] - x[p])[0];
  if (top === 'fun') return { kind: 'fun', label: x.intimacy > 35 ? 'Best friends' : 'Fun friends' };
  if (top === 'intimacy') return { kind: 'confidant', label: 'Confidants' };
  return { kind: 'strategic', label: x.fun + x.intimacy < 30 ? 'Strategic partners (no real friendship)' : 'Allies and friends' };
}

export function describeBond(s, a, b) {
  const c = classify(s, a, b);
  const x = bond(s, a, b);
  const why = x.history.slice(-3).map(h => `Day ${h.day}: ${h.note}`);
  return { ...c, strands: { fun: Math.round(x.fun), intimacy: Math.round(x.intimacy), strategic: Math.round(x.strategic), romance: Math.round(x.romance), betrayal: Math.round(x.betrayal) }, why, jokes: x.jokes.slice() };
}

// Game weight of the bond (used by protectOf): strategic ties and deep trust protect;
// a recent betrayal undercuts protection even if they still like each other.
export function bondProtect(s, a, b) {
  const x = s.bonds?.[a]?.[b];
  if (!x) return 0;
  return x.strategic / 180 + x.intimacy / 260 + x.romance / 160 + x.fun / 600 - x.betrayal / 120;
}
