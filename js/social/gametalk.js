// Game talk with real variety. The mechanics (targets, information spread, lobbying, promises)
// are unchanged; what's new is HOW these conversations happen: several conversation shapes,
// openings that fit the moment, each person phrasing things in their own style, and facts
// spoken from the speaker's point of view ("I promised Brody my vote", not "Trent promised…").
import { clamp } from '../core/util.js';
import { rankTargets, targetScore, protectOf, threatOf, reasonFor, chooseEvictionVote } from '../game/minds.js';
import { getRel, addGrudge } from './relationships.js';
import { addFact, learn, knows, setTargetFact, believesTargeted, factText, factFor } from './knowledge.js';
import { bondEvent, bond, classify } from './bonds.js';
import { phrase } from '../narrative/phrases.js';
import { raiseConflict } from './conflicts.js';
import { seen, note, pairKey } from './ledger.js';
import { say } from '../narrative/voice.js';
import { pickFresh } from './feedmemory.js';
import { caseAgainst, ownReason, sayCase, voicedReason } from '../game/case.js';
import { logEvent, momentsBetween, bestMemory, memoryOf, setPlan, consultPlan, currentPlan } from './history.js';
const lc0 = (t) => t && !/^(I\b|[A-Z][a-z]+\b(?= (and|has|is|was|won|came|told|put|named|voted|promised|wants)))/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;

const n = (s, id) => s.cast[id].nickname;
const L = (s, rng, id, t, o) => ({ sp: id, t: say(s, rng, id, t, { bare: true, ...o }) });
const P = (s, rng, id, intent, vars) => ({ sp: id, t: phrase(s, rng, id, intent, vars) });
const A = (t) => ({ sp: null, t });
const PRIVATE = ['the storage room', 'the Canoe bedroom', 'the hammock', 'the Lakeside bedroom', 'the backyard swing', 'the bathroom', 'the HOH stairs', 'the pantry'];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// A reason, in the speaker's words, with variety.
// v's reason for wanting t out, in v's words — the same grounded reason everywhere (case.js).
// A spoken line carrying v's reason about t, with every other way v might put it (for the
// season-wide uniqueness check).
export function RL(s, rng, v, t, prefix = '', o = {}) {
  const c = caseAgainst(s, v, t)[0];
  const vr = voicedReason(s, rng, v, c, prefix);
  if (!vr) return { sp: v, t: say(s, rng, v, `${prefix}${n(s, t)} is the one nobody would fight for.`, { bare: true, ...o }) };
  return { sp: v, t: vr.t, alts: vr.alts, ess: true };
}
export function reasonLine(s, rng, v, t) {
  const c = caseAgainst(s, v, t)[0];
  return (sayCase(rng, c) || `${n(s, t)} is the one nobody would fight for`).replace(/[.!]$/, '');
}

export { factFor } from './knowledge.js';


// Real conversations wander to the next name. After the main point, the two compare reads on one
// or two other houseguests — each from their own record: a reason (voiced their way), or, if they
// like that person, the actual memory that makes them want to keep them. Nothing here is generic:
// with no real read to give, the beat is skipped.
const WEEK_KINDS = new Set(['numbers']);
export function readsBeat(s, rng, a, b, exclude, ctx, max = 2) {
  if ((ctx.active || []).length <= 8) max += 1;
  const pool = (ctx.active || []).filter(x => x !== a && x !== b && !exclude.includes(x));
  const lines = [];
  const cands = pool.map(x => ({ x, c: caseAgainst(s, a, x, ctx.day)[0] })).filter(o => o.c && !WEEK_KINDS.has(o.c.kind)).sort((p, q) => q.c.pw - p.c.pw).slice(0, max);
  for (const { x, c } of cands) {
    const X = n(s, x);
    const vr = voicedReason(s, rng, a, c, rng.pick([`And ${X}? `, `Next after that, ${X}. `, `Don't sleep on ${X}, either. `, `Then there's ${X}. `]));
    lines.push({ sp: a, t: vr.t, alts: vr.alts, ess: true });
    const bc = caseAgainst(s, b, x, ctx.day)[0];
    const close = getRel(s, b, x).aff > 40;
    if (close) {
      const mem = bestMemory(s, b, x, ctx.day);
      if (mem) lines.push({ sp: b, t: `Not ${X}. ${cap(memoryOf(s, mem, b, x))}.`, alts: [`I can't with ${X}. ${cap(memoryOf(s, mem, b, x))}.`, `${X}'s off limits for me. ${cap(memoryOf(s, mem, b, x))}.`, `Leave ${X} out of it. ${cap(memoryOf(s, mem, b, x))}.`], ess: true });
      else lines.push(P(s, rng, b, 'disagree'));
    } else if (bc && !WEEK_KINDS.has(bc.kind) && bc.kind !== c.kind) {
      const vr2 = voicedReason(s, rng, b, bc, rng.pick(['Agreed, and for me it\'s even simpler. ', 'Same, but my reason\'s different. ', 'Yeah. ', 'For me it\'s something else. ']));
      lines.push({ sp: b, t: vr2.t, alts: vr2.alts, ess: true });
    } else lines.push(P(s, rng, b, bc ? 'agree' : 'unsure'));
  }
  return lines;
}

export const GAMETALK = {};

GAMETALK.strategy = (s, ctx, rng) => {
  const act = ctx.active;
  if (act.length < 4) return null;
  const a = rng.weighted(act, id => 0.5 + s.cast[id].social.strategic / 35);
  const partners = act.filter(x => x !== a && getRel(s, a, x).trust > 38);
  if (!partners.length) return null;
  const b = rng.weighted(partners, x => getRel(s, a, x).trust + bond(s, a, x).strategic);
  const shapes = { target: 3, compare: 2, loyalty: 1.2, votes: ctx.phase === 'campaign' ? 3 : 0, hoh: ctx.phase === 'preNoms' && ctx.hoh && ctx.hoh !== a && ctx.hoh !== b ? 2.5 : 0 };
  const shape = rng.weighted(Object.keys(shapes), k => shapes[k]);
  const where = rng.pick(PRIVATE);
  if (shape !== 'target' && shape !== 'compare') { if (seen(s, `${shape}:${pairKey(a, b)}`, ctx.day, 3)) return SHAPES.target(s, ctx, rng, a, b, where); note(s, `${shape}:${pairKey(a, b)}`, ctx.day); }
  const out = (SHAPES[shape] || SHAPES.target)(s, ctx, rng, a, b, where);
  return out || SHAPES.target(s, ctx, rng, a, b, where);
};

const SHAPES = {
  target(s, ctx, rng, a, b, where) {
    const others = ctx.active.filter(x => x !== a && x !== b && x !== ctx.hoh);
    if (!others.length) return null;
    // A pair only goes over the same target again after a few days, or never if nothing changed.
    // An HOH who has already decided (deliberation.js) talks about that decision, not a new one.
    const dl = s.weekState?.deliberation;
    const decided = dl && dl.hoh === a && dl.week === s.weekIndex && !ctx.nomsDone ? dl.lean : null;
    const T = decided ? (others.includes(decided) && !seen(s, `tgt:${pairKey(a, b)}:${decided}`, ctx.day, 5) ? decided : null) : rankTargets(s, rng, a, others).map(x => x.id).find(x => !seen(s, `tgt:${pairKey(a, b)}:${x}`, ctx.day, 5));
    if (!T) return null;
    note(s, `tgt:${pairKey(a, b)}:${T}`, ctx.day);
    setTargetFact(s, a, T, ownReason(s, a, T));
    const prevPlan = currentPlan(s, a);
    const opener = prevPlan && prevPlan.target !== T && s.hg[prevPlan.target]?.status === 'active' ? `Forget ${n(s, prevPlan.target)}.` : rng.pick([`Okay, I need to know who you're thinking.`, `Can I be honest with you about something?`, `I think we need to start talking about ${n(s, T)}.`, `Who's your number one right now? Be real.`, `I've been up all night thinking about this.`, `Don't freak out, but I've made a decision.`]);
    setPlan(s, a, T, caseAgainst(s, a, T, ctx.day)[0] || null, ctx.day, 'own');
    consultPlan(s, a, b, 'pending', ctx.day);
    const lines = [A(`${n(s, a)} and ${n(s, b)} slip into ${where}.`), L(s, rng, a, opener), RL(s, rng, a, T, `It's ${n(s, T)}. `)];
    for (const f of s.facts) if (!f.retired && f.kind === 'targetOf' && f.holder === a && f.target === T) learn(s, f, b, a);
    const bProtects = protectOf(s, b, T) > 0.35;
    const deceptiveB = s.cast[b].social.deception > 62;
    const bScore = targetScore(s, rng, b, T, { noNoise: true });
    let outcome;
    if (bProtects && !deceptiveB) {
      lines.push(P(s, rng, b, 'disagree'), L(s, rng, b, `${n(s, T)} and I are ${classify(s, b, T).kind === 'fun' ? 'boys — we have fun every day' : classify(s, b, T).kind === 'confidant' ? 'close. Like, actually close' : 'working together'}. I can't be part of that.`), L(s, rng, a, `Then give me another name, because it's ${n(s, T)} or it's one of us.`), P(s, rng, b, 'unsure'));
      bondEvent(s, a, b, { strategic: -3 }, ctx.day, `${n(s, b)} refused to go after ${n(s, T)}`, false); outcome = 'disagree';
    } else if (bProtects && deceptiveB) {
      lines.push(P(s, rng, b, 'agree'), A(`${n(s, b)} nods along — but ${n(s, b)} is close with ${n(s, T)}, and doesn't say so.`));
      outcome = 'fakeAgree';
      s.memory[b].secretsToTell = (s.memory[b].secretsToTell || []).concat([{ to: T, factHolder: a }]);
    } else if (bScore > 0.15) {
      const bWhy = caseAgainst(s, b, T, ctx.day).find(x => x.kind !== 'numbers' && x.kind !== 'persuaded');
      const recruit = ctx.active.filter(x => x !== a && x !== b && x !== T && (caseAgainst(s, x, T, ctx.day)[0]?.pw || 0) > 25 && getRel(s, a, x).trust > 35)[0];
      lines.push(P(s, rng, b, 'agree'), bWhy ? (() => { const vr = voicedReason(s, rng, b, bWhy, `I've had my own problem with ${n(s, T)}. `); return { sp: b, t: vr.t, alts: vr.alts, ess: true }; })() : L(s, rng, b, recruit ? `Then we need ${n(s, recruit)}. ${n(s, recruit)} isn't exactly a fan of ${n(s, T)}.` : `Then it stays between us until one of us has the key.`));
      s.memory[b].pitches[T] = clamp((s.memory[b].pitches[T] || 0) + 10, 0, 60);
      bondEvent(s, a, b, { strategic: 5 }, ctx.day, `agreed to target ${n(s, T)} together`); outcome = 'agree';
    } else {
      const alt = rankTargets(s, rng, b, others.filter(x => x !== T))[0]?.id;
      lines.push(P(s, rng, b, 'unsure'), alt ? RL(s, rng, b, alt, `I'd rather go after ${n(s, alt)}. `) : P(s, rng, b, 'deflect'), L(s, rng, a, rng.pick([`Okay. Both stay on the table.`, `Fine. Let's see what the Veto does.`, `I can live with that, for now.`])));
      s.memory[b].pitches[T] = clamp((s.memory[b].pitches[T] || 0) + 5 * (s.cast[a].social.social / 60), 0, 60);
      outcome = 'split';
    }
    let promise = null;
    if (outcome === 'agree' && Math.min(getRel(s, a, b).aff, getRel(s, b, a).aff) > 45 && rng.chance(0.4)) {
      promise = addFact(s, { kind: 'promise', holder: a, target: b, what: 'safety' }); learn(s, promise, a, 'self'); learn(s, promise, b, a);
      const p2 = addFact(s, { kind: 'promise', holder: b, target: a, what: 'safety' }); learn(s, p2, a, b); learn(s, p2, b, 'self');
      lines.push(L(s, rng, a, rng.pick([`If I win HOH, you're safe. Period.`, `Whatever happens this week, you and me don't touch each other.`, `I'm not putting you up. Ever. You know that, right?`])), L(s, rng, b, rng.pick([`Same. On everything.`, `Deal.`, `You didn't even have to say it.`])));
      bondEvent(s, a, b, { strategic: 6 }, ctx.day, 'promised each other safety');
    }
    { const pl = currentPlan(s, a); const c0 = pl?.consulted?.[pl.consulted.length - 1]; if (c0 && c0.who === b) c0.response = outcome === 'agree' ? 'agree' : outcome === 'disagree' ? 'oppose' : outcome === 'fakeAgree' ? 'fake' : 'unsure'; if (outcome === 'disagree' && pl) pl.opposedBy.push(b); }
    lines.push(...readsBeat(s, rng, a, b, [T, ctx.hoh].filter(Boolean), ctx, outcome === 'agree' ? 2 : 1));
    return { type: 'strategy', shape: 'target', outcome, who: [a, b], where, summary: `In ${where}, ${n(s, a)} tells ${n(s, b)} that ${n(s, T)} has to go — ${n(s, a)} ${reasonFor(s, a, T)}. ${outcome === 'agree' ? `${n(s, b)} is on board.` : outcome === 'fakeAgree' ? `${n(s, b)} pretends to agree but is secretly close with ${n(s, T)}.` : outcome === 'disagree' ? `${n(s, b)} refuses — ${n(s, b)} is close with ${n(s, T)}.` : `${n(s, b)} isn't sold and floats a different name.`}${promise ? ' They promise each other safety.' : ''}`, lines, drama: 1.6 + (outcome === 'fakeAgree' ? 1 : 0), tags: ['strategy'], target: T };
  },

  compare(s, ctx, rng, a, b, where) {
    const mine = s.facts.filter(f => !f.retired && knows(f, a) && !knows(f, b) && f.target !== b && f.holder !== b && f.holder !== a && f.kind !== 'vote');
    const theirs = s.facts.filter(f => !f.retired && knows(f, b) && !knows(f, a) && f.target !== a && f.holder !== a && f.holder !== b && f.kind !== 'vote');
    if (!mine.length && !theirs.length) return null;
    const lines = [A(`${n(s, a)} and ${n(s, b)} are comparing notes in ${where}.`), L(s, rng, a, rng.pick([`Okay, what have you heard? Because I've heard some things.`, `Let's put everything on the table.`, `Tell me what you know and I'll tell you what I know.`]))];
    const learned = [];
    if (theirs.length && getRel(s, b, a).trust > 45) {
      const f = rng.pick(theirs); learn(s, f, a, b); learned.push(f.id);
      lines.push(L(s, rng, b, `${cap(factFor(s, f, b, a))}. That's from a good source.`, { mood: 'whisper' }), P(s, rng, a, 'infoReact'));
    } else lines.push(P(s, rng, b, 'deflect'));
    if (mine.length && getRel(s, a, b).trust > 55) {
      const f = rng.pick(mine); learn(s, f, b, a); learned.push(f.id);
      lines.push(L(s, rng, a, `Okay, well — ${factFor(s, f, a, b)}.`), L(s, rng, b, rng.pick([`Wait. Since when?`, `That changes everything.`, `That actually explains a lot.`])));
      if (f.kind === 'hohPlan' && f.target === b) addGrudge(s, b, f.holder, 25, 'is planning to target them', ctx.day);
    }
    if (!learned.length) return null;
    bondEvent(s, a, b, { strategic: 4 }, ctx.day, 'traded information');
    lines.push(...readsBeat(s, rng, a, b, [ctx.hoh].filter(Boolean), ctx, 1));
    return { type: 'strategy', shape: 'compare', who: [a, b], where, summary: `${n(s, a)} and ${n(s, b)} compare notes: ${learned.map(id => factText(s, s.facts.find(f => f.id === id))).join('; ')}.`, lines, drama: 1.8, tags: ['strategy', 'information'], facts: learned };
  },

  loyalty(s, ctx, rng, a, b, where) {
    const suspicious = s.facts.some(f => !f.retired && knows(f, a) && f.kind === 'alliance' && !s.alliances.find(x => x.id === f.allianceId)?.members.includes(a) && s.alliances.find(x => x.id === f.allianceId)?.members.includes(b));
    const pitched = ctx.hoh && ctx.hoh !== a && getRel(s, b, ctx.hoh).aff > 30;
    const lines = [A(`${n(s, a)} catches ${n(s, b)} alone in ${where}.`), L(s, rng, a, suspicious ? `I need to ask you something and I need you to be honest. Are you working with other people?` : pitched ? `You were up in the HOH room for a long time. What was that about?` : `Are we still good? Like, actually good?`)];
    const liar = s.cast[b].social.deception > 60;
    const loyal = protectOf(s, b, a) > 0.3;
    if (loyal) { lines.push(L(s, rng, b, `I swear to you. You're my number one in here.`), P(s, rng, a, 'agree')); bondEvent(s, a, b, { strategic: 3 }, ctx.day, 'reassured each other'); }
    else if (liar) { lines.push(L(s, rng, b, `Of course we're good. Who's saying otherwise?`), A(`${n(s, a)} studies ${n(s, b)}'s face for a long beat.`), P(s, rng, a, s.cast[a].social.strategic > 60 ? 'unsure' : 'agree')); if (s.cast[a].social.strategic > 60) bondEvent(s, a, b, { strategic: -4 }, ctx.day, `didn't believe ${n(s, b)}'s reassurance`, false); }
    else { lines.push(P(s, rng, b, 'deflect'), L(s, rng, a, `That's not a yes.`), P(s, rng, b, 'unsure')); bondEvent(s, a, b, { strategic: -5 }, ctx.day, `${n(s, b)} dodged a loyalty question`, false); }
    lines.push(...readsBeat(s, rng, a, b, [ctx.hoh].filter(Boolean), ctx, 1));
    return { type: 'strategy', shape: 'loyalty', who: [a, b], where, summary: `${n(s, a)} questions ${n(s, b)}'s loyalty${suspicious ? ', suspecting a side alliance' : pitched ? ` after a long HOH-room visit` : ''}. ${loyal ? `${n(s, b)} reassures ${n(s, a)}.` : liar ? `${n(s, b)} smoothly denies everything${s.cast[a].social.strategic > 60 ? `, but ${n(s, a)} isn't convinced` : ''}.` : `${n(s, b)} dodges the question.`}`, lines, drama: 1.5, tags: ['strategy'] };
  },

  votes(s, ctx, rng, a, b, where) {
    const noms = ctx.noms.filter(x => s.hg[x]?.status === 'active');
    if (noms.length < 2 || noms.includes(a) || noms.includes(b)) return null;
    const voters = ctx.active.filter(x => x !== ctx.hoh && !noms.includes(x));
    const T = rankTargets(s, rng, a, noms)[0].id;
    const count = voters.map(v => ({ v, lean: chooseEvictionVote(s, rng, v, noms, s.weekState, null) }));
    const ours = count.filter(x => x.lean === T).map(x => x.v), unsure = count.filter(x => x.lean !== T).map(x => x.v);
    const lines = [A(`${n(s, a)} and ${n(s, b)} are counting votes in ${where}.`), L(s, rng, a, `Okay. For ${n(s, T)} to go, we need ${Math.floor(voters.length / 2) + 1}. Let's count.`), L(s, rng, b, ours.length ? `${ours.filter(x => x !== a && x !== b).slice(0, 4).map(x => n(s, x)).join(', ') || 'Us two'}${ours.filter(x => x !== a && x !== b).length ? ' — those are solid' : ''}.` : `I honestly don't know if we have anyone.`)];
    if (unsure.length) lines.push(L(s, rng, a, `What about ${unsure.slice(0, 2).map(x => n(s, x)).join(' and ')}?`), P(s, rng, b, 'unsure'), L(s, rng, a, `Then we need to talk to ${n(s, unsure[0])} tonight.`));
    for (const u of unsure.slice(0, 1)) s.memory[u].pitches[T] = clamp((s.memory[u].pitches[T] || 0) + 4, 0, 60);
    bondEvent(s, a, b, { strategic: 3 }, ctx.day, 'counted votes together');
    lines.push(...readsBeat(s, rng, a, b, [ctx.hoh].filter(Boolean), ctx, 1));
    return { type: 'strategy', shape: 'votes', who: [a, b], where, summary: `${n(s, a)} and ${n(s, b)} count votes to evict ${n(s, T)}: they think they have ${ours.length} of ${voters.length}${unsure.length ? `, with ${unsure.slice(0, 2).map(x => n(s, x)).join(' and ')} uncertain` : ''}.`, lines, drama: 1.7, tags: ['strategy', 'campaign'], target: T };
  },

  hoh(s, ctx, rng, a, b, where) {
    const h = ctx.hoh;
    const guessA = rankTargets(s, rng, h, ctx.active.filter(x => x !== h)).map(x => x.id).filter(x => x !== a).slice(0, 2);
    const safeA = getRel(s, h, a).aff > 30;
    const lines = [A(`${n(s, a)} and ${n(s, b)} are lying on a bed in ${where}, staring at the ceiling.`), L(s, rng, a, `So who does ${n(s, h)} put up?`), L(s, rng, b, `If I had to bet? ${guessA.map(x => n(s, x)).join(' and ')}.`), L(s, rng, a, safeA ? `${n(s, h)} won't put me up. I'm almost sure.` : `I'm not sure I'm safe. ${n(s, h)} barely talks to me.`, { mood: safeA ? 'neutral' : 'sad' }), P(s, rng, b, safeA ? 'agree' : 'comfort')];
    lines.push(...readsBeat(s, rng, a, b, [ctx.hoh].filter(Boolean), ctx, 1));
    return { type: 'strategy', shape: 'hoh', who: [a, b], where, summary: `${n(s, a)} and ${n(s, b)} try to predict ${n(s, h)}'s nominations; ${n(s, b)} bets on ${guessA.map(x => n(s, x)).join(' and ')}, and ${n(s, a)} ${safeA ? 'feels safe' : "isn't sure they're safe"}.`, lines, drama: 1.2, tags: ['strategy'] };
  },
};

GAMETALK.hohPitch = (s, ctx, rng) => {
  if (!ctx.hoh || !['preNoms', 'preVeto'].includes(ctx.phase) || s.hg[ctx.hoh].status !== 'active') return null;
  const H = ctx.hoh;
  const vis = ctx.active.filter(x => x !== H && !seen(s, `pitch:${x}:${H}`, ctx.day, 3));
  if (!vis.length) return null;
  const v = rng.weighted(vis, x => 0.3 + Math.max(0, getRel(s, H, x).trust) / 30 + s.cast[x].social.strategic / 60);
  if (!v) return null;
  note(s, `pitch:${v}:${H}`, ctx.day);
  const trust = getRel(s, H, v).trust;
  const intel = s.facts.find(f => !f.retired && knows(f, v) && !knows(f, H) && (f.kind === 'targetOf' || f.kind === 'hohPlan') && f.target === H);
  const nervous = ctx.phase === 'preNoms' && getRel(s, H, v).aff < 15;
  const shape = intel ? 'intel' : nervous && rng.chance(0.6) ? 'safety' : 'pitch';
  const lines = [A(rng.pick([`${n(s, v)} knocks on the HOH room door.`, `${n(s, v)} wanders up to the HOH room "just to say hi."`, `${n(s, v)} catches ${n(s, H)} on the HOH stairs.`]))];
  let summary, facts = [], T = null;
  if (shape === 'intel') {
    learn(s, intel, H, v); facts.push(intel.id);
    addGrudge(s, H, intel.holder, 25, 'is targeting them', ctx.day);
    s.memory[H].pitches[intel.holder] = clamp((s.memory[H].pitches[intel.holder] || 0) + 20, 0, 70);
    bondEvent(s, H, v, { strategic: 6 }, ctx.day, `${n(s, v)} warned ${n(s, H)} who was gunning for them`);
    lines.push(L(s, rng, v, `I need to tell you something, and you can't say it came from me.`), L(s, rng, v, `${cap(factFor(s, intel, v, H))}.`, { mood: 'whisper' }), P(s, rng, H, 'infoReact'), L(s, rng, v, `I'm just telling you what I heard. Do what you want with it.`), P(s, rng, H, 'vent', { n: n(s, intel.holder), g: 'wants me out' }));
    summary = `${n(s, v)} goes up to the HOH room and tells ${n(s, H)} that ${factText(s, intel)}. ${n(s, H)} is rattled.`;
    T = intel.holder;
  } else if (shape === 'safety') {
    const [offer, what] = rng.pick([['my vote next week', 'their vote'], ['every piece of information I hear', 'information'], ['a promise I will never put you up', 'safety']]);
    lines.push(L(s, rng, v, `I'll be straight with you. I'm scared I'm going up. What do I need to do?`), P(s, rng, H, 'deflect'), L(s, rng, v, `I can give you ${offer}. I mean that.`), P(s, rng, H, getRel(s, H, v).aff > 0 ? 'unsure' : 'deflect'));
    const p = addFact(s, { kind: 'promise', holder: v, target: H, what }); learn(s, p, v, 'self'); learn(s, p, H, v);
    bondEvent(s, H, v, { strategic: 3 }, ctx.day, `${n(s, v)} offered a deal for safety`, false);
    summary = `A nervous ${n(s, v)} goes to HOH ${n(s, H)} to plead for safety, offering ${what === 'their vote' ? 'a vote next week' : what === 'information' ? 'to pass along everything ' + n(s, v) + ' hears' : 'a promise never to nominate ' + n(s, H)}. ${n(s, H)} doesn't commit.`;
  } else {
    T = rankTargets(s, rng, v, ctx.active.filter(x => x !== v && x !== H && !(ctx.phase === 'preVeto' && ctx.noms.includes(x))))[0]?.id;
    if (!T) return null;
    const push = (trust / 100) * 12 * (0.4 + s.cast[v].social.social / 100);
    s.memory[H].pitches[T] = clamp((s.memory[H].pitches[T] || 0) + push, 0, 70);
    const hohAgrees = targetScore(s, rng, H, T, { noNoise: true }) > 0.2;
    lines.push(L(s, rng, v, ctx.phase === 'preNoms' ? rng.pick([`So. Have you thought about noms?`, `I'm not going to tell you what to do, but…`, `Can I give you my two cents?`]) : rng.pick([`If the Veto gets used, have you thought about who goes up?`, `So, Veto meeting. What's the plan if it gets used?`])), RL(s, rng, v, T, `${n(s, T)}. `), hohAgrees ? P(s, rng, H, 'agree') : P(s, rng, H, 'disagree'));
    const plan = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.holder === H && f.week === s.weekIndex);
    if (plan && trust > 60 && rng.chance(0.5) && plan.target !== v) {
      learn(s, plan, v, H); facts.push(plan.id);
      lines.push(L(s, rng, H, plan.backdoor ? `Don't repeat this: the real target is ${n(s, plan.target)}. If the Veto comes off, ${n(s, plan.target)} goes up.` : `It's ${n(s, plan.target)}. That's the plan. Don't make me regret telling you.`, { mood: 'whisper' }));
    } else if (!hohAgrees) lines.push(L(s, rng, H, rng.pick([`Why are you so set on ${n(s, T)}?`, `That's the third time today someone's said that name. It's starting to feel coordinated.`, `I'll think about it. No promises.`])));
    bondEvent(s, H, v, { strategic: 1 }, ctx.day, null);
    summary = `${n(s, v)} visits HOH ${n(s, H)} and pushes for ${n(s, T)}. ${hohAgrees ? `${n(s, H)} is receptive` : `${n(s, H)} pushes back`}${facts.length ? ` — and ${n(s, H)} reveals the real plan` : ''}.`;
  }
  if (T) lines.push(...readsBeat(s, rng, v, H, [T, v, H], ctx, 1));
  return { type: 'hohPitch', shape, who: [v, H], where: 'the HOH room', summary, lines, drama: shape === 'intel' ? 2.2 : 1.5, tags: ['strategy'], facts, target: T };
};

const GRIPES = [
  ['play both sides of every conversation', 'plays both sides of every conversation'], ['never do a single dish', 'never does a single dish'],
  ['act like everyone\'s best friend', 'acts like everyone\'s best friend'], ['talk about the game nonstop', 'talks about the game nonstop'],
  ['get so weird after the last eviction', 'got weird after the last eviction'], ['seem way too comfortable for someone who hasn\'t won anything', 'seems way too comfortable for someone who hasn\'t won anything'],
  ['hover around every conversation', 'hovers around every conversation'], ['take forever in the bathroom', 'takes forever in the bathroom'],
];

GAMETALK.gossip = (s, ctx, rng) => {
  const act = ctx.people;
  if (act.length < 4) return null;
  const a = rng.weighted(act, id => 0.5 + s.cast[id].social.social / 40 + (s.cast[id].traits.includes('deceptive') ? 1 : 0));
  const b = rng.weighted(act.filter(x => x !== a), x => Math.max(0.2, getRel(s, a, x).trust / 30));
  const cs = act.filter(x => x !== a && x !== b && !seen(s, `gos:${a}:${x}`, ctx.day, 4));
  if (!b || !cs.length || seen(s, `gos:${pairKey(a, b)}`, ctx.day, 2)) return null;
  const c = rng.weighted(cs, x => Math.max(0.2, 1 - getRel(s, a, x).aff / 60));
  note(s, `gos:${a}:${c}`, ctx.day); note(s, `gos:${pairKey(a, b)}`, ctx.day);
  const where = rng.pick(PRIVATE);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are whispering in ${where}.`)];
  const dmg = s.facts.find(f => !f.retired && f.holder === c && knows(f, a) && !knows(f, b) && ['targetOf', 'hohPlan', 'power', 'promise'].includes(f.kind));
  const canLie = s.cast[a].social.deception > 60 && s.cast[a].social.strategic > 50 && s.hg[c].status === 'active' && s.hg[b].status === 'active';
  if (dmg && rng.chance(0.6)) {
    learn(s, dmg, b, a);
    lines.push(L(s, rng, a, rng.pick([`Did you know this?`, `I wasn't going to tell you, but you should know.`, `Promise you won't react.`])), L(s, rng, a, `${cap(factFor(s, dmg, a, b))}.`, { mood: 'whisper' }), P(s, rng, b, dmg.target === b ? 'annoyed' : 'infoReact'), L(s, rng, a, `I'm just saying. Watch ${n(s, c)}.`));
    if (dmg.target === b) { addGrudge(s, b, c, 25, 'is targeting them', ctx.day); raiseConflict(s, b, c, dmg.kind === 'promise' ? 'promise' : 'leak', ctx.day, { severity: 25, knownBy: [a] }); }
    lines.push(...readsBeat(s, rng, a, b, [c], ctx, 1));
    return { type: 'gossip', who: [a, b], about: c, where, summary: `${n(s, a)} tells ${n(s, b)} that ${factText(s, dmg)}.`, lines, drama: 2, tags: ['information'], facts: [dmg.id] };
  }
  if (canLie && rng.chance(0.25)) {
    const lie = addFact(s, { kind: 'targetOf', holder: c, target: b, truth: false, liar: a });
    learn(s, lie, a, 'self');
    const believes = rng.chance(getRel(s, b, a).trust / 100);
    if (believes) { learn(s, lie, b, a); addGrudge(s, b, c, 20, 'is supposedly targeting them', ctx.day); const cf = raiseConflict(s, b, c, 'leak', ctx.day, { severity: 20, knownBy: [a] }); if (cf) { cf.lieFactId = lie.id; cf.liar = a; } }
    lines.push(L(s, rng, a, `I heard ${n(s, c)} say your name. As the next one up.`, { mood: 'whisper' }), believes ? P(s, rng, b, 'annoyed') : L(s, rng, b, `That doesn't sound like ${n(s, c)}. Did you hear that yourself?`), believes ? L(s, rng, a, `I'm just looking out for you.`) : L(s, rng, a, `...I mean, that's what I heard.`));
    return { type: 'gossip', who: [a, b], about: c, where, summary: `${n(s, a)} tells ${n(s, b)} that ${n(s, c)} has been saying ${n(s, b)}'s name — which is a lie. ${believes ? `${n(s, b)} believes it.` : `${n(s, b)} is skeptical.`}`, lines, drama: 2.4, tags: ['information', 'lie'], facts: [lie.id] };
  }
  // Venting needs something real to vent about: a specific thing c did that a knows about.
  return vent(s, ctx, rng, a, b, c, where, lines);
};

// a tells b about something specific c did. b answers from b's own history with c: b has a
// grievance of their own (and says what it is), b is close to c and defends c with a real memory,
// or b just isn't sure. The conversation ends somewhere: they agree to work against c, b quietly
// warns c later, or it goes nowhere. The same grievance is never vented twice by the same person;
// it only comes back if something new happens.
const VENTABLE = new Set(['conflict', 'irritation', 'nominatedMe', 'votedAgainstMe', 'brokePromise', 'betrayal', 'targetingMe', 'infoSpreader', 'protectAlly', 'threatToPartner', 'bothSides', 'mastermind']);
function vent(s, ctx, rng, a, b, c, where, lines) {
  const grievance = caseAgainst(s, a, c, ctx.day).find(x => VENTABLE.has(x.kind) && !seen(s, `vent:${a}:${x.key}:${x.day}`, ctx.day, 99));
  if (!grievance) return null;
  note(s, `vent:${a}:${grievance.key}:${grievance.day}`, ctx.day);
  const A_ = n(s, a), B_ = n(s, b), C_ = n(s, c);
  { const vr = voicedReason(s, rng, a, grievance); lines.push({ sp: a, t: vr.t, alts: vr.alts, ess: true }); }
  const bOwn = caseAgainst(s, b, c, ctx.day).find(x => VENTABLE.has(x.kind) && x.key !== grievance.key);
  const bClose = getRel(s, b, c).aff > 40 || protectOf(s, b, c) > 0.4;
  const mem = bestMemory(s, b, c, ctx.day);
  let outcome, summaryTail;
  if (bClose) {
    lines.push(L(s, rng, b, mem ? `I hear you. But ${memoryOf(s, mem, b, c)}. That's not the person you're describing.` : `I hear you, but I haven't seen that side of ${C_}, not once.`), L(s, rng, a, rng.pick([`Then maybe you don't know ${C_} as well as you think.`, `Okay. Just keep your eyes open.`, `I'm not asking you to pick. I'm telling you what happened.`])));
    const leaks = getRel(s, b, a).trust < 50 && rng.chance(0.4 + (getRel(s, b, c).aff - 40) / 120);
    if (leaks) {
      outcome = 'warns';
      const f = addFact(s, { kind: 'targetOf', holder: a, target: c, reason: grievance.pred });
      learn(s, f, a, 'self'); learn(s, f, b, a); learn(s, f, c, b);
      raiseConflict(s, c, a, 'leak', ctx.day, { severity: 18, knownBy: [b] });
      logEvent(s, { day: ctx.day, kind: 'leakedVent', actor: b, subject: a, who: [b, c], tone: 'game', text: `${B_} told ${C_} that ${A_} had been complaining about ${pr3(s, c)}` });
      summaryTail = `${B_} defends ${C_} — and later that night quietly tells ${C_} what ${A_} said.`;
    } else { outcome = 'defends'; summaryTail = `${B_} isn't having it and defends ${C_}${mem ? `, pointing to Day ${mem.day}` : ''}.`; }
    bondEvent(s, a, b, { strategic: -2 }, ctx.day, null, false);
  } else if (bOwn) {
    lines.push((() => { const vr = voicedReason(s, rng, b, bOwn, rng.pick([`Honestly? Same. `, `You're not crazy. `, `It's not just you. `])); return { sp: b, t: vr.t, alts: vr.alts, ess: true }; })(), L(s, rng, a, rng.pick([`So we're on the same page.`, `Then we can't keep pretending ${C_} is fine.`, `Okay. That settles it for me.`])));
    if (ctx.active.includes(c) && rng.chance(0.6)) {
      outcome = 'aligns';
      setTargetFact(s, a, c, grievance.pred); setTargetFact(s, b, c, bOwn.pred);
      for (const f of s.facts) if (!f.retired && f.kind === 'targetOf' && (f.holder === a || f.holder === b) && f.target === c) { learn(s, f, a, b); learn(s, f, b, a); }
      lines.push(L(s, rng, b, rng.pick([`If either of us wins HOH, ${C_} goes up.`, `Next chance we get, then.`, `Let's just not say anything to anyone yet.`])));
      bondEvent(s, a, b, { strategic: 4 }, ctx.day, `${A_} and ${B_} found out they both have a problem with ${C_}`);
      summaryTail = `${B_} has a problem of ${pr3(s, b, 1)} own with ${C_} (${B_} ${bOwn.pred}), and the two of them agree ${C_} should go next.`;
    } else { outcome = 'agrees'; bondEvent(s, a, b, { fun: 1, strategic: 2 }, ctx.day, null); summaryTail = `${B_} has ${pr3(s, b, 1)} own issue with ${C_}: ${B_} ${bOwn.pred}.`; }
  } else {
    lines.push(L(s, rng, b, rng.pick([`Did you say anything to ${C_} about it?`, `Huh. I didn't know that.`, `That's not great. What are you going to do?`])), L(s, rng, a, rng.pick([`Nothing yet. I'm just telling you.`, `I don't know yet.`, `Nothing. That's the point — ${C_} doesn't get to know I know.`])));
    outcome = 'listens'; summaryTail = `${B_} mostly listens and doesn't take a side.`;
  }
  logEvent(s, { day: ctx.day, kind: 'vent', actor: a, subject: c, who: [a, b], where, tone: 'game', text: `${A_} told ${B_} about ${C_}: ${grievance.pred}`, data: { outcome, grievance: grievance.key } });
  if (outcome === 'aligns' || outcome === 'agrees') lines.push(...readsBeat(s, rng, a, b, [c], ctx, 1));
  return { type: 'gossip', shape: 'vent', who: [a, b], about: c, where, grievance: grievance.key, outcome, summary: `${A_} pulls ${B_} aside to talk about ${C_}: ${A_} ${grievance.pred}. ${summaryTail}`, lines, drama: outcome === 'warns' ? 2.2 : outcome === 'aligns' ? 1.8 : 1.2, tags: ['gossip'] };
}
const PR3 = { M: ['him', 'his'], F: ['her', 'her'], NB: ['them', 'their'] };
function pr3(s, id, i = 0) { return (PR3[s.cast[id]?.gender] || PR3.NB)[i]; }
GAMETALK.allianceMeeting = (s, ctx, rng) => {
  // An alliance meets at most once every two days, so meetings don't repeat themselves.
  const als = s.alliances.filter(a => a.active && a.members.filter(m => s.hg[m]?.status === 'active').length >= 3 && !(a.lastMeet >= ctx.day - 3));
  if (!als.length) return null;
  const al = rng.pick(als);
  al.lastMeet = ctx.day;
  const mem = al.members.filter(m => s.hg[m].status === 'active');
  const outside = ctx.active.filter(x => !mem.includes(x) && x !== ctx.hoh);
  if (!outside.length) return null;
  const scores = outside.map(t => ({ t, v: mem.reduce((acc, m) => acc + targetScore(s, rng, m, t, { noNoise: true }), 0) })).sort((a, b) => b.v - a.v);
  const T = scores[0].t, backup = scores[1]?.t;
  const lead = mem.slice().sort((a, b) => s.cast[b].social.strategic - s.cast[a].social.strategic)[0];
  const others = mem.filter(m => m !== lead);
  const where = rng.pick(PRIVATE);
  const lines = [A(`${al.name} — ${mem.map(m => n(s, m)).join(', ')} — squeeze into ${where}.`), L(s, rng, lead, rng.pick([`Two minutes, before somebody comes looking.`, `Okay, quick check-in.`, `Everyone shut the door. Who are we doing this week?`])), RL(s, rng, lead, T, `I say ${n(s, T)}. `)];
  const dissent = others.find(m => protectOf(s, m, T) > 0.35);
  for (const m of mem) { setTargetFact(s, m, T, ownReason(s, m, T)); for (const f of s.facts) if (f.kind === 'targetOf' && f.holder === m && !f.retired) for (const o of mem) learn(s, f, o, m); }
  let summary;
  if (dissent) {
    lines.push(L(s, rng, dissent, `I'm not comfortable with ${n(s, T)}. Can we look at ${backup ? n(s, backup) : 'anyone else'}?`), L(s, rng, lead, `Then convince me.`), P(s, rng, dissent, 'unsure'), A(`An awkward silence. The meeting breaks up without a clear answer.`));
    s.memory[dissent].secretsToTell = (s.memory[dissent].secretsToTell || []).concat([{ to: T, factHolder: lead }]);
    al.loyalty[dissent] = clamp((al.loyalty[dissent] ?? 60) - 10, 0, 100);
    summary = `${al.name} (${mem.map(m => n(s, m)).join(', ')}) meets. ${n(s, lead)} pushes ${n(s, T)}, but ${n(s, dissent)} resists and suggests ${backup ? n(s, backup) : 'someone else'}. The group leaves without agreeing.`;
  } else {
    const second = others[0];
    lines.push(P(s, rng, second, 'agree'));
    if (others[1]) { const br = backup ? caseAgainst(s, others[1], backup, ctx.day)[0] : null; lines.push(L(s, rng, others[1], backup ? `And if ${n(s, T)} wins the Veto, it's ${n(s, backup)}.${br && br.kind !== 'numbers' ? ' ' + br.first : ''}` : `Nobody say a word about this outside this room.`)); }
    lines.push(A('Hands in. Then they leave one at a time so nobody notices.'));
    for (const m of mem) al.loyalty[m] = clamp((al.loyalty[m] ?? 60) + 3, 0, 100);
    summary = `${al.name} (${mem.map(m => n(s, m)).join(', ')}) meets and agrees on ${n(s, T)}${backup ? `, with ${n(s, backup)} as the backup` : ''}.`;
  }
  for (const a of mem) for (const b of mem) if (a < b) bondEvent(s, a, b, { strategic: 2 }, ctx.day, null);
  // Then the group goes around the room on the rest of the house.
  if (!dissent && mem.length >= 2) lines.push(...readsBeat(s, rng, mem[1], mem[0], [T, ...mem], ctx, 1), ...(mem[2] ? readsBeat(s, rng, mem[2], lead, [T, ...mem], ctx, 1) : []));
  return { type: 'alliance', who: mem, where, summary, lines, drama: 1.8, tags: ['strategy', 'alliance'], target: T };
};

GAMETALK.campaign = (s, ctx, rng) => {
  if (ctx.phase !== 'campaign' && ctx.phase !== 'preVeto') return null;
  const noms = ctx.noms.filter(x => s.hg[x].status === 'active');
  const voters = ctx.active.filter(x => x !== ctx.hoh && !noms.includes(x));
  if (!noms.length || !voters.length) return null;
  const N = rng.pick(noms);
  const fresh = voters.filter(x => !seen(s, `camp:${N}:${x}`, ctx.day, 2));
  if (!fresh.length) return null;
  const V = rng.weighted(fresh, x => 1 + Math.max(0, getRel(s, N, x).aff) / 30 + (s.memory[x].campaign[N] ? 0 : 1.5));
  note(s, `camp:${N}:${V}`, ctx.day);
  const other = noms.find(x => x !== N);
  const where = rng.pick(PRIVATE);
  const strength = (s.cast[N].social.social + s.cast[N].social.likability) / 200;
  const lean = targetScore(s, rng, V, N, { noNoise: true }) - (other ? targetScore(s, rng, V, other, { noNoise: true }) : 0);
  const shapes = { plea: 1 + (s.cast[N].traits.includes('emotional') ? 1.5 : 0), underBus: other ? 1.4 + s.cast[N].social.strategic / 80 : 0, deal: 1 + s.cast[N].social.strategic / 100, tough: 0.8 + (s.cast[V].traits.includes('confrontational') ? 1 : 0) };
  const shape = rng.weighted(Object.keys(shapes), k => shapes[k]);
  const lines = [A(`${n(s, N)} catches ${n(s, V)} alone in ${where}.`)];
  let extra = 0, facts = [];
  if (shape === 'plea') {
    const why = s.profiles?.[N]?.whyWin;
    lines.push(L(s, rng, N, rng.pick([`I'm not going to give you a big strategy speech.`, `Can I just talk to you as a person for a second?`, `I don't know how to do this, so I'm just going to say it.`])), L(s, rng, N, why ? `I came here ${why.startsWith('to ') || why.startsWith('because') ? why : 'to ' + why}. I'm not ready to go home yet.` : `I'm not ready to go home yet. I haven't even started.`, { mood: 'sad' }), P(s, rng, V, 'sympathy'));
    extra = 6 + (bond(s, V, N).intimacy / 10);
  } else if (shape === 'underBus') {
    const dirt = s.facts.find(f => !f.retired && knows(f, N) && !knows(f, V) && f.holder === other && ['targetOf', 'promise', 'alliance', 'power'].includes(f.kind));
    lines.push(RL(s, rng, N, other, `Look at ${n(s, other)} and me side by side. `));
    if (dirt) { learn(s, dirt, V, N); facts.push(dirt.id); lines.push(L(s, rng, N, `And you should know — ${factFor(s, dirt, N, V)}.`, { mood: 'whisper' }), P(s, rng, V, 'infoReact')); if (dirt.target === V) { addGrudge(s, V, other, 20, 'is targeting them', ctx.day); extra += 8; } }
    else { const vs = caseAgainst(s, V, other, ctx.day).find(x => x.kind !== 'numbers'); lines.push(L(s, rng, N, vs ? `And don't forget — ${lc0(vs.first).replace(/^i\b/, 'you').replace(/\bme\b/g, 'you').replace(/\bmy\b/g, 'your').replace(/\bI\b/g, 'you').replace(/\bI'm\b/g, "you're")}` : `${n(s, other)} and you have barely talked all season. I'm the one who'd fight for you.`), P(s, rng, V, 'unsure')); }
    s.memory[V].pitches[other] = clamp((s.memory[V].pitches[other] || 0) + 6, 0, 60);
    extra += 4;
  } else if (shape === 'deal') {
    const vTarget = caseAgainst(s, V, other || N, ctx.day)[0] && rankTargets(s, rng, V, ctx.active.filter(x => x !== V && x !== N && x !== ctx.hoh))[0]?.id;
    const offer = vTarget && vTarget !== N ? `If I win HOH, ${n(s, vTarget)} goes up — I know that's who you want. And you're safe with me through jury.` : rng.pick([`If you keep me, I will never put you up. Not once.`, `Keep me, and I'm your vote next week. And the week after.`, `I'll give you everything I hear. Everything. You'll know this house better than anyone.`]);
    lines.push(L(s, rng, N, offer), P(s, rng, V, 'infoReact'));
    const p = addFact(s, { kind: 'promise', holder: N, target: V, what: 'safety' }); learn(s, p, N, 'self'); learn(s, p, V, N);
    bondEvent(s, V, N, { strategic: 3 }, ctx.day, `${n(s, N)} offered a deal for ${n(s, V)}'s vote`, false);
    extra = 5;
  } else {
    const vGripe = caseAgainst(s, V, N, ctx.day).find(x => x.kind !== 'numbers' && x.pw > 20);
    const memNV = bestMemory(s, N, V, ctx.day);
    const otherThreat = other ? caseAgainst(s, N, other, ctx.day).find(x => ['compThreat', 'compNear', 'socialThreat', 'targetingMe', 'otherSide', 'infoSpreader'].includes(x.kind)) : null;
    lines.push(L(s, rng, V, vGripe ? `Before you start: ${lc0(vGripe.toYou)}. So convince me.` : `Before you start — give me one reason to keep you over ${other ? n(s, other) : 'everyone else'}.`),
      otherThreat ? (() => { const vr = voicedReason(s, rng, N, otherThreat, 'Because — '); return { sp: N, t: vr.t, alts: vr.alts, ess: true }; })() : L(s, rng, N, memNV ? `${cap(memoryOf(s, memNV, N, V))}. That was real, and you know it.` : `Because I've never once lied to you in here.`),
      P(s, rng, V, rng.chance(0.5) ? 'unsure' : 'agree'));
    extra = 3;
  }
  const gain = 6 + strength * 14 + (getRel(s, V, N).aff > 20 ? 6 : 0) + extra;
  s.memory[V].campaign[N] = clamp((s.memory[V].campaign[N] || 0) + gain, 0, 60);
  let summary;
  const label = { plea: 'makes an emotional plea to', underBus: `throws ${other ? n(s, other) : 'the other nominee'} under the bus with`, deal: 'offers a deal to', tough: 'gets grilled by' }[shape];
  if (lean < 0.05) {
    lines.push(L(s, rng, V, rng.pick([`You have my vote.`, `I'm keeping you. I mean it.`, `I've got you on Thursday.`])), P(s, rng, N, 'agree'));
    const p = addFact(s, { kind: 'promise', holder: V, target: N, what: 'their vote' }); learn(s, p, V, 'self'); learn(s, p, N, V);
    bondEvent(s, N, V, { strategic: 6 }, ctx.day, `${n(s, V)} promised ${n(s, N)} their vote`, false);
    summary = `${n(s, N)} ${label} ${n(s, V)}. ${n(s, V)} promises ${({ M: 'his', F: 'her' })[s.cast[V].gender] || 'their'} vote.`;
  } else if (s.cast[V].social.deception > 58) {
    lines.push(L(s, rng, V, rng.pick([`Of course. I've got you.`, `Don't even worry about it.`, `You're good. Go to sleep.`])), A(`${n(s, N)} leaves relieved. ${n(s, V)} isn't voting that way.`));
    const p = addFact(s, { kind: 'promise', holder: V, target: N, what: 'their vote', truth: false, liar: V }); learn(s, p, V, 'self'); learn(s, p, N, V);
    summary = `${n(s, N)} ${label} ${n(s, V)}. ${n(s, V)} promises ${({ M: 'his', F: 'her' })[s.cast[V].gender] || 'their'} vote — and has no intention of keeping it.`;
  } else {
    lines.push(L(s, rng, V, rng.pick([`I hear you. I honestly don't know yet. I'll tell you before the vote.`, `I'm not going to lie to you. I'm undecided.`, `Let me sleep on it.`])), L(s, rng, N, rng.pick([`That's fair. Just think about it.`, `Okay. That's all I can ask.`, `I'll take undecided over no.`])));
    summary = `${n(s, N)} ${label} ${n(s, V)}, who won't commit either way.`;
  }
  lines.push(...readsBeat(s, rng, N, V, [...noms, ctx.hoh].filter(Boolean), ctx, 1));
  return { type: 'campaign', shape, who: [N, V], where, summary, lines, drama: 1.5 + (facts.length ? 0.6 : 0), tags: ['campaign'], facts };
};

// Endgame jury math. Late in the season, two players go juror by juror: who would vote for whom,
// and why — always from what actually happened between that juror and each of them (who nominated
// or voted out whom, a real friendship moment, an argument that never got fixed).
function juryStanding(s, j, x, day) {
  // From x's own point of view: where x stands with juror j, and why.
  const J = n(s, j);
  const evicter = s.pages.filter(p => p.type === 'nominations' && p.data?.hoh === x && (p.data.finalNominees || p.data.nominees || []).includes(j)).pop();
  const repl = s.pages.filter(p => p.type === 'vetoCeremony' && p.data?.chooser === x && p.data.replacement === j).pop();
  const voted = s.facts.find(f => f.kind === 'vote' && f.holder === x && f.target === j && f.knownBy?.[j]);
  const fight = (s.conflicts || []).find(c => (c.a === j && c.b === x) || (c.a === x && c.b === j));
  const mem = bestMemory(s, x, j, day);
  if (repl) return { score: -3, first: `I named ${J} as the replacement in Week ${repl.week}. ${J} is never voting for me.` };
  if (evicter) return { score: -2, first: `I nominated ${J} in Week ${evicter.week}. That's a hard vote to win back.` };
  if (fight) return { score: -2, first: `${J} and I never fixed what happened on Day ${fight.startedDay}.` };
  if (voted) return { score: -1, first: `${J} knows I voted ${J} out.` };
  if (mem) return { score: 2, first: `${J} is mine. ${cap(memoryOf(s, mem, x, j))}.` };
  return { score: 0, first: `${J} and I barely talked. No idea.` };
}
GAMETALK.juryMath = (s, ctx, rng) => {
  const act = ctx.active;
  const jurors = Object.keys(s.hg).filter(j => s.hg[j].status === 'jury');
  if (act.length > 8 || jurors.length < 1) return null;
  const a = rng.pick(act);
  const b = rng.weighted(act.filter(x => x !== a), x => Math.max(0.2, getRel(s, a, x).trust / 25));
  if (!b || seen(s, `jury:${pairKey(a, b)}`, ctx.day, 2)) return null;
  note(s, `jury:${pairKey(a, b)}`, ctx.day);
  const where = rng.pick(PRIVATE);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are in ${where}, going through the jury one name at a time.`)];
  let aScore = 0, bScore = 0;
  const here = new Set();
  for (const j of rng.shuffle(jurors)) {
    if (lines.length >= 9) break;
    const sa = juryStanding(s, j, a, ctx.day), sb = juryStanding(s, j, b, ctx.day);
    aScore += sa.score; bScore += sb.score;
    const J = n(s, j);
    const la = pickFresh(s, [`${J}? ${sa.first}`, `What about ${J}? ${sa.first}`, `${J} is a tough one. ${sa.first}`, `Then there's ${J}. ${sa.first}`, `Okay, ${J}. ${sa.first}`], here);
    if (!la) continue;
    const lb = pickFresh(s, [sb.first, `For me? ${sb.first}`, `And on my side: ${sb.first}`, `${sb.first} That's my read.`, `Honestly, ${sb.first.charAt(0).toLowerCase() + sb.first.slice(1)}`], here);
    lines.push({ sp: a, t: la, ess: true });
    if (lb) lines.push({ sp: b, t: lb, ess: true });
  }
  if (lines.length < 3) return null;
  const lead = aScore > bScore ? a : bScore > aScore ? b : null;
  lines.push(L(s, rng, b, lead === a ? `So if it's you and me at the end, you win. I'm not thrilled about that.` : lead === b ? `So if it's you and me at the end, I win. Sorry.` : `So it's basically a coin flip between us right now.`));
  bondEvent(s, a, b, { strategic: 2 }, ctx.day, null);
  return { type: 'strategy', shape: 'juryMath', who: [a, b], where, summary: `${n(s, a)} and ${n(s, b)} count jury votes juror by juror${lead ? `; by their math, ${n(s, lead)} would win a final two between them` : '; it comes out even'}.`, lines, drama: 1.7, tags: ['strategy'] };
};

// Late in the season the house reminisces. Two people go back over things that actually happened
// with both of them there — a game they played, a story one of them told, a fight they watched,
// an eviction night — each moment from the season record, each brought up only once per pair.
GAMETALK.memoryLane = (s, ctx, rng) => {
  const act = ctx.active;
  if (act.length > 6) return null;
  const a = rng.pick(act);
  const b = rng.weighted(act.filter(x => x !== a), x => Math.max(0.3, 1 + getRel(s, a, x).aff / 30));
  const small = act.length <= 5;
  if (!b || (!small && seen(s, `lane:${pairKey(a, b)}`, ctx.day, 1))) return null;
  const used = ((s.laneUsed ||= {})[pairKey(a, b)] ||= []);
  const evs = (s.hist?.events || []).filter(e => e.day < ctx.day - 1 && e.who.includes(a) && e.who.includes(b) && !used.includes(e.id) && memoryOf(s, e, a, b));
  const evict = s.pages.filter(p => p.type === 'eviction' && p.day < ctx.day && !used.includes('ev' + p.idx) && s.cast[p.data.evicted]);
  // Competitions they both played.
  const comps = s.pages.filter(p => p.type === 'competition' && p.day < ctx.day && p.data?.result?.ranking?.includes(a) && p.data.result.ranking.includes(b) && !used.includes('c' + p.idx));
  const goneN = Object.keys(s.hg).filter(x => (s.hg[x].status === 'jury' || s.hg[x].status === 'evicted') && !used.includes('g' + x)).length;
  if (evs.length + evict.length + comps.length + (act.length <= 5 ? goneN : 0) < 2) return null;
  note(s, `lane:${pairKey(a, b)}`, ctx.day);
  const A_ = n(s, a), B_ = n(s, b);
  const lines = [A(rng.pick([`${A_} and ${B_} are lying on the backyard turf, looking up at the sky.`, `${A_} and ${B_} are on the kitchen floor with the last of the snacks.`, `${A_} and ${B_} are in the empty Lakeside bedroom, talking across the bunks.`]))];
  const picks = rng.shuffle(evs).slice(0, small ? 5 : 3);
  const here = new Set();
  for (const e of picks) {
    used.push(e.id);
    const m = memoryOf(s, e, a, b);
    const you = m.replace(new RegExp(`^${B_} and I `), 'we ').replace(/^I /, 'I ').replace(new RegExp(`^${B_} `), 'you ').replace(new RegExp(`\\b${B_}\\b`, 'g'), 'you');
    const bare = you.replace(/ on Day \d+$/, '');
    const wk = `Week ${s.feeds.find(f => f.day === e.day)?.week || '?'}`;
    const la = pickFresh(s, [`Do you remember when ${you}?`, `Remember Day ${e.day}? When ${bare}?`, `I was just thinking about Day ${e.day} — ${bare}.`, `${wk}, Day ${e.day}: ${bare}. Do you even remember that?`, `What about the time ${bare}? Day ${e.day}.`, `Day ${e.day}. ${cap(bare)}. Feels like another lifetime.`], here);
    if (!la) continue;
    const back = memoryOf(s, e, b, a);
    const backYou = (back || '').replace(new RegExp(`^${A_} and I `), 'we ').replace(new RegExp(`\\b${A_}\\b`, 'g'), 'you').replace(/ on Day \d+$/, '');
    const feel = e.day <= 10 ? 'That was the first week. We didn\'t know anything.' : getRel(s, b, a).aff > 40 ? 'I think about that more than you know.' : 'It feels like forever ago.';
    const lb = pickFresh(s, [`${cap(backYou)}. ${feel}`, `Of course — ${backYou}. ${feel}`, `How could I forget? ${cap(backYou)}.`, `I remember exactly where I was sitting. ${feel}`, `${feel} ${cap(backYou)}.`], here);
    lines.push({ sp: a, t: la, ess: true });
    if (lb) lines.push({ sp: b, t: lb, ess: true });
  }
  for (const p of rng.shuffle(evict).slice(0, 2)) {
    used.push('ev' + p.idx);
    const E = p.data.evicted;
    const aOn = caseAgainst(s, a, E, p.day)[0], bOn = bestMemory(s, b, E, p.day);
    lines.push({ sp: a, t: `Week ${p.week}, when ${n(s, E)} went home ${p.data.vote ? p.data.vote.replace(' Vote', '') : ''}. ${aOn && aOn.kind !== 'numbers' ? `I don't miss that part. ${aOn.first}` : `I still think about that night.`}`.replace(/\s+/g, ' '), ess: true });
    lines.push({ sp: b, t: bOn ? `I miss ${n(s, E)}. ${cap(memoryOf(s, bOn, b, E))}.` : `${n(s, E)} would have hated how this ended up.`, ess: true });
  }
  // People who are gone: what each of them remembers about that person.
  const gone = Object.keys(s.hg).filter(x => (s.hg[x].status === 'jury' || s.hg[x].status === 'evicted') && !used.includes('g' + x));
  for (const x of rng.shuffle(gone).slice(0, act.length <= 5 ? 3 : 0)) {
    const ma = bestMemory(s, a, x, ctx.day), mb = bestMemory(s, b, x, ctx.day);
    const cb = caseAgainst(s, b, x, ctx.day)[0];
    if (!ma) continue;
    used.push('g' + x);
    const X = n(s, x), MA = cap(memoryOf(s, ma, a, x));
    const la = pickFresh(s, [`I keep thinking about ${X}. ${MA}.`, `I miss ${X}. ${MA}.`, `${X}... ${MA}. That's who ${X} was to me.`], here);
    if (!la) continue;
    lines.push({ sp: a, t: la, ess: true });
    const lb = pickFresh(s, mb ? [`Same. ${cap(memoryOf(s, mb, b, x))}.`, `Me too. ${cap(memoryOf(s, mb, b, x))}.`] : cb && cb.kind !== 'numbers' ? [`Not me. ${cb.first}`, `I don't. ${cb.first}`] : [`I never really got to know ${X}. I wish I had.`], here);
    if (lb) lines.push({ sp: b, t: lb, ess: true });
  }
  const ord = (k) => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][k] || `${k}th`;
  for (const p of rng.shuffle(comps).slice(0, act.length <= 5 ? 3 : 1)) {
    used.push('c' + p.idx);
    const r = p.data.result.ranking, ra = r.indexOf(a) + 1, rb = r.indexOf(b) + 1;
    const name = s.config.competitions?.[p.data.comp]?.name || p.title;
    const what = (p.data.heading || p.title).replace('HoH', 'HOH').replace(' Competition', '');
    lines.push({ sp: a, t: `Week ${p.week}, "${name}." ${ra === 1 ? `I won that ${what}.` : `I finished ${ord(ra)}.`} ${rb === 1 ? 'And you won it.' : `You were ${ord(rb)}.`}`, ess: true });
    lines.push({ sp: b, t: rb === 1 ? `Still my favorite day in here. Week ${p.week}, "${name}" — I'll never forget it.` : rb < ra ? `I beat you in "${name}" and you've never let me forget that you were close.` : `Don't remind me about "${name}." I was ${ord(rb)} and I wanted to disappear.`, ess: true });
  }
  if (lines.length < 3) return null;
  bondEvent(s, a, b, { fun: 2, intimacy: 2 }, ctx.day, null);
  return { type: 'friendship', shape: 'memoryLane', who: [a, b], where: 'house', summary: `${A_} and ${B_} look back on the season — ${picks.map(e => `Day ${e.day}`).concat(evict.slice(0, 0)).join(', ')}${evict.length ? ' and the eviction nights' : ''}.`, lines, drama: 1.1, tags: ['friendship'] };
};

// "After this is over..." — people talking about their lives outside, from their own profiles:
// why they came, who's waiting at home, what they'll do first, where they're from. Each person
// shares each part of their life on the feeds once; after that, they've said it.
GAMETALK.future = (s, ctx, rng) => {
  const act = ctx.people;
  if (act.length > 10 || ctx.day < 30) return null;
  const said = (s.futureSaid ||= {});
  const facets = (id) => {
    const p = s.profiles?.[id] || {};
    const out = [];
    if (p.whyWin && !said[id + ':why']) out.push({ k: 'why', t: `If I win, the money goes ${/^to /.test(p.whyWin) ? p.whyWin.replace(/^to /, 'to one thing: ') : 'to ' + p.whyWin}. ${rng.pick(['That\'s the whole reason I\'m here.', 'I think about it every single comp.', 'I haven\'t said that to many people in here.'])}` });
    if (p.family && !said[id + ':family']) out.push({ k: 'family', t: `The first thing I do when I walk out? Find ${p.family.split(';')[0].replace(/\b(his|her|their)\b/g, 'my').replace(/^(a|an) /, 'my ')}. ${rng.pick(['I don\'t care about anything else.', 'Then I sleep for a week.', 'I\'ve been planning what I\'ll say since Day 1.'])}` });
    if (p.hometown && !said[id + ':home']) out.push({ k: 'home', t: `You have to come to ${p.hometown.split(',')[0]}. I'll show you everything — it's nothing like you'd think.` });
    if (p.occupation && !said[id + ':job']) out.push({ k: 'job', t: `Going back to being a ${p.occupation.replace(/^(a|an) /, '')} after this is going to be so weird.` });
    return out;
  };
  const a = rng.pick(act.filter(x => facets(x).length));
  if (!a) return null;
  const b = rng.weighted(act.filter(x => x !== a), x => Math.max(0.3, 1 + getRel(s, a, x).aff / 25));
  if (!b || seen(s, `future:${pairKey(a, b)}`, ctx.day, 2)) return null;
  note(s, `future:${pairKey(a, b)}`, ctx.day);
  const fa = facets(a).slice(0, 2), fb = facets(b).slice(0, 1);
  const lines = [A(rng.pick([`${n(s, a)} and ${n(s, b)} are on the patio, talking about life after the house.`, `Late at night, ${n(s, a)} and ${n(s, b)} start talking about what happens after this.`, `${n(s, a)} and ${n(s, b)} are lying in the backyard, talking about home.`]))];
  for (const f of fa) { said[a + ':' + f.k] = ctx.day; lines.push({ sp: a, t: f.t, ess: true }); lines.push(P(s, rng, b, 'sympathy')); }
  for (const f of fb) { said[b + ':' + f.k] = ctx.day; lines.push({ sp: b, t: f.t, ess: true }); }
  bondEvent(s, a, b, { intimacy: 3 }, ctx.day, null);
  return { type: 'personal', shape: 'future', who: [a, b], where: 'house', summary: `${n(s, a)} and ${n(s, b)} talk about life after the show — ${fa.map(f => ({ why: `what ${n(s, a)} would do with the money`, family: `who ${n(s, a)} will see first`, home: `${n(s, a)}'s hometown`, job: `${n(s, a)}'s job back home` })[f.k]).join(' and ')}.`, lines, drama: 0.9, tags: ['personal'] };
};
