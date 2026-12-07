// The week's decision, as the feeds see it develop.
//
//  HOH night      — the HOH talks nominations through with trusted allies, one at a time. Each
//                   ally answers from their own position (agree for their own reason, push back
//                   with a real memory of the target and a different name, or nod and lie).
//                   A backdoor gets its risks argued out loud. A fake "yes" can leak that night.
//  Veto picks     — for a backdoor: did the target get picked to play?
//  Veto comp      — for a backdoor: the plan is on, dead, or depends on someone else.
//  Veto meeting   — handled by the engine; the target and the pawns react.
import { getRel } from './relationships.js';
import { bond } from './bonds.js';
import { addFact, learn } from './knowledge.js';
import { raiseConflict } from './conflicts.js';
import { caseAgainst, sayCase, voicedReason } from '../game/case.js';
import { bestMemory, memoryOf, logEvent, closePlans, currentPlan } from './history.js';
import { say } from '../narrative/voice.js';
import { seen, note } from './ledger.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const PRON = { M: ['him', 'his', 'he'], F: ['her', 'her', 'she'], NB: ['them', 'their', 'they'] };
const pr = (s, id, i) => (PRON[s.cast[id]?.gender] || PRON.NB)[i];

export function planBeats(s, ctx, rng) {
  const out = [];
  const ws = s.weekState || {};
  const L = (id, t, o = {}) => ({ sp: id, t: say(s, rng, id, t, { bare: true, ...o }) });
  const A = (t) => ({ sp: null, t });
  const d = ws.deliberation;
  if (d && d.day === ctx.day && d.week === s.weekIndex && !seen(s, `delib:${d.week}`, ctx.day, 99)) {
    note(s, `delib:${d.week}`, ctx.day);
    const H = n(s, d.hoh);
    d.consults.forEach((c, i) => {
      const T = n(s, c.target), Al = n(s, c.ally);
      const hr = d.options.find(o => o.id === c.target)?.reason || caseAgainst(s, d.hoh, c.target, ctx.day)[0];
      const lines = [A(i === 0 ? `${H} brings ${Al} up to the HOH room and shuts the door.` : `Later, ${Al} knocks on the HOH door. ${H} waves ${pr(s, c.ally, 0)} in.`),
        L(d.hoh, [`Okay. I need to talk this through with somebody I trust.`, `I've been going back and forth since I got the key. Tell me if I'm crazy.`, `You're the last person I'm running this by, so be honest.`][i] || `Be honest with me.`),
        hr && hr.kind !== 'numbers' && i < 2 ? (() => { const vr = voicedReason(s, rng, d.hoh, hr, i === 0 ? `I keep landing on ${T}. ` : `It's ${T}. `); return { sp: d.hoh, t: vr.t, alts: vr.alts, ess: true }; })() : L(d.hoh, i === 0 ? `I keep landing on ${T}.` : `${T}. You know why.`)];
      if (c.backdoorTalk && d.backdoor) {
        const w = d.backdoor.why[Math.min(i, d.backdoor.why.length - 1)];
        if (i === 0) lines.push(L(d.hoh, `But I don't think I can just put ${T} up. ${cap(w.t)}.`), L(c.ally, `So you want to backdoor ${pr(s, c.target, 0)}.`));
        else if (i === 1) lines.push(L(d.hoh, `And not on the block at first. ${cap(w.t)}. Pawns first, then ${T} at the Veto meeting.`));
        else lines.push(L(d.hoh, `Same plan I've told the others: two pawns, then ${T} goes up at the Veto meeting.`));
        const risks = { veto: [`If ${T} gets picked to play Veto, the whole thing is dead.`, `What happens when ${T} draws a Veto chip? Because ${T} will.`], savers: [`Then everything rides on who plays Veto. If the wrong person wins, ${T} walks.`, `${T} has people who'd use the Veto on ${pr(s, c.target, 0)}. You can't control the draw.`], blowback: [`If it fails, everybody knows it was you. You get that, right?`, `If this blows up, the whole house finds out who planned it.`] };
        lines.push(L(c.ally, (risks[c.risk] || risks.blowback)[i % 2]));
        if (i === 0) lines.push(L(d.hoh, `I know. That's why the pawns have to be people who'll stay calm.`));
      }
      let summary;
      if (c.response === 'agree') {
        if (c.allyReason && hr && c.allyReason.kind === hr.kind) lines.push(L(c.ally, [`You don't have to sell me. I've been watching the same thing.`, `Same read. I got there on my own.`, `I was going to bring that up if you didn't.`][i % 3]));
        else if (c.allyReason && d.consults.slice(0, i).some(p => p.allyReason?.kind === c.allyReason.kind)) lines.push(L(c.ally, `I'm with ${n(s, d.consults[0].ally)} on this one.`));
        else if (c.allyReason) { const vr = voicedReason(s, rng, c.ally, c.allyReason, ['Honestly, I\'m there already. ', 'You don\'t have to sell me. ', 'I\'ve been thinking the same thing. '][i % 3]); lines.push({ sp: c.ally, t: vr.t, alts: vr.alts, ess: true }); }
        lines.push(L(c.ally, rng.pick([`Do it. I've got your back.`, `I'm in. Just tell me who the second name is.`, `If it's ${T}, I'm with you.`])));
        summary = `In the HOH room, ${H} tells ${Al} the target is ${T} — ${H} ${hr?.pred || 'wants a clean week'}. ${Al} agrees${c.allyReason ? ` for ${pr(s, c.ally, 1)} own reasons: ${Al} ${c.allyReason.pred}` : ''}.`;
      } else if (c.response === 'oppose') {
        const mem = bestMemory(s, c.ally, c.target, ctx.day);
        lines.push(L(c.ally, `I can't be part of ${T}. ${mem ? cap(memoryOf(s, mem, c.ally, c.target)) + '.' : `${T} and I are close.`}`));
        if (c.alt) { const vr = c.alt.reason && c.alt.reason.kind !== 'numbers' ? voicedReason(s, rng, c.ally, c.alt.reason, `If you need a name, look at ${n(s, c.alt.id)}. `) : null; lines.push(vr ? { sp: c.ally, t: vr.t, alts: vr.alts, ess: true } : L(c.ally, `If you need a name, look at ${n(s, c.alt.id)}.`)); }
        if (d.changed && d.changed.by === c.ally) lines.push(L(d.hoh, `...Okay. Let me think about ${n(s, d.changed.to)}.`), A(`${H} stares at the memory wall for a long time after ${Al} leaves.`));
        else lines.push(L(d.hoh, rng.pick([`I hear you. I'm not promising anything.`, `That's fair. It doesn't change my read.`])));
        summary = `${Al} pushes back when ${H} floats ${T} for nominations — ${Al} is close with ${T}.${c.alt ? ` ${Al} suggests ${n(s, c.alt.id)} instead.` : ''}${d.changed?.by === c.ally ? ` By the end of the night, ${H} is leaning ${n(s, d.changed.to)}.` : ''}`;
      } else if (c.response === 'fake') {
        lines.push(L(c.ally, `Yeah. No, that makes sense.`), A(`${Al} nods along. ${Al} and ${T} are close, and ${Al} doesn't mention it.`));
        summary = `${H} tells ${Al} that ${T} is the target. ${Al} says it makes sense — but ${Al} is close with ${T} and doesn't say so.`;
      } else {
        lines.push(L(c.ally, `I don't know. Let me sleep on it.`), L(d.hoh, `Don't sleep too long. Ceremony's tomorrow.`));
        summary = `${H} runs ${T} by ${Al}, who won't commit either way.`;
      }
      out.push({ type: 'deliberation', hoh: d.hoh, who: [d.hoh, c.ally], target: c.target, response: c.response, where: 'the HOH room', summary, lines, drama: 1.8 + (d.backdoor ? 0.8 : 0) + (c.response === 'oppose' ? 0.5 : 0), slot: 'late', tags: ['strategy'] });
      // A fake yes, or a close friend who disagrees, can tip the target off that same night.
      const tipChance = c.response === 'fake' ? 0.7 : c.response === 'oppose' && getRel(s, c.ally, c.target).aff > 60 ? 0.3 : 0;
      if (tipChance && ctx.people.includes(c.target) && rng.chance(tipChance)) {
        const f = s.facts.find(f0 => !f0.retired && f0.kind === 'hohPlan' && f0.holder === d.hoh && f0.week === s.weekIndex);
        if (f) { learn(s, f, c.target, c.ally, ctx.day); }
        raiseConflict(s, c.target, d.hoh, 'leak', ctx.day, { severity: 22, knownBy: [c.ally] });
        logEvent(s, { day: ctx.day, kind: 'tipOff', actor: c.ally, subject: d.hoh, who: [c.ally, c.target], tone: 'game', text: `${Al} told ${T} that ${H} was planning to ${d.backdoor ? 'backdoor' : 'nominate'} ${pr(s, c.target, 0)}` });
        out.push({ type: 'leak', who: [c.ally, c.target], about: d.hoh, where: 'the storage room', summary: `${Al} finds ${T} in the storage room and tells ${pr(s, c.target, 0)} everything: ${H} wants ${T} ${d.backdoor ? 'backdoored' : 'on the block'}.`, lines: [A(`${Al} pulls ${T} into the storage room and closes the door.`), L(c.ally, `You didn't hear this from me. ${H} wants you ${d.backdoor ? 'out, and the plan is a backdoor' : 'on the block tomorrow'}.`, { mood: 'whisper' }), L(c.target, `Are you serious? ${H} told you that?`), L(c.ally, `An hour ago. I'm telling you because you'd tell me.`), L(c.target, s.cast[c.target].social.temperament < 45 ? `Okay. Okay. I'm going up there.` : `Then I need to win that Veto. Nobody else knows you told me.`)], drama: 2.8, slot: 'late', tags: ['information', 'strategy'] });
      }
    });
  }
  // Backdoor beats after the ceremony.
  const plan = ws.plan;
  if (plan?.backdoor && ws.hoh && s.hg[plan.target]?.status === 'active') {
    const H = n(s, ws.hoh), T = n(s, plan.target);
    const partner = (plan.support || []).find(x => ctx.people.includes(x) && x !== plan.target) || null;
    for (const pg of ctx.todaysAll) {
      if (pg.type === 'vetoSelections' && partner && !seen(s, `bd-picks:${s.weekIndex}`, ctx.day, 99)) {
        note(s, `bd-picks:${s.weekIndex}`, ctx.day);
        const picked = pg.data.players.includes(plan.target);
        const ours = pg.data.players.filter(x => x === ws.hoh || x === partner || (plan.support || []).includes(x));
        out.push({ type: 'strategy', shape: 'backdoorWatch', who: [ws.hoh, partner], target: plan.target, where: 'the HOH room', summary: picked ? `${H} and ${n(s, partner)} panic quietly: ${T} was picked to play in the Veto, which could end their backdoor plan.` : `${H} and ${n(s, partner)} are relieved ${T} wasn't picked for the Veto. Now one of ${ours.length > 1 ? 'them' : 'their side'} needs to win it.`, lines: picked ? [L(ws.hoh, `${T} got picked. Of course ${T} got picked.`), L(partner, `It's fine. ${T} still has to win.`), L(ws.hoh, `If ${T} wins, this whole week was for nothing.`)] : [L(partner, `${T} didn't get picked.`, { mood: 'whisper' }), L(ws.hoh, `I saw. Now we need ${ours.length ? ours.map(x => x === ws.hoh ? 'me' : n(s, x)).join(' or ') : 'somebody on our side'} to win it.`), L(partner, `And then you take a pawn down, and ${T} goes up. Easy.`), L(ws.hoh, `Nothing in here is easy.`)], drama: picked ? 2 : 1.6, slot: 'afternoon', tags: ['strategy'] });
      }
      if (pg.type === 'competition' && pg.title === 'PoV Competition' && !seen(s, `bd-pov:${s.weekIndex}`, ctx.day, 99)) {
        note(s, `bd-pov:${s.weekIndex}`, ctx.day);
        const w = pg.data.result.winner;
        const talker = partner || (plan.support || [])[0];
        if (w === plan.target) {
          closePlans(s, plan.target, ctx.day, `${T} won the Veto, so the backdoor failed`);
          logEvent(s, { day: ctx.day, kind: 'backdoorFailed', actor: ws.hoh, subject: plan.target, who: [ws.hoh], tone: 'game', text: `${H}'s plan to backdoor ${T} died when ${T} won the Veto` });
          if (talker && ctx.people.includes(talker)) out.push({ type: 'strategy', shape: 'backdoorFailed', who: [ws.hoh, talker], target: plan.target, where: 'the HOH room', summary: `The backdoor is dead: ${T} won the Power of Veto. ${H} and ${n(s, talker)} talk about what happens now.`, lines: [L(ws.hoh, `${T} won it. ${T} actually won it.`, { mood: 'angry' }), L(talker, `So the plan's dead.`), L(ws.hoh, `The plan's dead. Now I have to make it look like it never existed.`), L(talker, `Does ${T} know?`), L(ws.hoh, `If ${T} knew, I'd know by now.`)], drama: 2.4, slot: 'late', tags: ['strategy'] });
        } else if (w === ws.hoh || (plan.support || []).includes(w)) {
          if (talker && ctx.people.includes(talker)) out.push({ type: 'strategy', shape: 'backdoorOn', who: [ws.hoh, talker], target: plan.target, where: 'the HOH room', summary: `${n(s, w)} won the Veto, so ${H}'s backdoor of ${T} is on.`, lines: [L(talker, `It's on.`, { mood: 'whisper' }), L(ws.hoh, `It's on. Monday, ${T} goes up.`), L(talker, `And the pawns?`), L(ws.hoh, `One comes down. The other one stays calm, and ${T} goes home Thursday.`)], drama: 2, slot: 'late', tags: ['strategy'] });
        } else if (talker && ctx.people.includes(talker)) {
          out.push({ type: 'strategy', shape: 'backdoorDepends', who: [ws.hoh, talker], target: plan.target, where: 'the HOH room', summary: `${n(s, w)} won the Veto, and ${H}'s backdoor of ${T} now depends on ${n(s, w)} using it.`, lines: [L(talker, `So now it's all up to ${n(s, w)}.`), L(ws.hoh, `${n(s, w)} doesn't even know there's a plan.`), L(talker, `Do we tell ${pr(s, w, 0)}?`), L(ws.hoh, getRel(s, ws.hoh, w).trust > 55 ? `I'll talk to ${n(s, w)} tomorrow. Carefully.` : `No. If ${n(s, w)} knows, ${T} knows.`)], drama: 1.8, slot: 'late', tags: ['strategy'] });
          if (getRel(s, ws.hoh, w).trust > 55) {
            const f = s.facts.find(f0 => !f0.retired && f0.kind === 'hohPlan' && f0.holder === ws.hoh && f0.week === s.weekIndex);
            if (f) learn(s, f, w, ws.hoh, ctx.day);
          }
        }
      }
    }
  }
  return out;
}
