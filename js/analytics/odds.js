// Weekly winner odds. The odds are not guesses: after each eviction the engine plays the rest
// of the season out many times from the exact current state (relationships, alliances, grudges,
// powers, competition stats) and counts who wins. Written assessments come from the same factors.
import { proceed } from '../game/engine.js';
import { attachConfig } from '../game/state.js';
import { activeIds, threatOf, juryValue, protectOf } from '../game/minds.js';
import { alliancesOf } from '../social/alliances.js';
import { getRel } from '../social/relationships.js';
import { clamp } from '../core/util.js';

// Everyone who can still win: active houseguests plus anyone waiting in Camp Comeback.
const contenders = (s) => Object.keys(s.hg).filter(id => s.hg[id].status === 'active' || s.hg[id].status === 'comeback');

export function forecast(s, sims) {
  const strip = { ...s, pages: [], feeds: [], episodes: {}, diaries: [], popEvents: [], oddsHistory: [], popHistory: [] };
  const base = JSON.stringify(strip);
  const act = contenders(s);
  const wins = Object.fromEntries(act.map(id => [id, 0]));
  const nextOut = Object.fromEntries(act.map(id => [id, 0]));
  const final2 = Object.fromEntries(act.map(id => [id, 0]));
  for (let i = 0; i < sims; i++) {
    const c = attachConfig(JSON.parse(base), s.config);
    c.fast = true; c.pending = null; c.settings.americaVotes = 'simulate';
    // Odds are computed inside the eviction step; the copies start from the step after it.
    if (c.queue[0] === 'eviction') c.queue.shift();
    c.rngState = (s.rngState ^ Math.imul(i + 1, 2654435761)) >>> 0;
    const startDep = c.departures.length;
    let guard = 0, gotNext = false;
    while (!c.finished && guard++ < 400) {
      proceed(c);
      if (!gotNext && c.departures.length > startDep) {
        const d = c.departures[startDep];
        if (d in nextOut) nextOut[d]++;
        gotNext = true;
      }
    }
    if (c.result?.winner in wins) wins[c.result.winner]++;
    for (const f of c.result?.finalists || []) if (f in final2) final2[f]++;
  }
  return { wins, nextOut, final2, sims };
}

function tier(p, risk) {
  if (risk >= 0.45) return 'In danger';
  if (p >= 0.25) return 'Frontrunner';
  if (p >= 0.12) return 'Strong contender';
  if (p >= 0.05) return 'In the mix';
  return 'Long shot';
}

export function computeOdds(s, label) {
  const act = contenders(s);
  if (act.length < 2) return;
  const sims = s.settings.oddsSims || 60;
  const fc = forecast(s, sims);
  const prev = s.oddsHistory[s.oddsHistory.length - 1];
  const jurorsNow = s.juryOrder.slice();
  const out = {};
  for (const id of act) {
    const hg = s.cast[id], rec = s.hg[id].record;
    const th = threatOf(s, id);
    const others = act.filter(x => x !== id);
    const avgAff = others.reduce((a, x) => a + getRel(s, x, id).aff, 0) / Math.max(1, others.length);
    const allies = others.filter(x => getRel(s, x, id).aff > 45 && protectOf(s, x, id) > 0.2);
    const enemies = others.filter(x => (s.memory[x].grudges[id] || 0) > 30 || getRel(s, x, id).aff < -30);
    const als = alliancesOf(s, id).filter(a => a.members.length >= 2);
    const allianceStrength = clamp(als.reduce((acc, a) => acc + a.members.filter(m => m !== id && s.hg[m].status === 'active').reduce((b, m) => b + (a.loyalty[m] ?? 50) / 100, 0), 0) / Math.max(3, act.length * 0.4), 0, 1);
    const juryPool = jurorsNow.length >= 3 ? jurorsNow : [...jurorsNow, ...others].slice(0, 9);
    const juryPot = juryPool.length ? juryPool.reduce((a, j) => a + clamp((juryValue(s, j, id) + 0.5) / 1.5, 0, 1), 0) / juryPool.length : 0.5;
    const p = (fc.wins[id] + 0.25) / (sims + 0.25 * act.length);
    const risk = fc.nextOut[id] / sims;
    const f = {
      comp: Math.round(th.comp * 100), social: Math.round(clamp(50 + avgAff / 2 + allies.length * 3, 0, 100)),
      alliance: Math.round(allianceStrength * 100), strategy: Math.round(clamp(hg.social.strategic * 0.6 + allianceStrength * 30 + (s.facts.filter(x => x.knownBy[id] && !x.retired).length > 8 ? 10 : 0), 0, 100)),
      threat: Math.round(th.total * 100), risk: Math.round(risk * 100), jury: Math.round(juryPot * 100),
    };
    const strengths = [], weaknesses = [];
    if (f.comp >= 55) strengths.push(`competition record (${rec.hoh.length} HoH, ${rec.pov.length} PoV)`); else if (f.comp < 30) weaknesses.push('few competition wins to fall back on');
    if (allies.length >= 3) strengths.push(`a wide network (${allies.slice(0, 3).map(x => s.cast[x].nickname).join(', ')}${allies.length > 3 ? '…' : ''})`); else if (allies.length === 0) weaknesses.push('no one in the house who would clearly protect them');
    if (als.length) strengths.push(`alliance${als.length > 1 ? 's' : ''}: ${als.map(a => a.name).join(', ')}`);
    if (enemies.length >= 2) weaknesses.push(`enemies: ${enemies.slice(0, 3).map(x => s.cast[x].nickname).join(', ')}`);
    if (f.threat >= 60) weaknesses.push('seen as a major threat');
    if (f.jury >= 60) strengths.push('strong jury relationships'); else if (f.jury < 35 && act.length <= 9) weaknesses.push('a bitter jury could cost them');
    if (hg.social.strategic >= 70) strengths.push('sharp strategic read on the house');
    const p0 = prev?.odds?.[id]?.p;
    const changes = [];
    const wk = s.weekIndex;
    if (rec.hoh.some(x => x.week === wk)) changes.push('won HoH this week');
    if (rec.pov.some(x => x.week === wk)) changes.push('won the Veto this week');
    if (rec.nomWeeks.includes(wk)) changes.push('survived a week on the block');
    const evicted = s.weekState?.evicted;
    if (evicted && evicted !== id && getRel(s, id, evicted).aff > 40) changes.push(`lost a close ally in ${s.cast[evicted].nickname}`);
    if (evicted && evicted !== id && (s.memory[evicted].grudges[id] || 0) > 30) changes.push(`a rival (${s.cast[evicted].nickname}) is gone`);
    const t = s.hg[id].status === 'comeback' ? 'Camp Comeback' : tier(p, risk);
    const lead = {
      'Frontrunner': 'is in the best position in the house.',
      'Strong contender': 'is well positioned.',
      'In the mix': 'has a real path, but needs things to break their way.',
      'Long shot': 'is on the outside of the power structure.',
      'In danger': 'is the most likely person to go next.',
      'Camp Comeback': 'is out of the house for now, waiting in Camp Comeback for a shot to return.',
    }[t];
    let text = `${hg.nickname} ${lead} `;
    if (strengths.length) text += `Strengths: ${strengths.join('; ')}. `;
    if (weaknesses.length) text += `Weaknesses: ${weaknesses.join('; ')}. `;
    text += `In ${sims} simulated finishes from this point, ${hg.nickname} won ${fc.wins[id]} and was evicted next in ${fc.nextOut[id]}.`;
    if (p0 != null) text += ` Since last week: ${changes.length ? changes.join(', ') + '; ' : ''}odds ${p > p0 + 0.02 ? 'up' : p < p0 - 0.02 ? 'down' : 'steady'} (${Math.round(p0 * 100)}% → ${Math.round(p * 100)}%).`;
    out[id] = { p: Number(p.toFixed(3)), tier: t, factors: f, strengths, weaknesses, text, wins: fc.wins[id], final2: fc.final2[id] };
  }
  s.oddsHistory.push({ week: s.weekIndex, label, sims, odds: out });
}
