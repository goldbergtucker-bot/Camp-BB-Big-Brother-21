// Houseguest decision-making. Every decision is made from the individual's own view:
// their feelings (affinity/trust), alliance commitments, grudges, debts, perceived threats,
// and personality-derived weights. Perception noise shrinks as Strategic rises.
import { clamp } from '../core/util.js';
import { PROTECT_WEIGHT, getRel } from '../social/relationships.js';
import { allianceBond } from '../social/alliances.js';
import { believesTargeted } from '../social/knowledge.js';
import { bondProtect } from '../social/bonds.js';
import { conflictWeight } from '../social/conflicts.js';
import { choosePawn } from './motives.js';
import { caseAgainst, caseWeight, priorityOf } from './case.js';

export const activeIds = (s) => Object.keys(s.hg).filter(id => s.hg[id].status === 'active');
const P = (s, id) => s.memory[id].params;
const has = (s, id, t) => s.cast[id].traits.includes(t);

export function threatOf(s, t) {
  const hg = s.cast[t], rec = s.hg[t].record;
  const wins = rec.hoh.length + rec.pov.length * 0.85 + rec.other.length * 0.4 + rec.whack.length * 0.3;
  const avgComp = (hg.comp.physical + hg.comp.endurance + hg.comp.mental + hg.comp.skill) / 4;
  const compT = clamp(wins / 4, 0, 1) * 0.6 + (avgComp / 100) * 0.4;
  const act = activeIds(s);
  const allies = act.filter(x => x !== t && getRel(s, x, t).aff > 45).length;
  const socialT = ((hg.social.social + hg.social.likability) / 200) * 0.5 + clamp(allies / Math.max(2, act.length * 0.4), 0, 1) * 0.5;
  return { comp: compT, social: socialT, total: 0.5 * compT + 0.5 * socialT };
}

export function protectOf(s, v, t) {
  const r = getRel(s, v, t);
  const typeW = PROTECT_WEIGHT[r.type] || 0;
  const bond = allianceBond(s, v, t);
  const shared = s.alliances.filter(al => al.active && al.members.includes(v) && al.members.includes(t));
  const allianceFloor = shared.reduce((best, al) => Math.max(best, ((al.loyalty?.[v] ?? 50) / 100) * (al.type === 'final2' ? 0.72 : al.type === 'strategic' ? 0.52 : 0.28)), 0);
  const affW = r.aff > 55 ? (r.aff - 55) / 120 : 0;
  const debt = (s.memory[v].debts[t] || 0) / 160;
  // Different kinds of closeness protect differently; a recent betrayal undercuts it.
  return (Math.max(typeW, bond, allianceFloor) + affW) * P(s, v).loyalty + debt + bondProtect(s, v, t) * (0.6 + P(s, v).loyalty * 0.4);
}

// Higher = v wants t out more.
export function targetScore(s, rng, v, t, opts = {}) {
  const p = P(s, v);
  const r = getRel(s, v, t);
  const back = getRel(s, t, v);
  const th = threatOf(s, t);
  const n = activeIds(s).length;
  const grudge = (s.memory[v].grudges[t] || 0) / 100;
  // v's read on how t feels about them — noisy unless v is perceptive.
  const believed = s.facts ? believesTargeted(s, v, t) : 0;   // learned through conversations
  const perceivedHostility = Math.max(believed, clamp((-back.aff / 100) + rng.normal(0, p.noise) + (has(s, v, 'paranoid') ? 0.12 : 0), -1, 1));
  const pitched = (s.memory[v].pitches?.[t] || 0) / 100 * (0.5 + p.conformity);   // others lobbying v
  // Each houseguest's own priority changes what counts as a threat.
  const pri = s.cast[v] ? priorityOf(s, v) : 'loyalty';
  const threatMul = pri === 'compThreats' ? 1.35 : pri === 'shields' && n > 9 ? 0.45 : pri === 'jury' && n <= 9 ? 1.3 : 1;
  const sharedAlliance = s.alliances.filter(al => al.active && al.members.includes(v) && al.members.includes(t));
  const allianceCommitment = sharedAlliance.reduce((best, al) => Math.max(best, (al.loyalty?.[v] ?? 50) / 100), 0);
  let score = p.wPersonal * (-r.aff / 100)
    + p.wThreat * (pri === 'compThreats' ? th.comp * 0.7 + th.total * 0.3 : th.total) * (n <= 8 ? 1.3 : 1) * threatMul
    + (s.hist && !opts.noCase ? caseWeight(s, v, t) * 0.7 : 0)
    + p.wGrudge * grudge
    + p.wDanger * Math.max(0, perceivedHostility)
    - protectOf(s, v, t)
    + (1 - r.trust / 100) * 0.15
    + pitched
    + (s.conflicts ? conflictWeight(s, v, t) : 0)
    // Alliance membership is a real strategic commitment, not a small affinity bonus.
    // A concrete grievance can still outweigh it; absent that, outsiders are preferred.
    - (sharedAlliance.length ? allianceCommitment * (pri === 'loyalty' ? 0.95 : 0.62) : 0);
  if (n <= 7) { // jury threat: likable, social players win juries
    const juryT = (s.cast[t].social.likability + s.cast[t].social.social) / 200;
    score += p.wThreat * juryT * 0.35;
  }
  if (!opts.noNoise) score += rng.normal(0, p.noise * 0.6);
  return score;
}

export function rankTargets(s, rng, v, candidates) {
  return candidates.map(t => ({ id: t, score: targetScore(s, rng, v, t) })).sort((a, b) => b.score - a.score);
}

// Why v wants t out — the same grounded reason everywhere (see case.js). A predicate: "Jake ___".
export function reasonFor(s, v, t) {
  const c = caseAgainst(s, v, t)[0];
  return c ? c.pred : `has no particular reason, just numbers`;
}

// HOH nominations (count = how many the HOH names; 1 in Prank Week).
export function chooseNominees(s, rng, hoh, eligible, count) {
  const ws = s.weekState;
  // The HOH's deliberation (deliberation.js) decides the target and whether to backdoor; without
  // one (Nightmare re-nominations, Prank Week), the HOH decides on the spot from the same evidence.
  const d = ws?.deliberation && ws.deliberation.hoh === hoh && ws.deliberation.week === s.weekIndex ? ws.deliberation : null;
  let ranked = rankTargets(s, rng, hoh, eligible);
  if (d && eligible.includes(d.lean)) ranked = [ranked.find(x => x.id === d.lean), ...ranked.filter(x => x.id !== d.lean)];
  const top = ranked[0];
  const why = (id) => caseAgainst(s, hoh, id)[0] || null;
  let noms, plan;
  if (d?.backdoor && count === 2 && eligible.includes(d.backdoor.target) && d.backdoor.target === top.id) {
    // Pawns: people the HOH trusts and the house will keep, never the target's protectors if avoidable.
    // Pawns: never the people who would save the target with the Veto, if it can be helped.
    const savers = new Set(eligible.filter(x => x !== top.id && protectOf(s, x, top.id) > 0.45));
    const safe = ranked.slice(1).filter(x => !savers.has(x.id));
    const base = safe.length >= 2 ? safe : ranked.slice(1);
    const pool = base.map(x => x.id).reverse();
    const pawn1 = choosePawn(s, rng, hoh, base, top.id) || pool[0];
    const pawn2 = choosePawn(s, rng, hoh, base.filter(x => x.id !== pawn1), top.id) || pool.find(x => x !== pawn1);
    noms = [pawn1, pawn2];
    plan = { target: top.id, backdoor: true, reason: why(top.id)?.pred, motive: why(top.id), backdoorWhy: d.backdoor.why.map(w => w.t), support: d.backdoor.support };
  } else {
    noms = ranked.slice(0, count).map(x => x.id);
    if (count === 2 && rng.chance(0.25 + s.cast[hoh].social.strategic / 200)) {
      const pawn = choosePawn(s, rng, hoh, ranked, noms[0]);
      if (pawn) { noms = [noms[0], pawn]; plan = { target: noms[0], backdoor: false, pawn, reason: why(noms[0])?.pred, motive: why(noms[0]) }; }
    }
    plan ||= { target: noms[0], backdoor: false, reason: why(noms[0])?.pred, motive: why(noms[0]) };
  }
  if (d) { plan.changed = d.changed; plan.consults = d.consults.map(c => ({ ally: c.ally, response: c.response })); plan.backdoorConsidered = d.backdoorConsidered?.rejected || null; }
  plan.reason ||= 'has no particular reason, just numbers';
  return { noms, plan };
}

export function chooseReplacement(s, rng, chooser, eligible, plan) {
  if (plan?.target && eligible.includes(plan.target)) return plan.target;
  return rankTargets(s, rng, chooser, eligible)[0].id;
}

export function replacementEligible(s, ws, savedId) {
  const immune = new Set(ws.immune || []);
  return activeIds(s).filter(id => id !== ws.hoh && id !== ws.vetoHolder && !ws.nominees.includes(id) && id !== savedId && !immune.has(id));
}

// Power of Veto decision. Returns { use, on, reason }.
export function vetoDecision(s, rng, holder, ws, diamond = false) {
  const noms = ws.nominees;
  if (noms.includes(holder)) return { use: true, on: holder, reason: 'saves themself' };
  const p = P(s, holder);
  if (holder === ws.hoh) {
    // The HOH can change their mind: if someone else has become the bigger problem since the
    // ceremony (or the target's friends got to them), the backdoor is called off.
    const nowTop = rankTargets(s, rng, holder, replacementEligible(s, ws, null))[0];
    if (ws.plan?.backdoor && nowTop && nowTop.id !== ws.plan.target && nowTop.score - targetScore(s, rng, holder, ws.plan.target) > 0.25 && replacementEligible(s, ws, null).includes(ws.plan.target)) {
      ws.plan.changedAtVeto = nowTop.id;
      const why = caseAgainst(s, holder, nowTop.id)[0];
      const was = ws.plan.target;
      // The HOH still pulls a pawn down — but the replacement is the new target.
      ws.plan.target = nowTop.id; ws.plan.changedFrom = was; ws.plan.changedAtVeto = null;
      const pawn = noms.slice().sort((a, b) => targetScore(s, rng, holder, a) - targetScore(s, rng, holder, b))[0];
      return { use: true, on: pawn, reason: `changes the plan at the last minute: backdoors ${s.cast[nowTop.id].nickname} instead of ${s.cast[was].nickname}${why ? ` (${s.cast[holder].nickname} ${why.pred})` : ''}`, changedMind: true };
    }
    if (ws.plan?.backdoor && !ws.plan.changedAtVeto && replacementEligible(s, ws, null).includes(ws.plan.target)) {
      const pawn = noms.slice().sort((a, b) => targetScore(s, rng, holder, a) - targetScore(s, rng, holder, b))[0];
      return { use: true, on: pawn, reason: 'pulls a pawn down to backdoor their real target' };
    }
    return { use: false, reason: 'is happy with their own nominations' };
  }
  // An ally who is in on the HOH's backdoor (and wants the target gone too) pulls a pawn down.
  if (ws.plan?.backdoor && ws.plan.target && s.hg[ws.plan.target]?.status === 'active' && s.facts?.some(f => !f.retired && f.kind === 'hohPlan' && f.holder === ws.hoh && f.week === s.weekIndex && f.knownBy?.[holder])
    && getRel(s, holder, ws.hoh).trust > 50 && protectOf(s, holder, ws.plan.target) < 0.35 && replacementEligible(s, ws, null).includes(ws.plan.target)) {
    const pawn = noms.slice().sort((a, b) => (getRel(s, holder, b).aff - getRel(s, holder, a).aff))[0];
    return { use: true, on: pawn, reason: `pulls ${s.cast[pawn].nickname} off the block so ${s.cast[ws.hoh].nickname} can backdoor ${s.cast[ws.plan.target].nickname}` };
  }
  const knowsPlan = ws.plan?.backdoor && s.facts?.some(f => !f.retired && f.kind === 'hohPlan' && f.holder === ws.hoh && f.week === s.weekIndex && f.knownBy?.[holder]);
  const values = noms.map(n => ({ id: n, v: -targetScore(s, rng, holder, n) + protectOf(s, holder, n) * 0.5 }));
  values.sort((a, b) => b.v - a.v);
  const best = values[0];
  const replEligible = replacementEligible(s, ws, best.id);
  if (diamond && replEligible.length) {
    const myTop = rankTargets(s, rng, holder, replEligible)[0];
    const lowestNomTarget = noms.slice().sort((a, b) => targetScore(s, rng, holder, a) - targetScore(s, rng, holder, b))[0];
    if (myTop.score - targetScore(s, rng, holder, lowestNomTarget) > 0.2)
      return { use: true, on: lowestNomTarget, reason: 'uses the Diamond Veto to name their own replacement' };
  }
  if (best.v < 0.12) return { use: false, reason: knowsPlan ? `knew about ${s.cast[ws.hoh].nickname}'s backdoor plan and refused to be the one to pull it off${protectOf(s, holder, ws.plan.target) >= 0.35 ? ` — ${s.cast[holder].nickname} is close with ${s.cast[ws.plan.target].nickname}` : ''}` : 'has no reason to change the nominations' };
  // Who would the HOH likely put up? (holder's guess)
  let risk = 0;
  if (!diamond && replEligible.length) {
    const guess = replEligible.map(id => ({ id, g: -getRel(s, ws.hoh, id).aff / 100 + threatOf(s, id).total * 0.5 + rng.normal(0, p.noise) })).sort((a, b) => b.g - a.g)[0];
    risk = protectOf(s, holder, guess.id) * 0.8;
  }
  const hohCost = (1 - p.boldness) * 0.15 * (ws.plan?.target === best.id ? 1 : 0.4);
  if (best.v - risk - hohCost > 0.08) return { use: true, on: best.id, reason: `saves ${s.cast[best.id].nickname}` };
  return { use: false, reason: 'decides not to risk shaking things up' };
}

export function chooseEvictionVote(s, rng, voter, nominees, ws, prefs) {
  const p = P(s, voter);
  const scores = nominees.map(n => {
    let sc = targetScore(s, rng, voter, n);
    // Campaigning: a likable, social nominee softens voters who already like them.
    const camp = (s.cast[n].social.social + s.cast[n].social.likability) / 200 * (getRel(s, voter, n).aff > 0 ? 0.18 : 0.06);
    sc -= camp;
    // Fear / loyalty to the HOH: following the HOH's target.
    if (ws.plan?.target === n && getRel(s, voter, ws.hoh).aff > 25) sc += 0.12 + p.conformity * 0.1;
    // House consensus pressure.
    if (prefs) sc += p.conformity * (prefs[n] || 0) * 0.6;
    // Campaigning from the Live Feeds, and promises made in conversation.
    sc -= (s.memory[voter].campaign?.[n] || 0) / 100;
    if (s.facts?.some(f => !f.retired && f.truth && f.kind === 'promise' && f.holder === voter && f.target === n && f.what === 'their vote')) sc -= 0.35 * p.loyalty;
    return { id: n, sc };
  });
  scores.sort((a, b) => b.sc - a.sc);
  return scores[0].id;
}

export function tieBreak(s, rng, hoh, tied) {
  return rankTargets(s, rng, hoh, tied)[0].id;
}

// --- Jury -------------------------------------------------------------------
export function respectFor(s, f) {
  const rec = s.hg[f].record, so = s.cast[f].social;
  return clamp(rec.hoh.length * 0.1 + rec.pov.length * 0.08 + rec.other.length * 0.03 + rec.survivedBlock * 0.05 + so.strategic / 100 * 0.25 + so.social / 100 * 0.2, 0, 1.2);
}

export function juryValue(s, juror, f) {
  const p = P(s, juror);
  const r = getRel(s, juror, f);
  const grudge = (s.memory[juror].grudges[f] || 0) / 100;
  return (r.aff / 100) * (0.45 + p.bitterness * 0.4) - grudge * p.bitterness * 1.1 + respectFor(s, f) * (1.1 - p.bitterness * 0.5);
}

export function juryVote(s, rng, juror, finalists) {
  const vals = finalists.map(f => ({ id: f, v: juryValue(s, juror, f) + rng.normal(0, 0.12) + (s.cast[f].social.social - 50) / 600 }));
  vals.sort((a, b) => b.v - a.v);
  return vals[0].id;
}

export function finalHohChoice(s, rng, fhoh, others) {
  const p = P(s, fhoh);
  const jurors = s.juryOrder;
  const opts = others.map(c => {
    let wins = 0;
    for (const j of jurors) if (juryValue(s, j, fhoh) + rng.normal(0, p.noise) > juryValue(s, j, c)) wins++;
    const winProb = jurors.length ? wins / jurors.length : 0.5;
    const util = winProb * (0.6 + s.cast[fhoh].social.strategic / 200) + protectOf(s, fhoh, c) * 0.6 + getRel(s, fhoh, c).aff / 300;
    return { id: c, util, winProb };
  }).sort((a, b) => b.util - a.util);
  return { take: opts[0].id, evict: opts[1].id, predicted: opts[0].winProb };
}

// --- BB21 specific decisions ---------------------------------------------------
export function wantsCampDirector(s, rng, id) {
  let pr = 0.12;
  if (has(s, id, 'confident')) pr += 0.18;
  if (has(s, id, 'competitive')) pr += 0.08;
  if (has(s, id, 'strategic') || has(s, id, 'superfan')) pr += 0.1;
  if (has(s, id, 'shy') || has(s, id, 'introverted')) pr -= 0.08;
  return rng.chance(clamp(pr, 0.03, 0.6));
}

export function voteCampDirector(s, rng, voter, candidates) {
  const pool = candidates.filter(c => c !== voter);
  return rng.weighted(pool, c => Math.max(0.05, 1 + getRel(s, voter, c).aff / 40 + (s.cast[c].social.likability - 50) / 60 + (s.cast[c].traits.includes('charismatic') ? 0.5 : 0)));
}

export function chooseBanished(s, rng, director, eligible, count, otherVolunteers) {
  const ranked = eligible.map(id => ({
    id, sc: targetScore(s, rng, director, id) + (otherVolunteers.includes(id) ? 0.25 * P(s, director).wThreat * 2 : 0),
  })).sort((a, b) => b.sc - a.sc);
  return ranked.slice(0, count).map(x => x.id);
}

export function colorWarsPairs(s, rng, director, players) {
  const pool = rng.shuffle(players);
  const pairs = [];
  // The director pairs their closest ally with the strongest endurance player available.
  const ally = pool.slice().sort((a, b) => getRel(s, director, b).aff - getRel(s, director, a).aff)[0];
  if (ally && pool.length > 1) {
    const rest = pool.filter(x => x !== ally).sort((a, b) => s.cast[b].comp.endurance - s.cast[a].comp.endurance);
    pairs.push([ally, rest[0]]);
  }
  const used = new Set(pairs.flat());
  const remaining = pool.filter(x => !used.has(x));
  for (let i = 0; i + 1 < remaining.length; i += 2) pairs.push([remaining[i], remaining[i + 1]]);
  return pairs;
}

export function pairWinner(s, rng, a, b) {
  const want = id => P(s, id).drive + s.cast[id].social.strategic / 200 + rng.normal(0, 0.15);
  // A loyal, friendly partner may simply hand it over.
  if (getRel(s, a, b).aff > 60 && P(s, a).drive < 0.5) return b;
  if (getRel(s, b, a).aff > 60 && P(s, b).drive < 0.5) return a;
  return want(a) >= want(b) ? a : b;
}

export function enduranceDeal(s, rng, a, b, compKind, ws) {
  const mutual = Math.min(getRel(s, a, b).aff, getRel(s, b, a).aff);
  if (mutual < 50 || !rng.chance(0.55)) return null;
  // Whoever is less driven, or owes the other, drops.
  const da = P(s, a).drive - (s.memory[a].debts[b] || 0) / 200;
  const db = P(s, b).drive - (s.memory[b].debts[a] || 0) / 200;
  return da < db ? a : b;
}

export function whacktivityPreference(s, rng, id, signups) {
  const prefs = { nightmare: 1, chaos: 1, panic: 1 };
  if (has(s, id, 'competitive') || has(s, id, 'confident')) prefs.nightmare += 0.8;
  if (has(s, id, 'strategic') || has(s, id, 'superfan')) prefs.panic += 0.7;
  if (has(s, id, 'paranoid')) prefs.nightmare += 0.5;
  if (has(s, id, 'lazy')) prefs.chaos += 0.4;
  for (const cat of Object.keys(prefs)) {
    const friends = signups[cat].filter(o => getRel(s, id, o).aff > 50).length;
    prefs[cat] += friends * 0.35 + rng.float(0, 0.6);
  }
  const reason = cat => cat === 'nightmare' ? 'wants a power as soon as possible'
    : cat === 'panic' ? 'would rather wait and see what the last power is' : 'likes the odds in the middle week';
  return { order: Object.keys(prefs).sort((a, b) => prefs[b] - prefs[a]), reason };
}

export function chooseHaveNots(s, rng, hoh, eligible, min, max) {
  const count = rng.int(min, max);
  const volunteers = eligible.filter(id => getRel(s, id, hoh).aff > 30 && (has(s, id, 'friendly') || has(s, id, 'loyal') || s.cast[id].social.temperament > 65) && rng.chance(0.45));
  const picks = volunteers.slice(0, count);
  const rest = rankTargets(s, rng, hoh, eligible.filter(x => !picks.includes(x)));
  while (picks.length < count && rest.length) picks.push(rest.shift().id);
  return { picks, volunteers: picks.filter(p => volunteers.includes(p)) };
}

export function nightmareDecision(s, rng, holder, ws) {
  if (ws.nominees.includes(holder)) return { use: true, reason: 'is on the block and wakes the house up' };
  const saved = ws.nominees.map(n => protectOf(s, holder, n)).reduce((a, b) => Math.max(a, b), 0);
  const hohLikesHolder = getRel(s, ws.hoh, holder).aff;
  const risk = hohLikesHolder < 0 ? 0.3 : 0.05;
  if (saved - risk > 0.45 && rng.chance(0.65)) return { use: true, reason: 'blows up the nominations to save an ally' };
  return { use: false };
}

export function chaosDecision(s, rng, holder, ws, drawn) {
  const priority = ws.nominees.includes(holder) ? holder : ws.nominees.find(n => protectOf(s, holder, n) > 0.45);
  if (!priority) return { use: false };
  const friendly = drawn.filter(d => d === holder || d === priority || protectOf(s, d, priority) > 0.3).length;
  if (friendly === 0 && rng.chance(0.7)) return { use: true, reason: 'hates the draw and forces a redraw' };
  return { use: false };
}

export function panicDecision(s, rng, holder, ws, normalDecision, diamondDecision) {
  if (!diamondDecision.use) return { use: false };
  if (ws.vetoHolder === holder) return { use: true, reason: 'won the Veto themself and turns it Diamond' };
  // Does the panic holder prefer the veto holder choosing the replacement over the HOH?
  const trustVH = protectOf(s, holder, ws.vetoHolder) + getRel(s, holder, ws.vetoHolder).aff / 200;
  const fearHoh = -getRel(s, holder, ws.hoh).aff / 150 + (getRel(s, ws.hoh, holder).aff < 0 ? 0.2 : 0);
  if (trustVH + fearHoh > 0.45 && rng.chance(0.7)) return { use: true, reason: 'secretly hands the replacement decision to the Veto holder' };
  return { use: false };
}

export function pranksterNomination(s, rng, prankster, eligible) {
  return rankTargets(s, rng, prankster, eligible)[0].id;
}
