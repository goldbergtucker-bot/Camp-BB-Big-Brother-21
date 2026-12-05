// Interim weekly social movement. Phase 3 replaces this with the scene-based social engine
// (Live Feeds), which will produce these changes through actual conversations.
import { adjust, getRel } from './relationships.js';
import { allianceName, makeAlliance, alliancesOf } from './alliances.js';
import { activeIds } from '../game/minds.js';
import { clamp } from '../core/util.js';

const SYNERGY = [
  ['funny', 'funny', 2], ['friendly', 'friendly', 2], ['funny', 'outgoing', 1.5], ['loyal', 'trustworthy', 1.5],
  ['strategic', 'strategic', 1], ['confrontational', 'confrontational', -3], ['confrontational', 'emotional', -2],
  ['deceptive', 'paranoid', -2], ['manipulative', 'strategic', -1], ['lazy', 'competitive', -1.5], ['flirtatious', 'flirtatious', 1.5],
];

function compat(s, a, b) {
  const ta = s.cast[a].traits, tb = s.cast[b].traits;
  let c = 0;
  for (const [x, y, w] of SYNERGY) if ((ta.includes(x) && tb.includes(y)) || (ta.includes(y) && tb.includes(x))) c += w;
  c += (s.cast[b].social.likability - 50) / 25 + (s.cast[a].social.social - 50) / 40;
  return c;
}

export function weeklyDrift(s, rng, opts = {}) {
  const ids = activeIds(s);
  for (const a of ids) {
    for (const b of (opts.decayOnly ? [] : ids)) {
      if (a === b) continue;
      const shared = alliancesOf(s, a).some(al => al.members.includes(b)) ? 2 : 0;
      const r = getRel(s, a, b);
      const regress = r.aff > 75 ? -2 : r.aff < -75 ? 2 : 0;
      // Bonds deepen and rifts widen over time (polarization), shaped by chemistry.
      const momentum = r.aff > 20 ? rng.float(2, 6) : r.aff < -10 ? -rng.float(1, 4) : 0;
      adjust(s, a, b, compat(s, a, b) * 1.5 + shared * 1.5 + momentum + regress + rng.normal(0, 5), shared ? 2 : r.aff > 20 ? 1.5 : rng.normal(0, 1.5));
    }
    const m = s.memory[a];
    m.mood = Math.round(m.mood * 0.5);
    for (const k of Object.keys(m.grudges)) m.grudges[k] = Math.max(0, Math.round(m.grudges[k] * (0.85 + (s.memory[a].params.bitterness * 0.12))));
  }
}

// Day 1–2: everyone gravitates to a few people they click with.
export function initialBonds(s, rng) {
  const ids = activeIds(s);
  for (const a of ids) {
    const n = rng.int(1, 3) + (s.cast[a].social.social > 65 ? 1 : 0);
    const picks = rng.sample(ids.filter(b => b !== a), n, b => Math.max(0.2, 2 + compat(s, a, b) + getRel(s, a, b).aff / 15));
    for (const b of picks) {
      const boost = rng.float(12, 30);
      adjust(s, a, b, boost, boost / 2);
      adjust(s, b, a, boost * rng.float(0.5, 1.1), boost / 3); // not always reciprocated equally
    }
  }
}

export function formAlliances(s, rng, day) {
  const ids = activeIds(s);
  if (ids.length <= 5) return [];
  const formed = [];
  const mutual = (a, b) => Math.min(getRel(s, a, b).aff, getRel(s, b, a).aff);
  for (const x of rng.shuffle(ids)) {
    if (formed.length >= 2) break;
    const leadership = (s.cast[x].social.strategic + s.cast[x].social.social) / 2;
    if (leadership < 48) continue;
    const inBig = alliancesOf(s, x).some(al => al.members.length >= 3);
    if (inBig && rng.chance(0.8)) continue;
    const cands = ids.filter(y => y !== x && mutual(x, y) >= 28).sort((a, b) => mutual(x, b) - mutual(x, a));
    if (cands.length >= 2 && rng.chance(0.4)) {
      const members = [x, ...cands.slice(0, rng.int(2, Math.min(4, cands.length)))];
      const key = members.slice().sort().join('|');
      if (s.alliances.some(al => al.active && al.members.slice().sort().join('|') === key)) continue;
      const al = makeAlliance({ id: 'al_' + s.alliances.length, name: allianceName(rng, members.length, s.alliances.map(a => a.name)), members, secret: rng.chance(0.5), type: 'strategic', day });
      s.alliances.push(al); formed.push(al);
    }
  }
  // Final Two deals between very close pairs.
  for (const x of rng.shuffle(ids)) {
    const best = ids.filter(y => y !== x).sort((a, b) => mutual(x, b) - mutual(x, a))[0];
    if (!best || mutual(x, best) < 55) continue;
    if (s.alliances.some(al => al.active && al.type === 'final2' && (al.members.includes(x) || al.members.includes(best)))) continue;
    if (rng.chance(0.25)) {
      const al = makeAlliance({ id: 'al_' + s.alliances.length, name: allianceName(rng, 2, s.alliances.map(a => a.name)), members: [x, best], secret: true, type: 'final2', day });
      s.alliances.push(al); formed.push(al);
    }
  }
  return formed;
}

export function moodHit(s, id, amount) {
  const m = s.memory[id]; if (!m) return;
  m.mood = clamp(m.mood + amount, -100, 100);
}
