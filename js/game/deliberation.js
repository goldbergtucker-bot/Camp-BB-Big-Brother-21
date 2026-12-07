// How an HOH arrives at nominations — before the ceremony, in the open record.
//
// Right after winning, the HOH ranks the house from their own case against each person
// (case.js), leans toward a target, and decides whether the situation calls for a backdoor. A
// backdoor is only considered when there is a concrete reason for it (the target could win the
// Veto, has people who would use it on them, or is close to the HOH's own allies so a direct
// nomination would blow up the group) AND the HOH has at least one trusted ally to execute it
// with. Then the HOH talks it over with allies: each answers from their own position — they
// agree for their own reasons, push back because they're close to the target, or nod along while
// planning to tip the target off. An objection from someone the HOH trusts can change the target.
// The Live Feeds show these conversations; nominations use the result.
import { getRel } from '../social/relationships.js';
import { bond } from '../social/bonds.js';
import { addFact, learn } from '../social/knowledge.js';
import { caseAgainst, compResults, priorityOf } from './case.js';
import { rankTargets, protectOf, targetScore, activeIds } from './minds.js';
import { setPlan, consultPlan, logEvent } from '../social/history.js';

const n = (s, id) => s.cast[id]?.nickname || '?';

export function deliberate(s, rng, hoh, eligible, count = 2) {
  const ws = s.weekState, day = ws.day;
  const ranked = rankTargets(s, rng, hoh, eligible);
  if (!ranked.length) return null;
  const options = ranked.slice(0, 3).map(r => ({ id: r.id, score: r.score, reason: caseAgainst(s, hoh, r.id, day)[0] || null }));
  const lean = options[0];
  const allies = activeIds(s).filter(x => x !== hoh && getRel(s, hoh, x).trust > 52 && getRel(s, x, hoh).aff > 25)
    .sort((a, b) => (getRel(s, hoh, b).trust + bond(s, hoh, b).strategic) - (getRel(s, hoh, a).trust + bond(s, hoh, a).strategic));
  const d = { day, hoh, week: s.weekIndex, options, lean: lean.id, initialLean: lean.id, backdoor: null, consults: [], changed: null };

  // Is a backdoor worth it this week?
  const allPlay = activeIds(s).length <= s.config.vetoPlayers;
  if (count === 2 && !allPlay && eligible.length >= 4) {
    const T = lean.id, why = [];
    const comps = compResults(s, T);
    const vetoWins = comps.filter(r => r.won && /Veto/i.test(r.label));
    const anyWins = comps.filter(r => r.won);
    const vetoSkill = (s.cast[T].comp.mental + s.cast[T].comp.physical + s.cast[T].comp.skill) / 3;
    if (vetoWins.length) why.push({ k: 'vetoRisk', t: `${n(s, T)} already won ${vetoWins[vetoWins.length - 1].label}; nominate ${n(s, T)} and ${n(s, T)} could just win the Veto again` });
    else if (anyWins.length && vetoSkill >= 60) why.push({ k: 'vetoRisk', t: `${n(s, T)} won ${anyWins[anyWins.length - 1].label} and could easily win the Veto` });
    const savers = activeIds(s).filter(x => x !== T && x !== hoh && protectOf(s, x, T) > 0.45);
    if (savers.length >= 2) why.push({ k: 'protected', t: `if ${n(s, T)} goes up, ${n(s, savers[0])} or ${n(s, savers[1])} would use the Veto on ${n(s, T)}` });
    const shared = allies.filter(a => getRel(s, a, T).aff > 40);
    if (shared.length) why.push({ k: 'conceal', t: `${n(s, shared[0])} is close with ${n(s, T)}, so putting ${n(s, T)} up openly would cause a fight inside the group` });
    const support = allies.filter(a => protectOf(s, a, T) < 0.35 && getRel(s, a, T).aff <= 40);
    const bold = s.memory[hoh].params.boldness;
    const strategic = s.cast[hoh].social.strategic / 100;
    // Most weeks are straightforward. A backdoor needs a reason, help, and a bold, strategic HOH.
    const lastWasBackdoor = s.pages.some(p => p.type === 'nominations' && p.week === s.weekIndex - 1 && p.data?.plan?.backdoor);
    const chance = strategic < 0.5 ? 0 : 0.06 + bold * 0.22 + (strategic - 0.5) * 0.5 + (why.length - 1) * 0.1 - (lastWasBackdoor ? 0.1 : 0) - (s.weekIndex === 1 ? 0.08 : 0);
    if (why.length && support.length && rng.chance(Math.max(0, chance))) {
      d.backdoor = { target: T, why, support: support.slice(0, 2) };
    } else if (why.length && strategic >= 0.6 && rng.chance(0.45)) d.backdoorConsidered = { target: T, why, rejected: !support.length ? 'nobody I trust to help pull it off' : 'too risky — if it fails, everybody knows it was me' };
  }

  // Talking it over: up to three trusted allies, most trusted first.
  for (const a of allies.filter(x => x !== d.lean).slice(0, 3)) {
    const target = d.lean;
    if (a === target) continue;
    const myCase = caseAgainst(s, a, target, day).find(x => !['persuaded', 'alliancePressure', 'numbers'].includes(x.kind)) || null;
    const protects = protectOf(s, a, target);
    const deceptive = s.cast[a].social.deception > 62;
    let response, alt = null;
    if (protects > 0.4 && !deceptive) {
      response = 'oppose';
      const pool = eligible.filter(x => x !== target && x !== a);
      const altId = rankTargets(s, rng, a, pool)[0]?.id;
      if (altId) alt = { id: altId, reason: caseAgainst(s, a, altId, day)[0] || null };
    } else if (protects > 0.4 && deceptive) response = 'fake';
    else if (targetScore(s, rng, a, target, { noNoise: true }) > 0.05) response = 'agree';
    else response = 'unsure';
    const c = { ally: a, target, response, allyReason: myCase, alt, backdoorTalk: !!d.backdoor, bond: protects };
    if (d.backdoor) {
      // The ally weighs the risks out loud.
      c.risk = d.backdoor.why.some(w => w.k === 'vetoRisk') ? 'veto' : savers(s, hoh, target).length ? 'savers' : 'blowback';
    }
    d.consults.push(c);
    // Anyone in the room for this conversation now knows the plan.
    const f = (s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.holder === hoh && f.week === s.weekIndex && f.draft) || addFact(s, { kind: 'hohPlan', holder: hoh, target, backdoor: !!d.backdoor, draft: true }));
    learn(s, f, hoh, 'self'); learn(s, f, a, hoh, day);
    // A trusted objection can change the HOH's mind.
    if (response === 'oppose' && alt && !d.changed) {
      const trust = getRel(s, hoh, a).trust, pri = priorityOf(s, hoh);
      const sway = (trust - 55) / 60 + (pri === 'loyalty' || pri === 'partner' ? 0.25 : 0) + (pri === 'selfPreservation' ? 0.2 : 0) - (pri === 'grudges' && options[0].reason?.cat === 'personal' ? 0.4 : 0);
      if (rng.chance(Math.max(0.05, Math.min(0.7, sway)))) {
        d.changed = { from: target, to: alt.id, by: a, day };
        d.lean = alt.id;
        if (d.backdoor) d.backdoor = null;
      }
    }
  }
  // The plan record (one per HOH): what started it, who was consulted, whether it changed.
  const startReason = options[0].reason;
  setPlan(s, hoh, d.initialLean, startReason, day, 'own');
  for (const c of d.consults) consultPlan(s, hoh, c.ally, c.response, day, c.response === 'oppose' && c.alt ? `wanted ${n(s, c.alt.id)} instead` : c.allyReason ? `${n(s, c.ally)}'s own reason: ${c.allyReason.pred}` : null);
  if (d.changed) setPlan(s, hoh, d.changed.to, d.consults.find(c => c.ally === d.changed.by)?.alt?.reason || caseAgainst(s, hoh, d.changed.to, day)[0], day, d.changed.by);
  logEvent(s, { day, kind: 'hohDeliberation', actor: hoh, who: [hoh, ...d.consults.map(c => c.ally)], tone: 'game', text: `${n(s, hoh)} talked through nominations with ${d.consults.map(c => n(s, c.ally)).join(', ') || 'nobody'}`, data: { lean: d.lean, backdoor: !!d.backdoor } });
  ws.deliberation = d;
  return d;
}

function savers(s, hoh, T) { return activeIds(s).filter(x => x !== T && x !== hoh && protectOf(s, x, T) > 0.45); }
