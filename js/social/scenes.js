// Social interaction engine. Each day the house produces a chronological series of scenes.
// A scene is a real simulated interaction: chosen from who is around, what is happening in the
// game, and each houseguest's personality and relationships. Every scene CHANGES the state —
// relationships, trust, grudges, mood, knowledge, promises, alliances, popularity — and those
// changes feed directly into nominations, Veto use, votes and the jury.
import { clamp } from '../core/util.js';
import { pronounsOf } from '../core/pronouns.js';
import { activeIds, rankTargets, targetScore, protectOf, threatOf, reasonFor } from '../game/minds.js';
import { romanceScene } from './life.js';
import { planBeats } from './planscenes.js';
import { irritate, logEvent, eventsKnown, wrongsBy, momentsBetween, recordScene } from './history.js';
import { caseAgainst, ownReason } from '../game/case.js';
import { adjust, addGrudge, addDebt, getRel } from './relationships.js';
import { alliancesOf, makeAlliance, allianceName, shakeLoyalty } from './alliances.js';
import { addFact, learn, knows, setTargetFact, believesTargeted, factText } from './knowledge.js';
import { bump } from '../analytics/popularity.js';
import { say, fill } from '../narrative/voice.js';
import { lifeScene } from './life.js';
import { GAMETALK } from './gametalk.js';
import { conflictDay, raiseConflict } from './conflicts.js';
import { bondEvent } from './bonds.js';
import { diarySession } from '../narrative/diary.js';
import { tickerDay } from './ticker.js';
import { validateFeedEntry, validateDiary, inHouse } from '../game/continuity.js';
import { freshRng, repetitive, remember, noteRejected, pruneMemory, staleLine, dropRecycled, claimEntry } from './feedmemory.js';
import { freshenEntry } from './variety.js';
import { openConflicts } from './conflicts.js';
import { conversation, groupTalk, inventedActivity } from './convo.js';
import { validateEntry, logFeedProblem, houseStateEntry } from './feedcheck.js';
import { purgeScope } from '../narrative/registry.js';

const n = (s, id) => s.cast[id].nickname;
const mutual = (s, a, b) => Math.min(getRel(s, a, b).aff, getRel(s, b, a).aff);
const has = (s, id, t) => s.cast[id].traits.includes(t);
const mood = (s, id, d) => { const m = s.memory[id]; if (m) m.mood = clamp(m.mood + d, -100, 100); };
// Camp Comeback members live in the house — but only once the twist is revealed at the first live
// eviction. Until then, the Night 1 loser is sequestered and out of sight.
// Who can appear in today's scenes comes from the continuity record (js/game/continuity.js), not
// from the cast list: active houseguests, plus Camp Comeback members only while they are living in
// the house under BB21 rules (after the reveal, until the Camp Comeback competition).
const socialPool = (s, day) => Object.keys(s.hg).filter(id => (s.hg[id].status === 'active' || s.hg[id].status === 'comeback') && inHouse(s, id, day));

const ROOMS = ['the kitchen', 'the backyard couches', 'the hammock', 'the pool', 'the Lakeside bedroom', 'the Canoe bedroom', 'the Campfire room', 'the lounge', 'the gym', 'the pool table', 'the bathroom', 'the storage room', 'the backyard swing'];
const PRIVATE = ['the storage room', 'the Canoe bedroom', 'the hammock', 'the Lakeside bedroom', 'the backyard swing', 'the bathroom', 'the HOH room'];

// --------------------------------------------------------------------------
// Builders for lines
function mk(s, rng, game = false) {
  const L = (id, text, opts = {}) => ({ sp: id, t: say(s, rng, id, text, { game, ...opts }) });
  const A = (text) => ({ sp: null, t: text });
  return { L, A };
}
function reasonSpeech(s, v, t) {
  const c = caseAgainst(s, v, t)[0];
  if (c && c.kind !== 'numbers') return c.first.replace(/[.!]$/, '');
  const r = reasonSpeechRaw(s, v, t);
  return r.charAt(0).toUpperCase() + r.slice(1);
}
function reasonSpeechRaw(s, v, t) {
  const g = s.memory[v].grudges[t] || 0, r = getRel(s, v, t), th = threatOf(s, t), T = n(s, t);
  if (believesTargeted(s, v, t) > 0.5) return `${T} is coming after me, I know it`;
  if (g > 35) return `after what ${T} did, I'm not letting that go`;
  if (r.aff < -30) return `I honestly can't stand ${T}`;
  if (th.comp > 0.55) return `${T} keeps winning comps and we can't beat them at the end`;
  if (th.social > 0.55) return `${T} is tight with literally everybody`;
  if (r.trust < 25) return `I don't trust ${T} as far as I can throw them`;
  return `${T} isn't with us and never will be`;
}

// What y did to x, phrased from x's point of view ('me') or about x (third person).
function grievance(s, x, y, firstPerson) {
  const log = s.memory[x].log.filter(l => l.type === 'grudge' && l.other === y);
  const r = log.length ? log[log.length - 1].reason : null;
  if (!r) return null;
  const [obj, poss] = firstPerson ? ['me', 'my'] : [pronounsOf(s.cast[x]).object, pronounsOf(s.cast[x]).determiner];
  return r.replace(/\bthem\b/g, obj).replace(/\btheir\b/g, poss);
}

// --------------------------------------------------------------------------
// Day context
function context(s, day) {
  const ws = s.weekState || {};
  const weekPages = s.pages.filter(p => p.week === s.weekIndex);
  const did = (t) => weekPages.some(p => p.type === t);
  const ctx = {
    day, week: s.weekIndex, hoh: ws.hoh, noms: (ws.nominees || []).slice(), vetoHolder: ws.vetoHolder, plan: ws.plan,
    ceremonyDone: did('vetoCeremony'), nomsDone: did('nominations'), haveNots: ws.haveNots || [],
    todays: s.pages.filter(p => p.day === day && p.week === s.weekIndex),
    todaysAll: s.pages.filter(p => p.day === day),
    yesterday: s.pages.filter(p => p.day === day - 1),
    active: activeIds(s).filter(id => inHouse(s, id, day)), people: socialPool(s, day),
  };
  ctx.lastEvicted = s.departures[s.departures.length - 1] || null;
  ctx.used = {};
  ctx.phase = !ctx.hoh ? 'preHoh' : !ctx.nomsDone ? 'preNoms' : !ctx.ceremonyDone ? 'preVeto' : 'campaign';
  ctx.sad = ctx.people.filter(id => s.memory[id].mood < -30);
  return ctx;
}

// --------------------------------------------------------------------------
// Scene implementations. Each returns an entry or null if it can't happen right now.
export const SCENES = {};
SCENES.convo = (s, ctx, rng, slot) => conversation(s, rng, ctx, slot);
SCENES.groupTalk = (s, ctx, rng, slot) => groupTalk(s, rng, ctx, slot);
SCENES.invented = (s, ctx, rng, slot) => inventedActivity(s, rng, ctx, slot);

const FOODS = ['a cheeseburger', 'pad thai', 'my mom\'s enchiladas', 'a giant slice of pizza', 'sushi', 'hot wings', 'a real cup of coffee', 'tacos from the place by my house', 'ice cream', 'fried chicken'];
const FAMILY = ['mom', 'dad', 'sister', 'little brother', 'grandma', 'best friend', 'cousins', 'roommate'];
const DREAMS = ['paying off my parents\' house', 'buying a boat and never answering emails again', 'opening my own place', 'killing my student loans', 'taking my whole family to Italy', 'a food truck. Don\'t laugh'];
const CAMP = ['I got lost on a canoe trip for like four hours', 'a raccoon stole my entire bag of candy', 'I had a camp girlfriend for exactly one week', 'I set my marshmallow on fire and threw it at a counselor', 'we did a talent show and I fell off the stage'];
const LISTEN = ['No way.', 'Stop, that\'s hilarious.', 'Same, honestly.', 'Wait, really?', 'I love that.', 'That\'s so random.', 'Okay, that\'s amazing.', 'Ha! Classic.'];

SCENES.smalltalk = (s, ctx, rng) => {
  const ppl = ctx.people;
  const a = rng.pick(ppl);
  const b = rng.weighted(ppl.filter(x => x !== a), x => Math.max(0.3, 1 + getRel(s, a, x).aff / 30));
  if (!b) return null;
  const { L, A } = mk(s, rng);
  const topic = rng.int(0, 4);
  let lines, summary;
  if (topic === 0) {
    const f = rng.pick(FOODS); const f2 = rng.pick(FOODS.filter(x => x !== f));
    lines = [L(a, `I would do {sw} unspeakable things for ${f} right now.`), L(b, `Don't. I've been thinking about ${f2} since Tuesday.`), L(a, 'Whoever wins the next luxury comp, I swear, we are begging production.'), L(b, rng.pick(LISTEN), { bare: true })];
    summary = `${n(s, a)} and ${n(s, b)} torture each other describing the food they miss.`;
  } else if (topic === 1) {
    const fam = rng.pick(FAMILY);
    lines = [L(a, `My ${fam} is definitely watching this yelling at the TV.`), L(b, `What would they be yelling?`), L(a, `Probably "stop trusting everybody." Every single day.`), L(b, rng.pick(['Mine would say the same thing.', 'Ha, they might be right.', 'You do trust everybody though.']))];
    summary = `${n(s, a)} tells ${n(s, b)} about their ${fam} back home and what they'd think of the game so far.`;
  } else if (topic === 2) {
    const d = rng.pick(DREAMS);
    lines = [L(b, 'What are you doing with the money if you win?'), L(a, `Honestly? ${d}.`), L(b, rng.pick(LISTEN), { bare: true }), L(b, `Okay, I'm rooting for you. Just not against me.`)];
    summary = `${n(s, b)} asks ${n(s, a)} what they would do with the $500,000; ${n(s, a)} says ${d}.`;
  } else if (topic === 3) {
    const c = rng.pick(CAMP);
    lines = [L(a, `Real summer camp story: ${c}.`), L(b, rng.pick(LISTEN), { bare: true }), L(b, 'This house is that, except everyone wants to send you home.'), A(`${n(s, a)} laughs.`)];
    summary = `${n(s, a)} tells ${n(s, b)} a childhood summer camp story (${c}).`;
  } else {
    lines = [L(a, `Who was snoring last night? Be honest.`), L(b, rng.pick(['Not me.', 'Absolutely not me.', 'I plead the fifth.'])), L(a, `It sounded like a chainsaw. In the ${rng.pick(['Lakeside', 'Canoe', 'Campfire'])} room. I didn't sleep.`), L(b, `We should set up a camera. Oh wait.`)];
    summary = `${n(s, a)} and ${n(s, b)} try to figure out who has been snoring in the bedrooms.`;
  }
  adjust(s, a, b, rng.float(1.5, 4), 1); adjust(s, b, a, rng.float(1, 3.5), 1);
  return { type: 'chat', who: [a, b], where: rng.pick(ROOMS.slice(0, 9)), summary, lines, drama: 0.5 };
};

SCENES.cooking = (s, ctx, rng) => {
  const ppl = ctx.people;
  const cook = rng.weighted(ppl, id => 1 + (has(s, id, 'friendly') ? 2 : 0) + (has(s, id, 'loyal') ? 1 : 0));
  const eaters = rng.sample(ppl.filter(x => x !== cook), Math.min(ppl.length - 1, rng.int(2, 4)));
  if (eaters.length < 2) return null;
  const { L, A } = mk(s, rng);
  const meal = rng.pick(['chicken stir fry', 'a giant pot of pasta', 'breakfast tacos', 'turkey burgers', 'pancakes for the whole house', 'chili', 'fried rice', 'banana bread']);
  const lines = [A(`${n(s, cook)} is cooking ${meal}.`), L(eaters[0], 'That smells unreal.'), L(cook, `It'll be ready in ten. Somebody set the table.`)];
  const hn = eaters.find(e => ctx.haveNots.includes(e));
  if (hn) { lines.push(L(hn, `And I get to watch you eat it while I have slop. Love that for me.`, { mood: 'sad' })); lines.push(L(cook, `I'll save you some for when you're off slop. Promise.`)); adjust(s, hn, cook, 3, 2); }
  else lines.push(L(eaters[1], rng.pick([`You're the MVP of this house.`, `I'm marrying whoever cooks like this.`, `Okay chef!`])));
  for (const e of eaters) { adjust(s, e, cook, rng.float(2, 4), 1.5); }
  bump(s, cook, 0.2, 'Cooked for the house');
  return { type: 'cooking', who: [cook, ...eaters], where: 'the kitchen', summary: `${n(s, cook)} cooks ${meal} for ${eaters.map(e => n(s, e)).join(', ')}${hn ? `; ${n(s, hn)} complains about being stuck on slop` : ''}.`, lines, drama: 0.4 };
};

SCENES.workout = (s, ctx, rng) => {
  const fit = ctx.people.filter(id => s.cast[id].comp.physical + s.cast[id].comp.endurance > 115 || has(s, id, 'competitive'));
  if (fit.length < 2) return null;
  const [a, b] = rng.sample(fit, 2);
  const { L, A } = mk(s, rng);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are working out in the backyard gym.`), L(a, rng.pick([`Endurance comp is coming. I can feel it.`, `If it's a wall comp I'm hanging till Christmas.`, 'Ten more. Come on.'])), L(b, rng.pick([`You say that every week.`, `Everybody's gonna want us gone if we keep winning, you know that, right?`, `I'm dying. My arms are noodles.`]))];
  adjust(s, a, b, 2.5, 1.5); adjust(s, b, a, 2.5, 1.5);
  return { type: 'workout', who: [a, b], where: 'the gym', summary: `${n(s, a)} and ${n(s, b)} work out together and talk about the next competition.`, lines, drama: 0.4 };
};

SCENES.hangout = (s, ctx, rng) => {
  const ppl = ctx.people;
  const k = Math.min(ppl.length, rng.int(3, 5));
  const grp = rng.sample(ppl, k, id => 1 + s.cast[id].social.social / 50);
  if (grp.length < 3) return null;
  const { L, A } = mk(s, rng);
  const clown = grp.find(id => has(s, id, 'funny')) || grp[0];
  const where = rng.pick(['the pool', 'the backyard couches', 'the hammock area', 'the kitchen counter']);
  const mate = grp.find(x => x !== clown);
  const mate2 = grp.filter(x => x !== clown)[1] || mate;
  const bits = [
    [`If this house was a real camp, ${n(s, mate)} would be the counselor who confiscates everyone's candy.`, `Excuse me?? I would share the candy.`],
    [`Let's rank everybody by who would survive a horror movie.`, `${n(s, clown)} dies first. Trips over nothing.`],
    [`I'm starting a talent show. ${n(s, mate2)}, you're opening.`, `My talent is sleeping through Big Brother waking us up.`],
    [`Okay, what's everybody's walk-out song when they win?`, `Something dramatic. Like opera.`],
    [`Hot take: the hammock is the best room in the house.`, `That's not a room. That's a hammock.`],
  ];
  const [x, y] = rng.pick(bits);
  const lines = [A(`${grp.map(id => n(s, id)).join(', ')} are hanging out at ${where}.`), L(clown, x), L(mate, y), A('The group cracks up.')];
  for (const a of grp) for (const b of grp) if (a !== b) adjust(s, a, b, rng.float(0.5, 2), 0.5);
  if (has(s, clown, 'funny')) bump(s, clown, 0.4, 'Kept the house laughing');
  return { type: 'hangout', who: grp, where, summary: `${grp.map(id => n(s, id)).join(', ')} hang out at ${where} joking around; ${n(s, clown)} has everyone laughing.`, lines, drama: 0.5 };
};

SCENES.lateNightTalk = (s, ctx, rng) => {
  const ppl = ctx.people;
  const pairs = [];
  for (const a of ppl) for (const b of ppl) if (a < b && mutual(s, a, b) > 25) pairs.push([a, b]);
  if (!pairs.length) return null;
  const [a, b] = rng.weighted(pairs, ([x, y]) => mutual(s, x, y));
  const { L, A } = mk(s, rng);
  const fam = rng.pick(FAMILY);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are lying in the dark in ${rng.pick(['the Lakeside bedroom', 'the hammock', 'the Canoe bedroom'])}, talking quietly.`),
    L(a, `Can I tell you something real? I didn't think I'd miss my ${fam} this much.`, { mood: 'sad' }),
    L(b, `Same. Some days this place feels like a year.`),
    L(a, `I'm glad you're here though. For real. Game aside.`),
    L(b, `Game aside. ${getRel(s, b, a).aff > 50 ? "You're my person in here." : "Yeah. Me too."}`)];
  adjust(s, a, b, rng.float(3, 7), rng.float(2, 5)); adjust(s, b, a, rng.float(3, 7), rng.float(2, 5));
  mood(s, a, 6); mood(s, b, 6);
  return { type: 'bonding', who: [a, b], where: 'late night', summary: `${n(s, a)} and ${n(s, b)} have a heart-to-heart late at night about home and their friendship outside the game.`, lines, drama: 0.8 };
};

SCENES.joke = (s, ctx, rng) => {
  const funny = ctx.people.filter(id => has(s, id, 'funny') || (s.cast[id].voice?.humor ?? 40) > 65);
  if (!funny.length) return null;
  const a = rng.pick(funny);
  const b = rng.weighted(ctx.people.filter(x => x !== a), x => 1 + Math.max(0, getRel(s, a, x).aff) / 25);
  const { L, A } = mk(s, rng);
  const bit = rng.pick([
    [`Ladies and gentlemen, the ${n(s, b)} cooking show. Today: burning toast.`, 'It was ONE time.'],
    [`${n(s, b)}, you walk like you're always about to win a comp. Relax.`, `I AM always about to win a comp.`],
    [`I'm putting ${n(s, b)} on the block for crimes against the dishwasher.`, `The dishwasher was already broken!`],
    [`I made ${n(s, b)} a merit patch. It says "Most Likely To Cry At The Veto Meeting."`, `That's slander. Accurate, but slander.`],
  ]);
  const thinSkin = s.cast[b].social.temperament < 30 && getRel(s, b, a).aff < 10;
  const lines = [L(a, bit[0], { bare: true }), thinSkin ? L(b, `Okay, that's not funny.`, { mood: 'angry' }) : L(b, bit[1], { bare: true }), A(thinSkin ? `${n(s, b)} walks off. ${n(s, a)} looks around: "What did I say?"` : 'Everyone nearby laughs.')];
  if (thinSkin) { adjust(s, b, a, -6, -3); addGrudge(s, b, a, 6, 'made fun of them', ctx.day); }
  else { adjust(s, b, a, 3, 1); adjust(s, a, b, 2, 0); bump(s, a, 0.5, 'Funny moment'); }
  return { type: 'joke', who: [a, b], where: rng.pick(ROOMS.slice(0, 8)), summary: thinSkin ? `${n(s, a)} teases ${n(s, b)}, who doesn't find it funny and walks away.` : `${n(s, a)} roasts ${n(s, b)} and gets the room laughing.`, lines, drama: thinSkin ? 1.5 : 0.6 };
};

SCENES.chores = (s, ctx, rng) => {
  const a = rng.pick(ctx.people);
  const b = rng.pick(ctx.people.filter(x => x !== a));
  if (!b) return null;
  const { L, A } = mk(s, rng);
  const chore = rng.pick(['doing a mountain of dishes', 'cleaning the bathroom', 'folding laundry', 'scrubbing the pots', 'organizing the storage room']);
  const lazy = has(s, b, 'lazy');
  const lines = [A(`${n(s, a)} is ${chore}.`), L(a, lazy ? `${n(s, b)}, you wanna help, or...?` : `Thanks for helping, seriously.`), L(b, lazy ? `I'm emotionally helping.` : `Somebody had to.`)];
  if (lazy) { adjust(s, a, b, -3, -1); irritate(s, a, b, 2, ctx.day, `sat and watched while ${n(s, a)} was ${chore}, and joked about "emotionally helping"`, 'the kitchen'); s.hist.events[s.hist.events.length - 1].textMe = `sat and watched while I was ${chore}, and joked about "emotionally helping"`; } else { adjust(s, a, b, 3, 2); }
  return { type: 'chores', who: [a, b], where: 'around the house', summary: lazy ? `${n(s, a)} is ${chore} and gets annoyed that ${n(s, b)} won't help.` : `${n(s, a)} and ${n(s, b)} knock out chores together (${chore}).`, lines, drama: lazy ? 0.8 : 0.3 };
};

// --- Strategy -------------------------------------------------------------
SCENES.strategy = (s, ctx, rng, opts = {}) => {
  const act = ctx.active;
  if (act.length < 4) return null;
  const a = opts.a || rng.weighted(act, id => 0.5 + s.cast[id].social.strategic / 35);
  const partners = act.filter(x => x !== a && getRel(s, a, x).trust > 40);
  if (!partners.length) return null;
  const b = opts.b || rng.weighted(partners, x => getRel(s, a, x).trust);
  const others = act.filter(x => x !== a && x !== b && x !== ctx.hoh);
  if (!others.length) return null;
  const T = rankTargets(s, rng, a, others)[0].id;
  setTargetFact(s, a, T, ownReason(s, a, T));
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${n(s, a)} pulls ${n(s, b)} into ${rng.pick(PRIVATE)} and shuts the door.`)];
  const why = reasonSpeech(s, a, T);
  // what does B think?
  const bScore = targetScore(s, rng, b, T, { noNoise: true });
  const bProtects = protectOf(s, b, T) > 0.35;
  const deceptiveB = s.cast[b].social.deception > 62;
  lines.push(L(a, `${rng.pick([`Where's your head at this week?`, `Okay, I need to know who you're thinking.`, `We have to talk about ${n(s, T)}.`])}`));
  if (ctx.phase === 'preNoms' && ctx.hoh && ctx.hoh !== a && ctx.hoh !== b) lines.push(L(b, `Depends on what ${n(s, ctx.hoh)} does. Do you trust ${n(s, ctx.hoh)}?`), L(a, getRel(s, a, ctx.hoh).trust > 50 ? `I trust ${n(s, ctx.hoh)} more than most people in here.` : `Not even a little.`));
  lines.push(L(a, `I want ${n(s, T)} gone. ${why[0].toUpperCase() + why.slice(1)}.`, { mood: 'whisper' }));
  // knowledge exchange: who targets whom
  const factsLearned = [];
  for (const f of s.facts) if (!f.retired && f.kind === 'targetOf' && f.holder === a && f.target === T && learn(s, f, b, a)) factsLearned.push(f.id);
  let outcome;
  if (bProtects && !deceptiveB) {
    lines.push(L(b, `I can't do ${n(s, T)}. ${n(s, T)} has been good to me.`), L(a, `Then who? Because it's them or it's one of us.`), L(b, `Just... let me think about it.`, { mood: 'sad' }));
    bondEvent(s, a, b, { strategic: -3 }, ctx.day, `${n(s, b)} refused to go after ${n(s, T)}`, false); outcome = 'disagree';
  } else if (bProtects && deceptiveB) {
    lines.push(L(b, `Yeah. ${n(s, T)}. I'm with you.`), A(`${n(s, b)} nods along — but ${n(s, b)} is close with ${n(s, T)}.`));
    outcome = 'fakeAgree';
    s.memory[b].secretsToTell = (s.memory[b].secretsToTell || []).concat([{ to: T, factHolder: a }]);
  } else if (bScore > 0.15) {
    lines.push(L(b, rng.pick([`Thank God, I've been saying that.`, `I'm in. ${n(s, T)} has to go before jury.`, `Same page. We just need the numbers.`])));
    s.memory[b].pitches[T] = clamp((s.memory[b].pitches[T] || 0) + 10, 0, 60);
    bondEvent(s, a, b, { strategic: 5 }, ctx.day, `agreed to target ${n(s, T)} together`); outcome = 'agree';
  } else {
    lines.push(L(b, `Maybe. I'm not there yet. I'd rather go after ${n(s, rankTargets(s, rng, b, others.filter(x => x !== T))[0]?.id || T)}.`), L(a, `Okay. Keep both on the table.`));
    s.memory[b].pitches[T] = clamp((s.memory[b].pitches[T] || 0) + 5 * (s.cast[a].social.social / 60), 0, 60);
    outcome = 'split';
  }
  // promises and Final Two talk
  let promise = null;
  if (outcome === 'agree' && mutual(s, a, b) > 45 && rng.chance(0.45)) {
    promise = addFact(s, { kind: 'promise', holder: a, target: b, what: 'safety' });
    learn(s, promise, a, 'self'); learn(s, promise, b, a);
    const p2 = addFact(s, { kind: 'promise', holder: b, target: a, what: 'safety' }); learn(s, p2, a, b); learn(s, p2, b, 'self');
    lines.push(L(a, `If I win HOH, you're safe. No matter what.`), L(b, `Same. Swear on it.`));
    bondEvent(s, a, b, { strategic: 6 }, ctx.day, 'promised each other safety');
  }
  // share another secret A knows (HOH plan, a power), if A trusts B enough
  const shareable = s.facts.filter(f => !f.retired && knows(f, a) && !knows(f, b) && f.kind !== 'targetOf' && f.holder !== b && f.target !== b && (f.kind !== 'power' || f.holder !== a || getRel(s, a, b).trust > 80));
  if (shareable.length && getRel(s, a, b).trust > 62 && rng.chance(0.45 + (100 - s.cast[a].social.loyalty) / 300)) {
    const f = rng.pick(shareable);
    learn(s, f, b, a); factsLearned.push(f.id);
    lines.push(L(a, `And you didn't hear this from me — ${factText(s, f)}.`, { mood: 'whisper' }), L(b, rng.pick(['Shut UP.', 'Are you serious?', 'Okay. That changes things.'])));
    if (f.kind === 'hohPlan' && f.target === b) { mood(s, b, -20); addGrudge(s, b, f.holder, 25, 'is planning to target them', ctx.day); }
  }
  return { type: 'strategy', who: [a, b], where: lines[0].t.match(/into (.+?) and/)?.[1] || 'private', summary: `${n(s, a)} and ${n(s, b)} talk game. ${n(s, a)} wants ${n(s, T)} out — ${n(s, a)} ${reasonFor(s, a, T)}. ${outcome === 'agree' ? `${n(s, b)} agrees.` : outcome === 'fakeAgree' ? `${n(s, b)} pretends to agree but is close with ${n(s, T)}.` : outcome === 'disagree' ? `${n(s, b)} refuses to target ${n(s, T)}.` : `${n(s, b)} is noncommittal.`}${promise ? ' They promise each other safety.' : ''}`, lines, drama: 1.6 + (outcome === 'fakeAgree' ? 1 : 0), tags: ['strategy'], facts: factsLearned, target: T };
};

SCENES.leak = (s, ctx, rng) => {
  // Someone who fake-agreed tells the target what they heard.
  const cands = ctx.active.filter(id => (s.memory[id].secretsToTell || []).length);
  if (!cands.length) return null;
  const b = rng.pick(cands);
  const item = s.memory[b].secretsToTell.shift();
  const T = item.to, a = item.factHolder;
  if (s.hg[T]?.status !== 'active' || s.hg[a]?.status !== 'active') return null;
  const f = s.facts.find(x => !x.retired && x.kind === 'targetOf' && x.holder === a && x.target === T);
  if (!f) return null;
  learn(s, f, T, b);
  const { L, A } = mk(s, rng, true);
  addGrudge(s, T, a, 30, 'is targeting them', ctx.day);
  raiseConflict(s, T, a, 'leak', ctx.day, { severity: 30, knownBy: [b] });
  bondEvent(s, T, b, { strategic: 6, intimacy: 3 }, ctx.day, `${n(s, b)} warned ${n(s, T)} they were a target`);
  mood(s, T, -15);
  const lines = [A(`${n(s, b)} finds ${n(s, T)} alone.`), L(b, `I shouldn't tell you this. ${n(s, a)} wants you out. Like, actively.`, { mood: 'whisper' }), L(T, `${rng.pick(['Are you serious?', 'I KNEW it.', 'Wow. Okay.'])}`, { mood: 'angry' }), L(b, `Don't say it came from me.`), L(T, `I won't. But I'm not forgetting it either.`)];
  return { type: 'leak', who: [b, T], where: 'private', summary: `${n(s, b)} secretly tells ${n(s, T)} that ${n(s, a)} is targeting them. ${n(s, T)} is furious with ${n(s, a)}.`, lines, drama: 2.5, tags: ['information'], facts: [f.id] };
};

SCENES.gossip = (s, ctx, rng) => {
  const act = ctx.people;
  if (act.length < 4) return null;
  const a = rng.weighted(act, id => 0.5 + s.cast[id].social.social / 40 + (has(s, id, 'deceptive') ? 1 : 0));
  const b = rng.weighted(act.filter(x => x !== a), x => Math.max(0.2, getRel(s, a, x).trust / 30));
  const c = rng.weighted(act.filter(x => x !== a && x !== b), x => Math.max(0.2, 1 - getRel(s, a, x).aff / 60));
  if (!b || !c) return null;
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are whispering in ${rng.pick(PRIVATE)} about ${n(s, c)}.`)];
  let summary, drama = 1.2, facts = [];
  // 1) a true, damaging fact about C that A knows and B doesn't
  const dmg = s.facts.find(f => !f.retired && f.holder === c && knows(f, a) && !knows(f, b) && ['targetOf', 'hohPlan', 'power', 'promise'].includes(f.kind));
  const canLie = s.cast[a].social.deception > 60 && s.cast[a].social.strategic > 50 && s.hg[c].status === 'active' && s.hg[b].status === 'active';
  if (dmg && rng.chance(0.6)) {
    learn(s, dmg, b, a); facts.push(dmg.id);
    lines.push(L(a, `You know ${factText(s, dmg).replace(n(s, b), 'you')}, right?`, { mood: 'whisper' }), L(b, rng.pick(['Since when?', 'Who told you that?', 'Oh, that is VERY interesting.'])), L(a, `I'm just saying. Watch ${n(s, c)}.`));
    if (dmg.target === b) { addGrudge(s, b, c, 25, 'is targeting them', ctx.day); raiseConflict(s, b, c, dmg.kind === 'promise' ? 'promise' : 'leak', ctx.day, { severity: 25, knownBy: [a] }); }
    else adjust(s, b, c, -4, -6);
    summary = `${n(s, a)} tells ${n(s, b)} that ${factText(s, dmg)}.`; drama = 2;
  } else if (canLie && rng.chance(0.3)) {
    const lie = addFact(s, { kind: 'targetOf', holder: c, target: b, truth: false, liar: a });
    learn(s, lie, a, 'self');
    const believes = rng.chance(getRel(s, b, a).trust / 100);
    if (believes) { learn(s, lie, b, a); addGrudge(s, b, c, 20, 'is supposedly targeting them', ctx.day); const cf = raiseConflict(s, b, c, 'leak', ctx.day, { severity: 20, knownBy: [a] }); if (cf) { cf.lieFactId = lie.id; cf.liar = a; } }
    lines.push(L(a, `I wasn't gonna say anything, but ${n(s, c)} said your name. Like, as the next one up.`, { mood: 'whisper' }), believes ? L(b, `Are you kidding me? After everything?`, { mood: 'angry' }) : L(b, `That doesn't sound like ${n(s, c)}. Did you hear that yourself?`), believes ? L(a, `I'm just looking out for you.`) : L(a, `...I mean, that's what I heard.`));
    summary = `${n(s, a)} tells ${n(s, b)} that ${n(s, c)} has been saying ${n(s, b)}'s name — which is a lie. ${believes ? `${n(s, b)} believes it.` : `${n(s, b)} is skeptical.`}`;
    drama = 2.4; facts.push(lie.id);
  } else {
    const gripe = rng.pick([`plays both sides of every conversation`, `never does a single dish`, `acts like everyone's best friend`, `talks about the game nonstop`, `got so weird after the last eviction`, `is way too comfortable for someone who hasn't won anything`]);
    lines.push(L(a, `Is it just me or does ${n(s, c)} ${gripe}?`), L(b, getRel(s, b, c).aff > 40 ? `Eh, I like ${n(s, c)}.` : rng.pick(['It is NOT just you.', 'Thank you. I thought I was crazy.', 'Every day.'])));
    if (getRel(s, b, c).aff <= 40) { adjust(s, b, c, -3, -2); adjust(s, a, b, 2, 2); }
    summary = `${n(s, a)} and ${n(s, b)} vent about ${n(s, c)}, who ${gripe}.`;
  }
  return { type: 'gossip', who: [a, b], about: c, where: 'private', summary, lines, drama, tags: ['information'], facts };
};

SCENES.hohPitch = (s, ctx, rng) => {
  if (!ctx.hoh || !['preNoms', 'preVeto'].includes(ctx.phase) || s.hg[ctx.hoh].status !== 'active') return null;
  const vis = ctx.active.filter(x => x !== ctx.hoh);
  const v = rng.weighted(vis, x => 0.3 + Math.max(0, getRel(s, ctx.hoh, x).trust) / 30 + s.cast[x].social.strategic / 60);
  const T = rankTargets(s, rng, v, ctx.active.filter(x => x !== v && x !== ctx.hoh && !(ctx.phase === 'preVeto' && ctx.noms.includes(x))))[0]?.id;
  if (!v || !T) return null;
  const H = ctx.hoh;
  const { L, A } = mk(s, rng, true);
  const trust = getRel(s, H, v).trust;
  const push = (trust / 100) * 12 * (0.4 + s.cast[v].social.social / 100);
  s.memory[H].pitches[T] = clamp((s.memory[H].pitches[T] || 0) + push, 0, 70);
  const lines = [A(`${n(s, v)} knocks on the HOH room door. ${n(s, H)} lets them in.`), L(v, ctx.phase === 'preNoms' ? `So... have you thought about noms?` : `If the Veto gets used, who goes up?`), L(H, `I'm still figuring it out. Why, what are you hearing?`), L(v, `${n(s, T)}. ${reasonSpeech(s, v, T)}. If you don't take the shot, ${n(s, T)} will take one at you.`)];
  let facts = [];
  const plan = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.holder === H && f.week === s.weekIndex);
  if (plan && trust > 60 && rng.chance(0.55) && plan.target !== v) {
    learn(s, plan, v, H); facts.push(plan.id);
    lines.push(L(H, plan.backdoor ? `Don't repeat this. The real target is ${n(s, plan.target)}. If the Veto comes off, ${n(s, plan.target)} goes up.` : `Honestly? It's ${n(s, plan.target)}. That's the plan.`, { mood: 'whisper' }));
    lines.push(L(v, plan.target === T ? `Then we're on the same page.` : `Okay. I can work with that.`));
  } else {
    lines.push(L(H, rng.pick([`I hear you. I'm not promising anything.`, `That's the third time someone's said that name today.`, `Interesting. Let me sleep on it.`])));
  }
  adjust(s, H, v, 1, 1);
  return { type: 'hohPitch', who: [v, H], where: 'the HOH room', summary: `${n(s, v)} visits HOH ${n(s, H)} and pushes for ${n(s, T)} to go up${facts.length ? `; ${n(s, H)} reveals the real plan` : ''}.`, lines, drama: 1.6, tags: ['strategy'], facts, target: T };
};

SCENES.campaign = (s, ctx, rng) => {
  if (ctx.phase !== 'campaign' && ctx.phase !== 'preVeto') return null;
  const noms = ctx.noms.filter(x => s.hg[x].status === 'active');
  const voters = ctx.active.filter(x => x !== ctx.hoh && !noms.includes(x));
  if (!noms.length || !voters.length) return null;
  const N = rng.pick(noms);
  const V = rng.weighted(voters, x => 1 + Math.max(0, getRel(s, N, x).aff) / 30 + (s.memory[x].campaign[N] ? 0 : 1));
  const other = noms.find(x => x !== N);
  const { L, A } = mk(s, rng, true);
  const strength = (s.cast[N].social.social + s.cast[N].social.likability) / 200;
  const lean = targetScore(s, rng, V, N, { noNoise: true }) - (other ? targetScore(s, rng, V, other, { noNoise: true }) : 0);
  const lines = [A(`${n(s, N)} catches ${n(s, V)} alone in ${rng.pick(PRIVATE)}.`), L(N, rng.pick([`I need your vote. I'm not gonna beg, but... I'm kind of begging.`, `Can we talk about Thursday?`, `What do I have to do to keep your vote?`]))];
  if (other) lines.push(L(N, `${reasonSpeech(s, N, other)}. If ${n(s, other)} stays, ${n(s, other)} comes after you next. Keep me and I'm a vote for you. Guaranteed.`));
  const gain = 6 + strength * 14 + (getRel(s, V, N).aff > 20 ? 6 : 0);
  s.memory[V].campaign[N] = clamp((s.memory[V].campaign[N] || 0) + gain, 0, 60);
  let summary;
  if (lean < 0.05) {
    lines.push(L(V, `You have my vote. I mean it.`), L(N, `Thank you. I won't forget it.`));
    const p = addFact(s, { kind: 'promise', holder: V, target: N, what: 'their vote' }); learn(s, p, V, 'self'); learn(s, p, N, V);
    bondEvent(s, N, V, { strategic: 6 }, ctx.day, `${n(s, V)} promised ${n(s, N)} their vote`, false); summary = `${n(s, N)} campaigns to ${n(s, V)}, who promises their vote.`;
  } else if (s.cast[V].social.deception > 58) {
    lines.push(L(V, `Of course. I've got you.`), A(`${n(s, N)} leaves relieved. ${n(s, V)} isn't voting that way.`));
    const p = addFact(s, { kind: 'promise', holder: V, target: N, what: 'their vote', truth: false, liar: V }); learn(s, p, V, 'self'); learn(s, p, N, V);
    adjust(s, N, V, 5, 8); summary = `${n(s, N)} campaigns to ${n(s, V)}. ${n(s, V)} promises their vote but has no intention of keeping it.`;
  } else {
    lines.push(L(V, `I hear you. I honestly don't know yet. I'll tell you before the vote.`), L(N, `That's all I ask.`, { mood: 'sad' }));
    summary = `${n(s, N)} campaigns to ${n(s, V)}, who won't commit either way.`;
  }
  return { type: 'campaign', who: [N, V], where: 'private', summary, lines, drama: 1.5, tags: ['campaign'] };
};

SCENES.allianceMeeting = (s, ctx, rng) => {
  const als = s.alliances.filter(a => a.active && a.members.filter(m => s.hg[m]?.status === 'active').length >= 3);
  if (!als.length) return null;
  const al = rng.pick(als);
  const mem = al.members.filter(m => s.hg[m].status === 'active');
  const outside = ctx.active.filter(x => !mem.includes(x) && x !== ctx.hoh);
  if (!outside.length) return null;
  const scores = outside.map(t => ({ t, v: mem.reduce((acc, m) => acc + targetScore(s, rng, m, t, { noNoise: true }), 0) }));
  scores.sort((a, b) => b.v - a.v);
  const T = scores[0].t;
  const lead = mem.slice().sort((a, b) => s.cast[b].social.strategic - s.cast[a].social.strategic)[0];
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${al.name} — ${mem.map(m => n(s, m)).join(', ')} — quietly gather in ${rng.pick(PRIVATE)}.`), L(lead, `Okay, quick, before someone walks in. Who are we putting our votes on?`), L(lead, `I say ${n(s, T)}. ${reasonSpeech(s, lead, T)}.`)];
  const dissent = mem.find(m => m !== lead && protectOf(s, m, T) > 0.35);
  for (const m of mem) { setTargetFact(s, m, T, ownReason(s, m, T)); for (const f of s.facts) if (f.kind === 'targetOf' && f.holder === m && !f.retired) for (const o of mem) learn(s, f, o, m); }
  if (dissent) {
    lines.push(L(dissent, `I'm not comfortable with ${n(s, T)}. Can we not?`), L(lead, `Then give us another name.`), A(`An awkward silence. Nobody does.`));
    shakeLoyalty(s, al, dissent, -12, ctx.day, `${n(s, dissent)} pushed back on targeting ${n(s, T)}`);
    s.memory[dissent].secretsToTell = (s.memory[dissent].secretsToTell || []).concat([{ to: T, factHolder: lead }]);
  } else {
    lines.push(L(mem[mem.length - 1], rng.pick([`Done. ${n(s, T)} it is.`, `I'm in. Nobody talk to ${n(s, T)} about it.`, `Same. Let's keep this tight.`])));
    for (const m of mem) al.loyalty[m] = clamp((al.loyalty[m] ?? 60) + 3, 0, 100);
  }
  for (const a of mem) for (const b of mem) if (a < b) bondEvent(s, a, b, { strategic: 2 }, ctx.day, null);
  // Anyone in the alliance who wasn't there may later feel excluded (handled when they find out).
  return { type: 'alliance', who: mem, where: 'private', summary: `${al.name} (${mem.map(m => n(s, m)).join(', ')}) meets and settles on ${n(s, T)} as the target${dissent ? `, but ${n(s, dissent)} pushes back` : ''}.`, lines, drama: 1.8, tags: ['strategy', 'alliance'], target: T };
};

SCENES.allianceForm = (s, ctx, rng) => {
  const act = ctx.active;
  if (act.length <= 5) return null;
  const leaders = act.filter(x => (s.cast[x].social.strategic + s.cast[x].social.social) / 2 > 48);
  if (!leaders.length) return null;
  const x = rng.pick(leaders);
  const groups = id => alliancesOf(s, id).filter(a => a.members.length >= 3).length;
  if (groups(x) >= 1) return null;
  const cands = act.filter(y => y !== x && mutual(s, x, y) >= 25 && groups(y) < 2).sort((a, b) => mutual(s, x, b) - mutual(s, x, a));
  if (cands.length < 2) return null;
  const members = [x, ...cands.slice(0, rng.int(2, Math.min(4, cands.length)))];
  const key = members.slice().sort().join('|');
  if (s.alliances.some(al => al.active && al.members.slice().sort().join('|') === key)) return null;
  const name = allianceName(rng, members.length, s.alliances.map(a => a.name));
  const al = makeAlliance({ id: 'al_' + s.alliances.length, name, members, secret: rng.chance(0.6), type: 'strategic', day: ctx.day });
  // Not everyone commits equally.
  for (const m of members) al.loyalty[m] = clamp(Math.round(40 + mutual(s, m, x) / 2 + s.cast[m].social.loyalty / 4 + rng.normal(0, 8)), 10, 95);
  s.alliances.push(al);
  const f = addFact(s, { kind: 'alliance', allianceId: al.id, holder: x }); for (const m of members) learn(s, f, m, x);
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${n(s, x)} gathers ${members.slice(1).map(m => n(s, m)).join(', ')} in ${rng.pick(PRIVATE)}.`), L(x, `I trust the people in this room. That's it. That's the list.`), L(members[1], `So what are we saying — we're a thing?`), L(x, `We're a thing. We need a name.`), L(members[members.length - 1], `${name.replace('The ', '')}.`), A('Everyone agrees. Hands in.')];
  const lukewarm = members.find(m => al.loyalty[m] < 40);
  if (lukewarm) lines.push(A(`${n(s, lukewarm)} goes along with it, but doesn't look sold.`));
  for (const a of members) for (const b of members) if (a < b) bondEvent(s, a, b, { strategic: 8 }, ctx.day, `formed ${name} together`);
  return { type: 'allianceForm', who: members, where: 'private', summary: `${n(s, x)} forms a new alliance, ${name}, with ${members.slice(1).map(m => n(s, m)).join(', ')}${lukewarm ? ` (${n(s, lukewarm)} is only half in)` : ''}.`, lines, drama: 2, tags: ['alliance'] };
};

SCENES.finalTwo = (s, ctx, rng) => {
  const act = ctx.active;
  const pairs = [];
  const hasF2 = id => s.alliances.some(al => al.active && al.type === 'final2' && al.members.includes(id));
  for (const a of act) for (const b of act) if (a < b && mutual(s, a, b) > 55 && !hasF2(a) && !hasF2(b)) pairs.push([a, b]);
  if (!pairs.length) return null;
  const [a, b] = rng.weighted(pairs, ([x, y]) => mutual(s, x, y));
  const al = makeAlliance({ id: 'al_' + s.alliances.length, name: allianceName(rng, 2, s.alliances.map(x => x.name)), members: [a, b], secret: true, type: 'final2', day: ctx.day });
  s.alliances.push(al);
  const f = addFact(s, { kind: 'alliance', allianceId: al.id, holder: a }); learn(s, f, a, 'self'); learn(s, f, b, a);
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are alone at ${rng.pick(['the hammock', 'the backyard swing', 'the pool'])}.`), L(a, `Final two. You and me. I'm serious.`, { mood: 'whisper' }), L(b, `I've been wanting to say that for a week.`), L(a, `Nobody knows. Not even our alliance.`), L(b, `Pinky swear.`), A('They pinky swear.')];
  bondEvent(s, a, b, { strategic: 14, intimacy: 3 }, ctx.day, 'made a secret Final Two deal');
  return { type: 'final2', who: [a, b], where: 'private', summary: `${n(s, a)} and ${n(s, b)} make a secret Final Two deal.`, lines, drama: 1.8, tags: ['alliance'] };
};

// --- Conflict ---------------------------------------------------------------
function conflictPairs(s, ctx) {
  const out = [];
  for (const x of ctx.people) for (const y of ctx.people) {
    if (x === y) continue;
    const g = s.memory[x].grudges[y] || 0;
    const bel = believesTargeted(s, x, y) * 40;
    const press = g + bel + Math.max(0, -getRel(s, x, y).aff) / 2;
    if (press > 35) out.push({ x, y, press: press * (1 + (100 - s.cast[x].social.temperament) / 120) * (has(s, x, 'confrontational') ? 1.6 : 1) * (has(s, x, 'shy') ? 0.4 : 1) });
  }
  return out;
}

SCENES.confrontation = (s, ctx, rng) => {
  const pairs = conflictPairs(s, ctx);
  if (!pairs.length) return null;
  const { x, y } = rng.weighted(pairs, p => p.press);
  const others = ctx.people.filter(id => id !== x && id !== y);
  const bystanders = rng.sample(others, Math.min(others.length, rng.int(1, 3)));
  const { L, A } = mk(s, rng);
  const g = s.memory[x].grudges[y] || 0;
  const lie = s.facts.find(f => !f.retired && f.truth === false && f.kind === 'targetOf' && f.holder === y && f.target === x && knows(f, x));
  const real = s.facts.find(f => !f.retired && f.truth && (f.kind === 'targetOf' || f.kind === 'hohPlan') && f.holder === y && f.target === x && knows(f, x));
  const gv = grievance(s, x, y, true);
  const accusation = lie || real ? `I heard you want me out. So say it to my face.` : gv ? `You ${gv}. And you thought I'd just let that go?` : `You've been weird with me all week and I want to know why.`;
  const reason = lie || real ? `${n(s, y)} supposedly targeting ${n(s, x)}` : gv ? `what ${n(s, y)} did — ${n(s, x)} says ${n(s, y)} ${grievance(s, x, y, false)}` : `tension that's been building between them`;
  const lines = [A(`${n(s, x)} walks up to ${n(s, y)} in ${rng.pick(['the kitchen', 'the backyard', 'the Lakeside bedroom', 'the lounge'])}${bystanders.length ? ` with ${bystanders.map(b => n(s, b)).join(' and ')} nearby` : ''}.`), L(x, rng.pick([`Can we talk? Actually no — let's do it right here.`, `We need to talk. Now.`, `I'm not doing the fake-nice thing anymore.`]), { mood: 'angry' }), L(x, accusation, { mood: 'angry' })];
  const yCalm = s.cast[y].social.temperament > 55;
  const ySmooth = (s.cast[y].social.deception + s.cast[y].social.social) / 2 > 62;
  let summary, drama, tags = ['conflict'];
  if (lie) {
    // y is being falsely accused — the truth may come out
    const liarCaught = rng.chance(0.4 + s.cast[y].social.social / 250);
    lines.push(L(y, `I never said that. Who told you that?`), L(x, `Does it matter?`), L(y, `YES it matters, because somebody is lying about me.`, { mood: 'angry' }));
    if (liarCaught && s.hg[lie.liar]) {
      lie.retired = true;
      const lr = lie.liar;
      lines.push(L(x, `...${n(s, lr)}.`), A(`${n(s, y)} goes straight to ${n(s, lr)}. ${n(s, lr)} stammers and denies it, but the room isn't buying it.`));
      s.memory[x].grudges[y] = Math.max(0, (s.memory[x].grudges[y] || 0) - 30);
      addGrudge(s, x, lr, 30, 'lied to them', ctx.day); addGrudge(s, y, lr, 35, 'spread a lie about them', ctx.day);
      adjust(s, x, lr, -18, -35); adjust(s, y, lr, -20, -30); adjust(s, x, y, 10, 10);
      for (const b of bystanders) adjust(s, b, lr, -6, -12);
      bump(s, lr, -2.5, 'Caught in a lie'); bump(s, y, 1, 'Cleared their name');
      summary = `${n(s, x)} confronts ${n(s, y)} over something ${n(s, y)} supposedly said — it turns out ${n(s, lr)} made it up. ${n(s, lr)} is caught in the lie.`;
      drama = 4; tags.push('lie');
    } else {
      lines.push(L(x, `I'm not telling you that.`), A(`${n(s, x)} walks away. ${n(s, y)} is left shaking.`));
      adjust(s, x, y, -5, -5); adjust(s, y, x, -8, -6); mood(s, y, -15);
      summary = `${n(s, x)} confronts ${n(s, y)} over a rumor; ${n(s, y)} denies it, and ${n(s, x)} won't say who started it.`; drama = 2.8;
    }
  } else if (yCalm || ySmooth) {
    lines.push(L(y, real ? `Okay. Yes. It's a game, and I had to think about my own game. It wasn't personal.` : `I hear you. I didn't mean it like that. I'm sorry it came across that way.`));
    const accept = !has(s, x, 'vindictive') && rng.chance(0.55);
    lines.push(accept ? L(x, `...Okay. I appreciate you being straight with me.`) : L(x, `"Not personal." Sure.`, { mood: 'angry' }));
    if (accept) { s.memory[x].grudges[y] = Math.max(0, g - 20); adjust(s, x, y, 6, 4); summary = `${n(s, x)} confronts ${n(s, y)}; ${n(s, y)} stays calm and they clear the air.`; drama = 2; }
    else { adjust(s, x, y, -4, -6); summary = `${n(s, x)} confronts ${n(s, y)}; ${n(s, y)} explains, but ${n(s, x)} isn't buying it.`; drama = 2.2; }
  } else if (s.cast[x].social.temperament < 45 && s.cast[y].social.temperament < 50) {
    return SCENES.fight(s, ctx, rng, { x, y, bystanders, lead: lines, reason });
  } else {
    lines.push(L(y, rng.pick([`I'm not doing this with you right now.`, `You're blowing this way out of proportion.`, `Fine. You want honesty? I don't trust you either.`]), { mood: 'angry' }), L(x, `Wow. Okay. Noted.`, { mood: 'angry' }), A(`They split off to opposite sides of the house.`));
    adjust(s, x, y, -8, -8); adjust(s, y, x, -8, -6); addGrudge(s, y, x, 10, 'came at them in front of people', ctx.day);
    summary = `${n(s, x)} confronts ${n(s, y)} over ${reason}. It turns into a tense argument with no resolution.`; drama = 2.6;
  }
  return { type: 'confrontation', who: [x, y, ...bystanders], where: 'house', summary, lines, drama, tags };
};

SCENES.fight = (s, ctx, rng, opts = {}) => {
  let { x, y, bystanders, lead, reason } = opts;
  if (!x) {
    const pairs = conflictPairs(s, ctx).filter(p => s.cast[p.x].social.temperament < 45 && p.press > 70);
    if (!pairs.length) return null;
    ({ x, y } = rng.weighted(pairs, p => p.press));
    const others = ctx.people.filter(id => id !== x && id !== y);
    bystanders = rng.sample(others, Math.min(others.length, rng.int(2, 4)));
    const gv = grievance(s, x, y, false);
    reason = gv ? `${n(s, x)} still being angry that ${n(s, y)} ${gv}` : `something small that turns into everything`;
  }
  const { L, A } = mk(s, rng);
  const lines = lead ? lead.slice() : [A(`It starts in the kitchen. ${n(s, x)} and ${n(s, y)} are already raising their voices.`)];
  const insults = rng.shuffle([`You smile in everyone's face and then stab them the second they leave the room.`, `You've done NOTHING in this game except talk.`, `You are the most fake person I have ever met.`, `Everybody sees what you're doing. EVERYBODY.`, `You want to talk about loyalty? YOU?`, `You've been running your mouth about me since day one.`, `You don't get to play the victim after what you did.`, `Every conversation in this house somehow ends with your name in it. Why is that?`]);
  const comebacks = rng.shuffle([`Lower your voice. You're embarrassing yourself.`, `Oh, here we go. The victim speech.`, `At least I'm not a floater hiding behind everybody else.`, `You're mad because you're on the wrong side of the house.`, `I'm not doing this with you. You're unhinged.`, `Say one true thing. Just one.`, `You want everyone to feel sorry for you. Nobody does.`, `Go cry to your alliance about it.`]);
  lines.push(L(y, rng.pick([`Are you serious right now?`, `Here we go.`, `Don't come at me like that.`, `Oh, we're doing this in front of everybody?`]), { mood: 'angry' }));
  lines.push(L(x, insults[0], { mood: 'angry' }));
  lines.push(L(y, comebacks[0], { mood: 'angry' }));
  lines.push(L(x, rng.pick([`—no, you don't get to talk over me—`, `Let me FINISH—`, `Don't walk away from me—`]), { mood: 'angry', bare: true }));
  lines.push(L(y, comebacks[1], { mood: 'angry' }));
  if (rng.chance(0.5)) lines.push(L(x, insults[1], { mood: 'angry' }));
  // bystanders take sides
  const sides = { [x]: [], [y]: [] };
  for (const b of bystanders || []) {
    const lean = getRel(s, b, x).aff - getRel(s, b, y).aff + rng.normal(0, 10);
    if (Math.abs(lean) < 8) { lines.push(L(b, `Guys. GUYS. Everybody's watching this.`)); continue; }
    const side = lean > 0 ? x : y, against = side === x ? y : x;
    sides[side].push(b);
    lines.push(L(b, side === x ? `${n(s, x)}'s not wrong though.` : `${n(s, x)}, come on, that's enough.`));
    adjust(s, b, against, -5, -4); adjust(s, against, b, -6, -6); adjust(s, side, b, 5, 4);
  }
  const walker = s.cast[x].social.temperament < s.cast[y].social.temperament ? x : y;
  lines.push(A(`${n(s, walker)} storms off and slams the ${rng.pick(['bedroom', 'bathroom', 'storage room'])} door.`));
  const crier = [x, y].find(id => has(s, id, 'emotional'));
  if (crier) lines.push(A(`${n(s, crier)} is crying in the bathroom afterward.`));
  adjust(s, x, y, -18, -15); adjust(s, y, x, -18, -15);
  addGrudge(s, x, y, 20, 'got into a screaming match with them', ctx.day); addGrudge(s, y, x, 25, 'blew up at them in front of the house', ctx.day);
  mood(s, x, -20); mood(s, y, -25);
  // audience: the instigator loses points unless very likable; the target can gain sympathy
  bump(s, x, s.cast[x].social.likability > 65 ? 0.5 : -1.8, 'Started a blowup fight');
  bump(s, y, s.cast[y].social.likability > 50 ? 1 : -0.6, 'Caught in a house fight');
  const sideText = [x, y].filter(k => sides[k].length).map(k => `${sides[k].map(b => n(s, b)).join(' and ')} side${sides[k].length === 1 ? 's' : ''} with ${n(s, k)}`).join('; ');
  return { type: 'fight', who: [x, y, ...(bystanders || [])], where: 'house', summary: `A huge fight breaks out between ${n(s, x)} and ${n(s, y)} — it's about ${reason}. ${sideText ? sideText + '. ' : ''}${n(s, walker)} storms off.`, lines, drama: 4.5, tags: ['conflict', 'fight'] };
};

SCENES.apology = (s, ctx, rng) => {
  const cands = [];
  for (const x of ctx.people) for (const y of ctx.people) {
    const g = s.memory[y].grudges[x] || 0;
    if (x !== y && g > 12 && g < 60 && (s.cast[x].social.temperament > 45 || has(s, x, 'loyal') || has(s, x, 'friendly'))) cands.push({ x, y, g });
  }
  if (!cands.length) return null;
  const { x, y, g } = rng.pick(cands);
  const { L, A } = mk(s, rng);
  const accept = !has(s, y, 'vindictive') && rng.chance(0.65);
  const lines = [A(`${n(s, x)} finds ${n(s, y)} on the backyard swing.`), L(x, `Hey. I owe you an apology. I don't want this hanging over us.`), accept ? L(y, `...Thank you. I needed to hear that.`) : L(y, `I appreciate it. I'm just not there yet.`), accept ? A('They hug it out.') : A(`${n(s, x)} nods and leaves ${n(s, y)} alone.`)];
  if (accept) { s.memory[y].grudges[x] = Math.max(0, g - 25); adjust(s, y, x, 10, 8); adjust(s, x, y, 6, 4); bump(s, x, 0.6, 'Made a sincere apology'); }
  else { s.memory[y].grudges[x] = Math.max(0, g - 8); adjust(s, y, x, 2, 1); }
  return { type: 'apology', who: [x, y], where: 'the backyard swing', summary: `${n(s, x)} apologizes to ${n(s, y)}. ${accept ? 'They make up.' : `${n(s, y)} isn't ready to forgive yet.`}`, lines, drama: 1.5, tags: ['conflict'] };
};

// --- Emotion ------------------------------------------------------------------
SCENES.breakdown = (s, ctx, rng) => {
  if (!ctx.sad.length) return null;
  const a = rng.weighted(ctx.sad, id => -s.memory[id].mood + (has(s, id, 'emotional') ? 40 : 0));
  const { L, A } = mk(s, rng);
  const nominated = ctx.noms.includes(a);
  const lines = [A(`${n(s, a)} is alone in ${rng.pick(['the storage room', 'the bathroom', 'the Have-Not room', 'the dark bedroom'])}, crying.`), L(a, nominated ? `I just don't want to go home like this. Not yet.` : rng.pick([`Why does everybody in here hate me?`, `I'm so tired of pretending I'm okay.`, `I just miss home. I miss being a normal person.`]), { mood: 'sad' }), L(a, `Okay. Get it together. Nobody needs to see this.`, { mood: 'sad' })];
  mood(s, a, 5);
  if (s.cast[a].social.likability > 45) bump(s, a, 1, 'Vulnerable moment');
  return { type: 'breakdown', who: [a], where: 'alone', summary: `${n(s, a)} breaks down crying alone${nominated ? ' about being on the block' : ''}.`, lines, drama: 2.2, tags: ['emotional'] };
};

SCENES.comfort = (s, ctx, rng) => {
  if (!ctx.sad.length) return null;
  const sadId = rng.pick(ctx.sad);
  const friends = ctx.people.filter(x => x !== sadId && getRel(s, x, sadId).aff > 25);
  if (!friends.length) return null;
  const f = rng.weighted(friends, x => getRel(s, x, sadId).aff + (has(s, x, 'friendly') ? 30 : 0));
  const { L, A } = mk(s, rng);
  const lines = [A(`${n(s, f)} finds ${n(s, sadId)} upset and sits down next to them.`), L(f, `Hey. Talk to me.`), L(sadId, `I'm fine. I'm just... it's a lot.`, { mood: 'sad' }), L(f, rng.pick([`It IS a lot. You're allowed to feel it.`, `You're stronger than this week. I've watched you.`, `Whatever happens, I'm in your corner. Game or no game.`])), A(`${n(s, sadId)} leans on ${n(s, f)}'s shoulder.`)];
  adjust(s, sadId, f, rng.float(6, 12), rng.float(5, 10)); adjust(s, f, sadId, 4, 3); mood(s, sadId, 22);
  bump(s, f, 0.8, 'Comforted a houseguest');
  return { type: 'comfort', who: [f, sadId], where: 'house', summary: `${n(s, f)} comforts a struggling ${n(s, sadId)}.`, lines, drama: 1.3, tags: ['emotional'] };
};

SCENES.homesick = (s, ctx, rng) => {
  const a = rng.weighted(ctx.people, id => 1 + (has(s, id, 'emotional') ? 2 : 0));
  const b = rng.pick(ctx.people.filter(x => x !== a && getRel(s, x, a).aff > 0));
  if (!b) return null;
  const { L, A } = mk(s, rng);
  const fam = rng.pick(FAMILY);
  const lines = [L(a, `Today's my ${fam}'s birthday. I always make the cake.`, { mood: 'sad' }), L(b, `Aw. What kind?`), L(a, `Chocolate. Way too much frosting. They hate it, they eat it anyway.`), L(b, `We'll make one here. Big Brother can't stop us.`)];
  adjust(s, a, b, 4, 2); mood(s, a, -3);
  return { type: 'homesick', who: [a, b], where: 'the kitchen', summary: `${n(s, a)} gets homesick missing their ${fam}'s birthday; ${n(s, b)} cheers them up.`, lines, drama: 0.9, tags: ['emotional'] };
};

// Flirting goes through the romance model (attraction and stages), see life.js.
SCENES.flirt = (s, ctx, rng) => romanceScene(s, rng, ctx);

// --- Game talk ----------------------------------------------------------------
SCENES.twistTalk = (s, ctx, rng) => {
  const hidden = s.powers.filter(p => !p.used && !p.expired && !p.public && s.hg[p.holder]?.status === 'active' && p.type !== 'campDirector');
  if (!hidden.length) return null;
  const p = rng.pick(hidden);
  const grp = rng.sample(ctx.active, Math.min(3, ctx.active.length));
  if (grp.length < 2) return null;
  const { L, A } = mk(s, rng, true);
  const pname = p.type[0].toUpperCase() + p.type.slice(1);
  const guesser = grp.find(x => x !== p.holder) || grp[0];
  const knowsIt = s.facts.some(f => f.kind === 'power' && f.holder === p.holder && knows(f, guesser));
  const guess = knowsIt ? p.holder : rng.weighted(ctx.active.filter(x => x !== guesser), x => x === p.holder ? 1.3 : 1);
  const lines = [L(guesser, `Okay, who has the ${pname} Power? Somebody in this room is sitting on it.`), L(guess === p.holder || grp.includes(guess) ? guess : grp.find(x => x !== guesser), guess === p.holder ? `It's not me. I wish.` : `Not me. Pretty sure it's ${n(s, guess)}.`)];
  if (grp.includes(p.holder) && guess !== p.holder) lines.push(A(`${n(s, p.holder)} stays very quiet.`));
  if (guess === p.holder && !knowsIt) lines.push(L(guesser, `Mm-hm. That's what someone with a power would say.`));
  return { type: 'speculation', who: grp, where: 'the backyard', summary: `${grp.map(x => n(s, x)).join(', ')} speculate about who won the secret ${pname} Power; ${n(s, guesser)} suspects ${n(s, guess)}${guess === p.holder ? ' (correctly)' : ''}.`, lines, drama: 1.2, tags: ['twist'] };
};

SCENES.paranoia = (s, ctx, rng) => {
  const par = ctx.active.filter(id => has(s, id, 'paranoid') || s.memory[id].params.wDanger > 0.4);
  if (!par.length) return null;
  const p = rng.pick(par);
  const pair = ctx.active.filter(x => x !== p);
  if (pair.length < 2) return null;
  const [a, b] = rng.sample(pair, 2, x => 1 + Math.max(0, -getRel(s, p, x).aff) / 20);
  const { L, A } = mk(s, rng, true);
  const overheard = s.facts.find(f => !f.retired && f.target === p && knows(f, a) && !knows(f, p) && s.hg[f.holder]?.status === 'active');
  const secretGroup = !overheard && s.alliances.find(al => al.active && al.members.includes(a) && al.members.includes(b) && !al.members.includes(p) && alliancesOf(s, p).some(x => x.members.includes(a)));
  if (secretGroup && rng.chance(0.4)) {
    const f = s.facts.find(x => x.kind === 'alliance' && x.allianceId === secretGroup.id);
    if (f) learn(s, f, p, 'overheard');
    raiseConflict(s, p, a, 'exclusion', ctx.day, { severity: 22 });
  }
  const lines = [A(`${n(s, p)} walks in on ${n(s, a)} and ${n(s, b)} whispering. They go quiet.`), L(p, `What are we talking about?`), L(a, `Nothing. Food.`), L(p, `Food. Okay.`, { mood: 'angry' })];
  let summary = `${n(s, p)} catches ${n(s, a)} and ${n(s, b)} whispering and gets paranoid.`;
  if (overheard && rng.chance(0.35)) {
    learn(s, overheard, p, 'overheard'); addGrudge(s, p, overheard.holder, 18, 'was caught plotting against them', ctx.day);
    raiseConflict(s, p, overheard.holder, 'leak', ctx.day, { severity: 20 });
    lines.push(A(`Before they went quiet, ${n(s, p)} heard enough: "${factText(s, overheard)}."`));
    summary = `${n(s, p)} overhears ${n(s, a)} and ${n(s, b)} talking and learns that ${factText(s, overheard)}.`;
  }
  adjust(s, p, a, -3, -6); adjust(s, p, b, -3, -6); mood(s, p, -6);
  return { type: 'paranoia', who: [p, a, b], where: 'house', summary, lines, drama: 1.6, tags: ['information'] };
};

SCENES.comebackLobby = (s, ctx, rng) => {
  const cb = ctx.people.filter(id => s.hg[id].status === 'comeback');
  if (!cb.length) return null;
  const c = rng.pick(cb);
  const a = rng.weighted(ctx.active, x => 1 + Math.max(0, getRel(s, c, x).aff) / 20);
  if (!a) return null;
  const T = rankTargets(s, rng, c, ctx.active.filter(x => x !== a))[0]?.id;
  const { L, A } = mk(s, rng, true);
  const lines = [A(`${n(s, c)} comes down from Camp Comeback and finds ${n(s, a)} in the kitchen.`), L(c, `It's so weird being up there. I can hear everything and do nothing.`), L(a, `You're still in this. Somebody's coming back.`), L(c, `If it's me, I'm coming for ${n(s, T)}. Just so you know.`)];
  if (T) { s.memory[a].pitches[T] = clamp((s.memory[a].pitches[T] || 0) + 4, 0, 60); }
  adjust(s, a, c, 3, 2);
  return { type: 'comeback', who: [c, a], where: 'the kitchen', summary: `Camp Comeback's ${n(s, c)} talks with ${n(s, a)} and makes it clear they'd go after ${n(s, T)} if they return.`, lines, drama: 1.3, tags: ['twist'] };
};

// --- Reactions to the day's game events ------------------------------------------
function reactions(s, ctx, rng) {
  const out = [];
  const { L, A } = mk(s, rng, true);
  for (const pg of ctx.todaysAll) {
    const d = pg.data;
    if (pg.type === 'competition' && pg.title === 'HoH Competition') {
      const h = d.result.winner;
      const friends = ctx.active.filter(x => x !== h && getRel(s, x, h).aff > 30).slice(0, 4);
      out.push({ type: 'hohRoom', who: [h, ...friends], where: 'the HOH room', summary: `${n(s, h)} reveals the HOH room — photos and a letter from home. ${friends.length ? friends.map(x => n(s, x)).join(', ') + ' pile onto the bed.' : 'Not many people come up.'}`, lines: [A(`${n(s, h)} opens the HOH room door.`), L(h, `Oh my God. My ${rng.pick(FAMILY)}. They sent ${rng.pick(['my dog\'s picture', 'my favorite candy', 'a letter', 'my old camp t-shirt'])}.`, { mood: 'sad' }), friends.length ? L(friends[0], `Read the letter! Read it!`) : A('It is quiet. A few people stay downstairs.'), L(h, `Okay, okay. I'm not crying. I'm crying.`)], drama: 1, slot: 'evening' });
      for (const f of friends) bondEvent(s, h, f, { fun: 3 }, ctx.day, null);
      if (friends.length >= 2) out.push({ type: 'celebration', who: [h, ...friends], where: 'the HOH room', summary: `${friends.map(x => n(s, x)).join(', ')} celebrate ${n(s, h)}'s HOH win in the HOH room — jumping on the bed and raiding the snack basket.`, lines: [L(friends[0], `HOH! HOH! HOH!`), A(`${friends.map(x => n(s, x)).join(' and ')} jump on the bed. Someone opens the snack basket.`), L(friends[1], `Okay, but who gets to sleep up here tonight?`), L(h, `Nobody. It's mine. Okay, fine, ONE night.`)], drama: 0.9, slot: 'evening', tags: ['group'] });
    }
    if (pg.type === 'nominations') {
      for (const nom of (d.finalNominees || d.nominees).filter(x => (s.weekState.nominatedBy[x] || d.nominatedBy[x]) === 'hoh' && s.hg[x].status === 'active')) {
        const angry = s.cast[nom].social.temperament < 45;
        out.push({ type: 'reaction', who: [nom, d.hoh], where: 'the living room', summary: angry ? `${n(s, nom)} is furious about being nominated by ${n(s, d.hoh)} and lets the house know.` : `${n(s, nom)} takes the nomination quietly, then goes to plan a campaign.`, lines: angry ? [L(nom, `Cool. Great. Love that. Glad I know where I stand.`, { mood: 'angry' }), L(d.hoh, `It's nothing personal—`, { bare: true }), L(nom, `It's ALWAYS personal.`, { mood: 'angry' })] : [L(nom, `I get it. I'm not mad. I'm just going to fight.`), A(`${n(s, nom)} heads to the storage room to think.`)], drama: angry ? 2.5 : 1.4, slot: 'afternoon' });
        if (angry) { bump(s, nom, s.cast[nom].social.likability > 55 ? 0.3 : -0.5, 'Angry nomination reaction'); }
      }
    }
    if (pg.type === 'vetoCeremony' && d.replacement) {
      const r = d.replacement, ch = d.chooser;
      const backdoor = d.backdoor;
      out.push({ type: 'reaction', who: [r, ch], where: 'the living room', summary: `${n(s, r)} confronts ${n(s, ch)} right after being named the replacement nominee${backdoor ? ' — it was a backdoor all along' : ''}.`, lines: [L(r, `You looked me in the eye three days ago and told me I was fine.`, { mood: 'angry' }), L(ch, `Things changed. I'm sorry.`), L(r, `Don't. Don't say sorry to me.`, { mood: 'angry' }), A(`${n(s, r)} walks out.`)], drama: 3.2, slot: 'afternoon', tags: ['conflict'] });
      addGrudge(s, r, ch, 10, 'blindsided them', ctx.day);
    }
    if (pg.type === 'eviction') {
      const ev = d.evicted;
      const mourners = ctx.active.filter(x => getRel(s, x, ev).aff > 40).slice(0, 3);
      for (const m of mourners) {
        mood(s, m, -20);
        const blame = rankTargets(s, rng, m, ctx.active.filter(x => x !== m))[0]?.id;
        out.push({ type: 'aftermath', who: [m], where: 'the bedroom', summary: `${n(s, m)} is crushed after ${n(s, ev)}'s eviction${blame ? ` and blames ${n(s, blame)}` : ''}.`, lines: [L(m, `${n(s, ev)} was my person in here. I can't believe they're gone.`, { mood: 'sad' }), blame ? L(m, `And I know exactly who to thank for it. ${n(s, blame)}.`, { mood: 'angry' }) : A('Silence.')], drama: 1.8, slot: 'late', tags: ['emotional'] });
        if (blame) addGrudge(s, m, blame, 10, `got ${n(s, ev)} evicted`, ctx.day);
      }
      const votes = s.weekState.votes || {};
      const minority = Object.entries(votes).filter(([v, t]) => t !== ev).map(([v]) => v);
      if (minority.length) out.push({ type: 'voteTalk', who: rng.sample(ctx.active, Math.min(3, ctx.active.length)), where: 'the kitchen', summary: `The house counts votes: ${minority.length} vote${minority.length === 1 ? '' : 's'} went the other way, and people are trying to figure out who.`, lines: [A('The house tries to figure out the vote.'), L(rng.pick(ctx.active), `${minority.length} people voted the other way. Who?`), L(rng.pick(ctx.active), 'Nobody look at me.')], drama: 1.5, slot: 'evening' });
    }
    if (pg.type === 'competition' && pg.title === 'Camp Comeback') {
      const w = d.comeback.winner;
      out.push({ type: 'reaction', who: [w], where: 'the living room', summary: `${n(s, w)} walks back into the house after winning Camp Comeback. Some houseguests look thrilled; others look worried.`, lines: [L(w, `Miss me?`), A('Half the room cheers. The other half forces a smile.')], drama: 2, slot: 'late' });
    }
    if (pg.type === 'nightmare' || (pg.type === 'vetoSelections' && d.chaos) || (pg.type === 'vetoCeremony' && d.panic)) {
      const holder = pg.type === 'nightmare' ? d.holder : pg.type === 'vetoSelections' ? d.chaos.holder : d.panic.holder;
      const pname = pg.type === 'nightmare' ? 'Nightmare' : pg.type === 'vetoSelections' ? 'Chaos' : 'Panic';
      out.push({ type: 'reaction', who: [holder], where: 'everywhere', summary: `The house is in an uproar after ${n(s, holder)} uses the ${pname} Power. Everyone recalculates.`, lines: [A(`The whole house is buzzing about the ${pname} Power.`), L(rng.pick(ctx.active.filter(x => x !== holder)) || holder, `${n(s, holder)} had THAT the whole time?`)], drama: 2.5, slot: 'afternoon', tags: ['twist'] });
    }
    if (pg.type === 'haveNots') {
      const hn = d.picks[0];
      if (hn) out.push({ type: 'haveNot', who: d.picks, where: 'the kitchen', summary: `The Have-Nots (${d.picks.map(x => n(s, x)).join(', ')}) face their first bowl of slop and a cold shower.`, lines: [L(hn, `It tastes like wet cardboard and sadness.`, { mood: 'sad' }), L(d.picks[1] || hn, `Cold showers at camp. Very authentic.`)], drama: 0.9, slot: 'morning' });
    }
    if (pg.type === 'fieldTrip') {
      out.push({ type: 'reaction', who: [d.punished], where: 'the backyard', summary: `${n(s, d.punished)} parades around in the chicken costume; ${n(s, d.third)} is stewing about being the third nominee.`, lines: [L(d.punished, `Bawk. That's all I'm saying today. Bawk.`), L(d.third, `I can't believe America did this to me.`, { mood: 'sad' })], drama: 1.4, slot: 'evening' });
    }
  }
  return out;
}

// --------------------------------------------------------------------------
// Daily simulation
const SLOTS = [
  { name: 'morning', from: 9.5, to: 12, share: 0.15 },
  { name: 'afternoon', from: 12, to: 18, share: 0.32 },
  { name: 'evening', from: 18, to: 24, share: 0.3 },
  { name: 'late', from: 24, to: 28.5, share: 0.23 },
];
// 'life' = activities, personal talks, groups, emotional moments, romance (social/life.js).
// Conflicts develop separately as storylines (social/conflicts.js), not as random draws.
const SLOT_WEIGHTS = {
  morning: { life: 9, gossip: 0.6, strategy: 0.8, hohPitch: 0.5 },
  afternoon: { life: 8, strategy: 1.8, gossip: 1.1, hohPitch: 1.2, campaign: 1.4, twistTalk: 0.5, comebackLobby: 0.6, paranoia: 0.5, leak: 0.8 },
  evening: { life: 7, strategy: 2, allianceMeeting: 1.2, campaign: 2, gossip: 1, hohPitch: 1, allianceForm: 0.7, leak: 1 },
  late: { life: 6.5, strategy: 2.2, allianceMeeting: 1.2, paranoia: 0.7, gossip: 0.8, finalTwo: 0.7, allianceForm: 0.7, leak: 0.8 },
};
SCENES.life = (s, ctx, rng, slot) => lifeScene(s, rng, ctx, slot);
Object.assign(SCENES, GAMETALK); // varied game-talk conversations replace the original single-shape versions

function weightsFor(s, ctx, slot) {
  const w = { ...SLOT_WEIGHTS[slot] };
  // Open-ended talk: conversations built from who the people are (convo.js).
  w.convo = slot === 'late' ? 2.6 : 2.2; w.groupTalk = slot === 'evening' ? 1.4 : 0.6; w.invented = slot === 'afternoon' || slot === 'evening' ? 1.2 : 0.4;
  if (ctx.phase === 'campaign') { w.campaign = (w.campaign || 0.5) * 2.2; w.strategy = (w.strategy || 0) * 1.2; }
  if (ctx.phase === 'preNoms' || ctx.phase === 'preVeto') w.hohPitch = (w.hohPitch || 0.5) * 1.8;
  if (ctx.phase !== 'campaign' && ctx.phase !== 'preVeto') w.campaign = 0;
  if (s.weekIndex <= 2) { w.allianceForm = (w.allianceForm || 0.4) * 2; w.finalTwo = (w.finalTwo || 0.2) * 0.4; }
  if (ctx.active.length <= 6) { w.allianceForm = 0; w.allianceMeeting = (w.allianceMeeting || 0) * 0.5; }
  // Late in the game, the house talks about the jury constantly.
  if (ctx.day >= 30) w.future = slot === 'late' ? 1.4 : 0.6;
  // Reminiscing is saved for the last stretch, when the house is small and has the most to look back on.
  if (ctx.active.length <= 6) w.memoryLane = (slot === 'late' || slot === 'evening' ? 2 : 0.8) * (ctx.active.length <= 4 ? 3 : 1);
  if (ctx.active.length <= 8 && Object.values(s.hg).some(h => h.status === 'jury')) { w.juryMath = slot === 'morning' ? 0.6 : 2.2; w.strategy = (w.strategy || 1) * 1.4; }
  return w;
}

function timeLabel(h) {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
}

const DAILY_CAP = { convo: 10, groupTalk: 3, invented: 3, future: 3, juryMath: 5, memoryLane: 12, life: 26, allianceForm: 1, finalTwo: 1, twistTalk: 1, paranoia: 1, campaign: 5, strategy: 4, hohPitch: 3, gossip: 3, leak: 2, comebackLobby: 1, allianceMeeting: 2 };

export function simulateDay(s, rng0, day) {
  s._simDay = day;
  try { return simulateDayInner(s, rng0, day); } finally { delete s._simDay; }
}
// A scene generator that throws is logged and skipped; the loop tries another scene.
function safeGen(s, kind, ctx, rng, slot, day) {
  try { return SCENES[kind](s, ctx, rng, slot); }
  catch (err) { logFeedProblem(s, { day, type: kind, problems: ['generator failed: ' + (err?.message || err)], action: 'skipped' }); return null; }
}

function simulateDayInner(s, rng0, day) {
  const ctx = context(s, day);
  if (ctx.people.length < 2) return;
  // Phrase choices avoid what anyone in the house has said recently.
  const rng = freshRng(s, rng0, day);
  const entries = [];
  // Every entry passes through one gate: everyone in it must be in the house today, no unrevealed
  // twist or unknown secret may be mentioned, and it may not repeat earlier feeds. Rejected
  // entries never reach the feeds (the loop below generates replacements).
  const accept = (e) => {
    // Structure first: a broken scene object (no content, bad ids, broken text) is logged and
    // rejected here, and the loop generates a replacement.
    const pre = validateEntry(s, e, { day });
    if (!pre.entry) { logFeedProblem(s, { day, type: e?.type, problems: pre.problems, action: 'rejected at generation' }); noteRejected(s, 'invalid scene: ' + pre.problems[0]); return false; }
    if (pre.problems.length) logFeedProblem(s, { day, type: e.type, problems: pre.problems, action: 'repaired at generation' });
    const bad = validateFeedEntry(s, e, day);
    if (bad.length) { noteRejected(s, bad[0]); return false; }
    // Lines the house has said recently are re-worded (same meaning, same people) before checking.
    freshenEntry(s, rng, e, day, (x) => staleLine(s, x, day, 999));
    const rep = repetitive(s, e, day);
    if (rep) { noteRejected(s, rep); return false; }
    // Season-wide dialogue registry: every line is checked before the scene is accepted.
    if (!claimEntry(s, rng, e, day)) { noteRejected(s, 'nothing new to say'); return false; }
    // After the gate: anything with no dialogue left is a one-line update (e.compact), never an
    // empty card.
    if (!validateEntry(s, e, { day }).entry) { purgeScope(s, `pend:${e.uid}`); logFeedProblem(s, { day, type: e.type, problems: ['empty after the uniqueness gate'], action: 'rejected' }); return false; }
    // Cutting a stale sentence can change what a line claims ("Cole told me X" -> "X"), so the
    // continuity checks run again on what is left.
    const bad2 = validateFeedEntry(s, e, day);
    if (bad2.length) { purgeScope(s, `pend:${e.uid}`); noteRejected(s, bad2[0]); return false; }
    remember(s, e, day);
    entries.push(e);
    recordScene(s, e, day);
    return true;
  };
  // Busy days get more coverage: game events, open feuds and a live vote all add to the day.
  const busy = ctx.todaysAll.length * 3 + openConflicts(s).filter(c => ctx.people.includes(c.a) && ctx.people.includes(c.b)).length * 1.5 + (ctx.phase === 'campaign' ? 4 : 0);
  // A smaller house talks longer, not less: the target stays up as the cast shrinks.
  const target = clamp(Math.round(rng.normal(58 + Math.min(18, busy), 5)), 48, 82);
  // Reactions to today's game events come first in their slots.
  for (const r of reactions(s, ctx, rng)) {
    const slot = SLOTS.find(x => x.name === (r.slot || 'afternoon'));
    r.hour = Math.max(rng.float(slot.from, slot.to), slot.name === 'afternoon' ? 13.2 : slot.from); accept(r);
  }
  // How this week's decision is developing (HOH deliberation, backdoor beats, tip-offs).
  for (const r of planBeats(s, ctx, rng)) {
    const slot = SLOTS.find(x => x.name === (r.slot || 'late'));
    r.hour = rng.float(slot.from, slot.to); delete r.slot; accept(r);
  }
  // Ongoing conflict storylines develop first (venting, confrontations, fights, apologies...).
  for (const c of conflictDay(s, rng, ctx)) {
    const slot = c.beat === 'publicFight' ? rng.pick([SLOTS[2], SLOTS[3]]) : rng.weighted(SLOTS, x => x.share);
    c.hour = rng.float(slot.from, slot.to); accept(c);
  }
  let guard = 0;
  const used = {}, pairsSeen = new Set();
  const cap = (k) => Math.round((DAILY_CAP[k] ?? 4) * (k === 'life' ? 1.9 : 1.4));
  while (entries.length < target && guard++ < target * 14) {
    const slot = rng.weighted(SLOTS, x => x.share);
    const w = weightsFor(s, ctx, slot.name);
    const keys = Object.keys(w).filter(k => w[k] > 0 && SCENES[k] && (used[k] || 0) < cap(k));
    if (!keys.length) break;
    const type = rng.weighted(keys, k => w[k]);
    ctx.sad = ctx.people.filter(id => s.memory[id].mood < -30);
    ctx.slotName = slot.name;
    const e = safeGen(s, type, ctx, rng, slot.name, day);
    if (!e) continue;
    // One scene of a kind per pair per day — except a small late-game house, where the same few
    // people do spend the whole day talking (each reminiscence covers different moments).
    const key = (e.activity || e.type) + ':' + (e.shape || '') + ':' + e.who.slice(0, 2).sort().join('|');
    if (pairsSeen.has(key) && !(e.shape === 'memoryLane' && ctx.active.length <= 5)) continue;
    e.hour = rng.float(slot.from, slot.to);
    if (!accept(e)) continue;
    pairsSeen.add(key);
    used[type] = (used[type] || 0) + 1;
  }
  // Feed highlights: feed cuts and returns around the day's game events, plus the running game
  // talk (vote counts, worries, promises, speculation) read off the real game state.
  const tk = tickerDay(s, rng, ctx);
  for (const e of tk.entries) accept(e);
  // Nothing on the feeds talks about an event before it has happened.
  if (tk.eventEnd !== null) {
    const GAME = new Set(['strategy', 'hohPitch', 'campaign', 'gossip', 'leak', 'paranoia', 'alliance', 'allianceForm', 'final2', 'conflict', 'reaction', 'voteTalk', 'aftermath', 'hohRoom', 'celebration', 'comeback', 'speculation', 'haveNot']);
    for (const e of entries) if (GAME.has(e.type) && e.hour < tk.eventEnd) e.hour = rng.float(tk.eventEnd + 0.1, 28.4);
  }
  // Feeds are down during competitions, ceremonies and the live show: nothing airs in those windows.
  for (const e of entries) {
    if (e.type === 'update' && e.kind === 'event') continue;
    const cut = tk.cuts.find(([a, b]) => e.hour > a && e.hour < b);
    if (cut) e.hour = rng.chance(0.5) && cut[0] - 10 > 0 && !(tk.eventEnd !== null && cut[0] > tk.eventEnd) && !['strategy', 'hohPitch', 'campaign', 'gossip', 'leak', 'paranoia', 'alliance', 'conflict', 'reaction', 'update'].includes(e.type) ? Math.max(9.6, cut[0] - rng.float(0.1, 1.5)) : cut[1] + rng.float(0.05, 1.5);
  }
  // Coverage: every hour of the feed day (9:30 AM to about 4 AM) gets at least one scene, except
  // when the feeds are down for a competition, ceremony or live show. Empty hours are filled with
  // a real interaction drawn from the same generators (never filler text).
  const isCut = (h) => tk.cuts.some(([a, b]) => h + 0.5 > a && h + 0.5 < b);
  for (let h = 10; h < 28; h++) {
    if (isCut(h) || entries.some(e => e.hour >= h && e.hour < h + 1)) continue;
    const slot = SLOTS.find(x => h >= x.from - 0.5 && h < x.to) || SLOTS[3];
    for (let tries = 0; tries < 14; tries++) {
      ctx.slotName = slot.name;
      ctx.sad = ctx.people.filter(id => s.memory[id].mood < -30);
      const kind = tries < 4 ? 'convo' : tries < 8 ? 'life' : rng.pick(['invented', 'smalltalk', 'cooking', 'hangout', 'lateNightTalk', 'joke', 'workout', 'chores']);
      if (kind === 'lateNightTalk' && h < 22) continue;
      const e = safeGen(s, kind, ctx, rng, slot.name, day);
      if (!e) continue;
      e.hour = rng.float(h + 0.02, h + 0.98);
      if (accept(e)) break;
    }
    // Generation kept failing for this hour: show the real state of the house instead (never an
    // invented conversation or game event).
    if (!entries.some(e => e.hour >= h && e.hour < h + 1)) {
      logFeedProblem(s, { day, time: `${h % 24}:00`, problems: ['no valid scene generated for this hour'], action: 'house-state fallback' });
      entries.push(houseStateEntry(s, rng, day, rng.float(h + 0.05, h + 0.9), ctx.people));
    }
  }
  entries.sort((a, b) => a.hour - b.hour);
  for (const e of entries) { e.time = timeLabel(e.hour); delete e.slot; }
  s.feeds.push({ day, week: s.weekIndex, label: s.weekState?.label, entries });
  if (day % 7 === 0) pruneMemory(s, day);
  // Diary Room sessions recorded that day by the people at the center of its biggest moments,
  // so episodes can air reactions that reflect only what was known on that day. Each houseguest
  // records at most one per day, about the moment that mattered most to them.
  const big = entries.filter(e => !(e.type === 'update' && (e.kind === 'routine' || e.kind === 'event'))).filter(e => e.drama >= 0.8 && (e.who || []).length >= 1 && e.who.every(x => inHouse(s, x, day))).sort((a, b) => b.drama - a.drama)
  .slice(0, 40);
  const todayCount = {};
  for (const e of big) {
    const pairs = e.who.length >= 2 ? [[e.who[0], e.who[1]], [e.who[1], e.who[0]]] : [[e.who[0], null]];
    for (const [a, b] of pairs) {
      if (!a || s.hg[a]?.status !== 'active' || (todayCount[a] || 0) >= 3) continue;
      todayCount[a] = (todayCount[a] || 0) + 1;
      const d = diarySession(s, rng, a, 'storyline', { about: b, today: e });
      d.day = day; d.week = s.weekIndex; d.about = b; d.pageIdx = s.pages.length; d.sceneHour = e.hour;
      if (d.lines.length && !validateDiary(s, d).length) s.diaries.push(d);
    }
  }
  // Everyone visits the Diary Room every day. Those who weren't at the center of a big moment
  // talk about whoever mattered most to them today (the person they spent the most time with).
  // Everyone also talks through the other scenes they were part of today (up to three sessions a
  // day in all), each about that specific scene.
  for (const a of ctx.active) {
    const done = new Set(s.diaries.filter(d => d.day === day && d.id === a && d.sceneHour !== undefined).map(d => d.sceneHour));
    const mine = entries.filter(e => (e.who || []).includes(a) && !done.has(e.hour) && !(e.type === 'update' && e.kind !== 'speculation' && e.kind !== 'votes' && e.kind !== 'plan' && e.kind !== 'worry'))
      .sort((x, y) => y.drama - x.drama);
    for (const e of mine) {
      if ((todayCount[a] || 0) >= 3) break;
      const other = (e.who || []).find(x => x !== a && inHouse(s, x, day)) || null;
      const d = diarySession(s, rng, a, 'storyline', { about: other, today: e });
      d.day = day; d.week = s.weekIndex; d.about = other; d.pageIdx = s.pages.length; d.sceneHour = e.hour;
      if (d.lines.length && !validateDiary(s, d).length) { s.diaries.push(d); todayCount[a] = (todayCount[a] || 0) + 1; }
    }
    if (!todayCount[a]) {
      const d = diarySession(s, rng, a, 'storyline', { about: null, today: null });
      d.day = day; d.week = s.weekIndex; d.pageIdx = s.pages.length;
      if (d.lines.length && !validateDiary(s, d).length) s.diaries.push(d);
    }
  }
}

// Weekly: alliances strengthen or erode with the relationships inside them. Members who have
// soured on the group drift away; an alliance with fewer than two members dissolves.
export function allianceUpkeep(s, day) {
  for (const al of s.alliances) {
    if (!al.active) continue;
    const mem = al.members.filter(m => s.hg[m]?.status === 'active');
    for (const m of mem) {
      const others = mem.filter(x => x !== m);
      if (!others.length) continue;
      const avg = others.reduce((a, x) => a + getRel(s, m, x).aff, 0) / others.length;
      const grudge = Math.max(0, ...others.map(x => s.memory[m].grudges[x] || 0));
      const delta = Math.round((avg - 25) / 6 - grudge / 8);
      if (delta) shakeLoyalty(s, al, m, delta, day, delta < -6 ? `${n(s, m)} is drifting away from the group` : null);
    }
  }
}

export function simulateThrough(s, rng, upToDay) {
  while ((s.socialDay || 0) < upToDay) {
    s.socialDay = (s.socialDay || 0) + 1;
    simulateDay(s, rng, s.socialDay);
  }
}
