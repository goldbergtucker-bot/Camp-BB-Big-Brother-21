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

const n = (s, id) => s.cast[id].nickname;
const L = (s, rng, id, t, o) => ({ sp: id, t: say(s, rng, id, t, { bare: true, ...o }) });
const P = (s, rng, id, intent, vars) => ({ sp: id, t: phrase(s, rng, id, intent, vars) });
const A = (t) => ({ sp: null, t });
const PRIVATE = ['the storage room', 'the Canoe bedroom', 'the hammock', 'the Lakeside bedroom', 'the backyard swing', 'the bathroom', 'the HOH stairs', 'the pantry'];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// A reason, in the speaker's words, with variety.
export function reasonLine(s, rng, v, t) {
  const g = s.memory[v].grudges[t] || 0, r = getRel(s, v, t), th = threatOf(s, t), T = n(s, t);
  const w = s.cast[t].record ? 0 : 0;
  if (believesTargeted(s, v, t) > 0.5) return rng.pick([`${T} has my name in their mouth. I've heard it twice now`, `I know for a fact ${T} wants me gone`, `It's me or ${T}. I heard what ${T} said about me`]);
  if (g > 35) return rng.pick([`After what ${T} did, I'm not letting that go`, `I haven't forgotten what ${T} did. I won't`, `${T} made it personal first`]);
  if (r.aff < -30) return rng.pick([`I honestly can't stand being in a room with ${T}`, `Every conversation with ${T} makes my skin crawl`, `I'm done pretending to like ${T}`]);
  if (th.comp > 0.55) return rng.pick([`${T} keeps winning, and we will never beat ${T} at the end`, `If ${T} makes it to the final three, ${T} wins every comp left`, `${T} is a comp machine. We can't let that get to jury`]);
  if (th.social > 0.55) return rng.pick([`${T} is tight with literally everybody`, `Everyone tells ${T} everything. That's dangerous`, `${T} would win a jury vote in a landslide`]);
  if (r.trust < 25) return rng.pick([`I don't trust ${T} as far as I can throw them`, `${T} tells every person something different`, `I've caught ${T} in two lies already`]);
  return rng.pick([`${T} isn't with us and never will be`, `${T} is floating, and floaters make it to the end`, `Nobody's going to fight for ${T}. It's clean`]);
}

export { factFor } from './knowledge.js';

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
    const T = rankTargets(s, rng, a, others).map(x => x.id).find(x => !seen(s, `tgt:${pairKey(a, b)}:${x}`, ctx.day, 5));
    if (!T) return null;
    note(s, `tgt:${pairKey(a, b)}:${T}`, ctx.day);
    setTargetFact(s, a, T);
    const opener = rng.pick([`Okay, I need to know who you're thinking.`, `Can I be honest with you about something?`, `I think we need to start talking about ${n(s, T)}.`, `Who's your number one right now? Be real.`, `I've been up all night thinking about this.`, `Don't freak out, but I've made a decision.`]);
    const lines = [A(`${n(s, a)} and ${n(s, b)} slip into ${where}.`), L(s, rng, a, opener), L(s, rng, a, `It's ${n(s, T)}. ${cap(reasonLine(s, rng, a, T))}.`, { mood: 'whisper' })];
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
      lines.push(P(s, rng, b, 'agree'), L(s, rng, b, rng.pick([`We just need the numbers. Who else is in?`, `Then we need ${n(s, T)} on the block before jury.`, `I'll start planting seeds tomorrow.`])));
      s.memory[b].pitches[T] = clamp((s.memory[b].pitches[T] || 0) + 10, 0, 60);
      bondEvent(s, a, b, { strategic: 5 }, ctx.day, `agreed to target ${n(s, T)} together`); outcome = 'agree';
    } else {
      const alt = rankTargets(s, rng, b, others.filter(x => x !== T))[0]?.id;
      lines.push(P(s, rng, b, 'unsure'), alt ? L(s, rng, b, `Honestly? I'd rather go after ${n(s, alt)}. ${cap(reasonLine(s, rng, b, alt))}.`) : P(s, rng, b, 'deflect'), L(s, rng, a, rng.pick([`Okay. Both stay on the table.`, `Fine. Let's see what the Veto does.`, `I can live with that, for now.`])));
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
    return { type: 'strategy', shape: 'target', who: [a, b], where, summary: `In ${where}, ${n(s, a)} tells ${n(s, b)} that ${n(s, T)} has to go — ${n(s, a)} ${reasonFor(s, a, T)}. ${outcome === 'agree' ? `${n(s, b)} is on board.` : outcome === 'fakeAgree' ? `${n(s, b)} pretends to agree but is secretly close with ${n(s, T)}.` : outcome === 'disagree' ? `${n(s, b)} refuses — ${n(s, b)} is close with ${n(s, T)}.` : `${n(s, b)} isn't sold and floats a different name.`}${promise ? ' They promise each other safety.' : ''}`, lines, drama: 1.6 + (outcome === 'fakeAgree' ? 1 : 0), tags: ['strategy'], target: T };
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
    return { type: 'strategy', shape: 'votes', who: [a, b], where, summary: `${n(s, a)} and ${n(s, b)} count votes to evict ${n(s, T)}: they think they have ${ours.length} of ${voters.length}${unsure.length ? `, with ${unsure.slice(0, 2).map(x => n(s, x)).join(' and ')} uncertain` : ''}.`, lines, drama: 1.7, tags: ['strategy', 'campaign'], target: T };
  },

  hoh(s, ctx, rng, a, b, where) {
    const h = ctx.hoh;
    const guessA = rankTargets(s, rng, h, ctx.active.filter(x => x !== h)).map(x => x.id).filter(x => x !== a).slice(0, 2);
    const safeA = getRel(s, h, a).aff > 30;
    const lines = [A(`${n(s, a)} and ${n(s, b)} are lying on a bed in ${where}, staring at the ceiling.`), L(s, rng, a, `So who does ${n(s, h)} put up?`), L(s, rng, b, `If I had to bet? ${guessA.map(x => n(s, x)).join(' and ')}.`), L(s, rng, a, safeA ? `${n(s, h)} won't put me up. I'm almost sure.` : `I'm not sure I'm safe. ${n(s, h)} barely talks to me.`, { mood: safeA ? 'neutral' : 'sad' }), P(s, rng, b, safeA ? 'agree' : 'comfort')];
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
    lines.push(L(s, rng, v, ctx.phase === 'preNoms' ? rng.pick([`So. Have you thought about noms?`, `I'm not going to tell you what to do, but…`, `Can I give you my two cents?`]) : rng.pick([`If the Veto gets used, have you thought about who goes up?`, `So, Veto meeting. What's the plan if it gets used?`])), L(s, rng, v, `${n(s, T)}. ${cap(reasonLine(s, rng, v, T))}.`), hohAgrees ? P(s, rng, H, 'agree') : P(s, rng, H, 'disagree'));
    const plan = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.holder === H && f.week === s.weekIndex);
    if (plan && trust > 60 && rng.chance(0.5) && plan.target !== v) {
      learn(s, plan, v, H); facts.push(plan.id);
      lines.push(L(s, rng, H, plan.backdoor ? `Don't repeat this: the real target is ${n(s, plan.target)}. If the Veto comes off, ${n(s, plan.target)} goes up.` : `It's ${n(s, plan.target)}. That's the plan. Don't make me regret telling you.`, { mood: 'whisper' }));
    } else if (!hohAgrees) lines.push(L(s, rng, H, rng.pick([`Why are you so set on ${n(s, T)}?`, `That's the third time today someone's said that name. It's starting to feel coordinated.`, `I'll think about it. No promises.`])));
    bondEvent(s, H, v, { strategic: 1 }, ctx.day, null);
    summary = `${n(s, v)} visits HOH ${n(s, H)} and pushes for ${n(s, T)}. ${hohAgrees ? `${n(s, H)} is receptive` : `${n(s, H)} pushes back`}${facts.length ? ` — and ${n(s, H)} reveals the real plan` : ''}.`;
  }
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
  const [base, third] = rng.pick(GRIPES);
  const opener = rng.pick([`Is it just me, or does ${n(s, c)} ${base}?`, `Can we talk about how ${n(s, c)} ${third.replace(/^got/, 'gets')}?`, `Okay, I need to vent about ${n(s, c)}.`]);
  lines.push(L(s, rng, a, opener));
  if (opener.startsWith('Okay')) lines.push(L(s, rng, a, `${n(s, c)} ${third}.`));
  const likesC = getRel(s, b, c).aff > 40;
  lines.push(likesC ? L(s, rng, b, `I don't know. I like ${n(s, c)}.`) : P(s, rng, b, 'agree'));
  if (!likesC) { (s.memory[b].annoy ||= {})[c] = ((s.memory[b].annoy[c]) || 0) + 1; bondEvent(s, a, b, { fun: 1 }, ctx.day, null); }
  return { type: 'gossip', who: [a, b], about: c, where, summary: `${n(s, a)} and ${n(s, b)} vent about ${n(s, c)}, who ${third}${likesC ? ` — though ${n(s, b)} defends ${n(s, c)}` : ''}.`, lines, drama: 1, tags: ['gossip'] };
};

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
  const lines = [A(`${al.name} — ${mem.map(m => n(s, m)).join(', ')} — squeeze into ${where}.`), L(s, rng, lead, rng.pick([`Two minutes, before somebody comes looking.`, `Okay, quick check-in.`, `Everyone shut the door. Who are we doing this week?`])), L(s, rng, lead, `I say ${n(s, T)}. ${cap(reasonLine(s, rng, lead, T))}.`)];
  const dissent = others.find(m => protectOf(s, m, T) > 0.35);
  for (const m of mem) { setTargetFact(s, m, T); for (const f of s.facts) if (f.kind === 'targetOf' && f.holder === m && !f.retired) for (const o of mem) learn(s, f, o, m); }
  let summary;
  if (dissent) {
    lines.push(L(s, rng, dissent, `I'm not comfortable with ${n(s, T)}. Can we look at ${backup ? n(s, backup) : 'anyone else'}?`), L(s, rng, lead, `Then convince me.`), P(s, rng, dissent, 'unsure'), A(`An awkward silence. The meeting breaks up without a clear answer.`));
    s.memory[dissent].secretsToTell = (s.memory[dissent].secretsToTell || []).concat([{ to: T, factHolder: lead }]);
    al.loyalty[dissent] = clamp((al.loyalty[dissent] ?? 60) - 10, 0, 100);
    summary = `${al.name} (${mem.map(m => n(s, m)).join(', ')}) meets. ${n(s, lead)} pushes ${n(s, T)}, but ${n(s, dissent)} resists and suggests ${backup ? n(s, backup) : 'someone else'}. The group leaves without agreeing.`;
  } else {
    const second = others[0];
    lines.push(P(s, rng, second, 'agree'));
    if (others[1]) lines.push(L(s, rng, others[1], backup ? `And if ${n(s, T)} wins the Veto, it's ${n(s, backup)}. Everybody agree?` : `Nobody say a word about this outside this room.`));
    lines.push(A('Hands in. Then they leave one at a time so nobody notices.'));
    for (const m of mem) al.loyalty[m] = clamp((al.loyalty[m] ?? 60) + 3, 0, 100);
    summary = `${al.name} (${mem.map(m => n(s, m)).join(', ')}) meets and agrees on ${n(s, T)}${backup ? `, with ${n(s, backup)} as the backup` : ''}.`;
  }
  for (const a of mem) for (const b of mem) if (a < b) bondEvent(s, a, b, { strategic: 2 }, ctx.day, null);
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
    lines.push(L(s, rng, N, `Look at the two of us. ${cap(reasonLine(s, rng, N, other))}.`));
    if (dirt) { learn(s, dirt, V, N); facts.push(dirt.id); lines.push(L(s, rng, N, `And you should know — ${factFor(s, dirt, N, V)}.`, { mood: 'whisper' }), P(s, rng, V, 'infoReact')); if (dirt.target === V) { addGrudge(s, V, other, 20, 'is targeting them', ctx.day); extra += 8; } }
    else lines.push(L(s, rng, N, `If ${n(s, other)} stays, ${n(s, other)} comes after you. Not me — you.`), P(s, rng, V, 'unsure'));
    s.memory[V].pitches[other] = clamp((s.memory[V].pitches[other] || 0) + 6, 0, 60);
    extra += 4;
  } else if (shape === 'deal') {
    const offer = rng.pick([`If you keep me, I will never put you up. Not once.`, `Keep me, and I'm your vote next week. And the week after.`, `I'll give you everything I hear. Everything. You'll know this house better than anyone.`]);
    lines.push(L(s, rng, N, offer), P(s, rng, V, 'infoReact'), L(s, rng, N, `I'm serious. Write it down if you want.`));
    const p = addFact(s, { kind: 'promise', holder: N, target: V, what: 'safety' }); learn(s, p, N, 'self'); learn(s, p, V, N);
    bondEvent(s, V, N, { strategic: 3 }, ctx.day, `${n(s, N)} offered a deal for ${n(s, V)}'s vote`, false);
    extra = 5;
  } else {
    lines.push(L(s, rng, V, `Before you start — give me one reason to keep you over ${other ? n(s, other) : 'everyone else'}. One.`), L(s, rng, N, rng.pick([`Because I'm the only one in this house who's never lied to you.`, `Because ${other ? n(s, other) : 'they'} will beat you in a comp, and I won't.`, `Because you and I have something real, and you know it.`])), P(s, rng, V, rng.chance(0.5) ? 'unsure' : 'agree'));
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
  return { type: 'campaign', shape, who: [N, V], where, summary, lines, drama: 1.5 + (facts.length ? 0.6 : 0), tags: ['campaign'], facts };
};
