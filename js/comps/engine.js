// Competition engine. Each competition weights the five competition stats differently;
// randomness (scaled by the season's randomness setting) keeps results surprising.
import { clamp } from '../core/util.js';

export function performance(state, id, comp) {
  const hg = state.cast[id];
  const w = comp.weights || { general: 1 };
  let total = 0, wsum = 0;
  for (const [k, wt] of Object.entries(w)) {
    const v = k === 'social' ? hg.social.social : hg.comp[k];
    total += wt * (v ?? 50); wsum += wt;
  }
  let p = wsum ? total / wsum : 50;
  const ws = state.weekState;
  if (ws?.haveNots?.includes(id)) p -= 5;                    // slop and cold showers
  const mood = state.memory[id]?.mood ?? 0;                   // -100..100 emotional state
  p += clamp(mood, -60, 60) / 20;
  return clamp(p, 1, 100);
}

function sigma(state) { return 13 * (state.settings?.randomness ?? 1); }

function metricValue(metric, noisy) {
  const f = (noisy - 50) / 50;
  let v = metric.lowerBetter ? metric.base * (1 - metric.spread * f) : metric.base * (1 + metric.spread * f);
  v = Math.max(metric.lowerBetter ? metric.base * 0.25 : 0, v);
  const d = metric.decimals ?? 0;
  return Number(v.toFixed(d));
}

function fmtMinutes(m) {
  const h = Math.floor(m / 60), mm = Math.round(m % 60);
  return h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`;
}

export function runCompetition(state, rng, compId, players, opts = {}) {
  const comp = state.config.competitions[compId];
  const res = { compId, name: comp.name, kind: comp.kind, format: comp.format, players: players.slice(), rows: [], notes: [], rounds: [] };
  const perf = Object.fromEntries(players.map(id => [id, performance(state, id, comp)]));
  const throwers = new Set(players.filter(id => opts.throwFn?.(id)));
  for (const t of throwers) perf[t] = Math.min(perf[t], 15);
  if (throwers.size) res.notes.push({ type: 'throw', ids: [...throwers] });
  const name = id => state.cast[id].nickname;

  if (comp.format === 'score' || comp.format === 'race') {
    const scored = players.map(id => ({ id, noisy: perf[id] + rng.normal(0, sigma(state)) }));
    scored.sort((a, b) => b.noisy - a.noisy);
    res.ranking = scored.map(s => s.id);
    const m = comp.metric || { unit: 'pts', base: 50, spread: 0.3, lowerBetter: false };
    const vals = scored.map(s => metricValue(m, s.noisy));
    // keep displayed values monotonic with the ranking
    for (let i = 1; i < vals.length; i++) {
      if (m.lowerBetter && vals[i] <= vals[i - 1]) vals[i] = Number((vals[i - 1] + (m.decimals ? 0.01 : 1)).toFixed(m.decimals ?? 0));
      if (!m.lowerBetter && vals[i] >= vals[i - 1]) vals[i] = Math.max(0, Number((vals[i - 1] - (m.decimals ? 0.01 : 1)).toFixed(m.decimals ?? 0)));
    }
    res.rows = scored.map((s, i) => {
      let display = `${vals[i]} ${m.unit}`;
      if (compId === 'path_to_redemption') display = vals[i] <= 180 ? `6 balls in ${vals[i]}s` : `${Math.max(0, 5 - i)} balls (time ran out)`;
      if (m.unit === 'min') display = fmtMinutes(vals[i]);
      return { id: s.id, display };
    });
  } else if (comp.format === 'endurance') {
    const times = players.map(id => {
      const stamina = clamp(perf[id] + rng.normal(0, sigma(state)), 2, 120);
      return { id, t: 6 + Math.pow(stamina / 100, 2.2) * 170 * rng.float(0.85, 1.15) };
    });
    times.sort((a, b) => b.t - a.t);
    // Deals in the final two (players can agree to drop for an ally).
    if (times.length >= 2 && opts.dealFn) {
      const [a, b] = times;
      const dropper = opts.dealFn(a.id, b.id);
      if (dropper) {
        if (dropper === a.id) { times[0] = b; times[1] = a; }
        times[1].t = times[0].t - rng.float(0.5, 4);
        res.notes.push({ type: 'deal', dropper, winner: times[0].id });
      }
    }
    res.ranking = times.map(x => x.id);
    res.rows = times.map((x, i) => ({ id: x.id, display: i === 0 ? `Last one standing (${fmtMinutes(x.t)})` : `Dropped at ${fmtMinutes(x.t)}` }));
  } else if (comp.format === 'pairs-endurance') {
    const pairs = opts.pairs;
    const ind = Object.fromEntries(players.map(id => {
      const stamina = clamp(perf[id] + rng.normal(0, sigma(state)), 2, 120);
      return [id, 4 + Math.pow(stamina / 100, 2.2) * 150 * rng.float(0.85, 1.15)];
    }));
    const pt = pairs.map(p => ({ pair: p, t: Math.min(...p.map(i => ind[i])), faller: p.reduce((a, b) => ind[a] < ind[b] ? a : b) }));
    pt.sort((a, b) => b.t - a.t);
    const top = pt[0].pair;
    const winner = opts.pairWinner ? opts.pairWinner(top[0], top[1]) : top[0];
    res.pairResults = pt.map(x => ({ pair: x.pair, display: x === pt[0] ? `Last pair standing (${fmtMinutes(x.t)})` : `${name(x.faller)} fell at ${fmtMinutes(x.t)}` }));
    res.ranking = [winner, top.find(i => i !== winner), ...pt.slice(1).flatMap(x => x.pair)];
    res.rows = res.ranking.map(id => ({ id, display: '' }));
    res.pairDecision = { winner, partner: top.find(i => i !== winner) };
  } else if (comp.format === 'trivia') {
    const qs = opts.questions || [];
    const pCorrect = id => clamp(0.5 + (perf[id] - 50) / 70 + rng.normal(0, 0.05), 0.2, 0.96);
    if (comp.scored) {
      const n = Math.min(qs.length, 10);
      const score = Object.fromEntries(players.map(id => [id, 0]));
      for (let i = 0; i < n; i++) {
        const wrong = [];
        for (const id of players) { if (rng.chance(pCorrect(id))) score[id]++; else wrong.push(id); }
        res.rounds.push({ q: qs[i], wrong });
      }
      const timed = players.map(id => ({ id, s: score[id], t: Math.round(120 - perf[id] * 0.6 + rng.normal(0, 12)) }));
      timed.sort((a, b) => b.s - a.s || a.t - b.t);
      res.ranking = timed.map(x => x.id);
      res.rows = timed.map(x => ({ id: x.id, display: `${x.s}/${n} correct (${Math.max(20, x.t)}s)` }));
    } else {
      let alive = players.slice(); const out = []; let qi = 0;
      while (alive.length > 1 && qi < qs.length) {
        const q = qs[qi++];
        const wrong = alive.filter(id => !rng.chance(pCorrect(id)));
        if (wrong.length === alive.length) { res.rounds.push({ q, wrong, everyoneWrong: true }); continue; }
        res.rounds.push({ q, wrong });
        alive = alive.filter(id => !wrong.includes(id));
        out.unshift(...rng.shuffle(wrong));
      }
      if (alive.length > 1) { // tiebreaker: closest numeric guess
        const tb = alive.map(id => ({ id, v: perf[id] + rng.normal(0, sigma(state)) })).sort((a, b) => b.v - a.v);
        res.notes.push({ type: 'tiebreaker', ids: alive.slice() });
        out.unshift(...tb.slice(1).map(x => x.id));
        alive = [tb[0].id];
      }
      res.ranking = [alive[0], ...out];
      res.rows = res.ranking.map((id, i) => ({ id, display: i === 0 ? 'Last one standing' : `Out in round ${res.rounds.findIndex(r => !r.everyoneWrong && r.wrong.includes(id)) + 1 || 'tiebreaker'}` }));
    }
  }
  res.winner = res.ranking[0];
  return res;
}
