// Diary Room content built from what actually happened.
//
// Every sentence here points at a real event in the season record: the story someone told (quoted),
// the incident that started a feud, the moment a friendship began, the person who pushed a name,
// the setting of a flirt and whether it was returned. A houseguest explains why they reacted the
// way they did from their own history with that person, says when they feel two ways about it
// (a friend who is still the logical target), and connects it to their actual game position.
// If there is nothing specific to say, nothing is said — there is no generic fallback line.
//
// How much each person says depends on how they talk: a quiet or blunt houseguest gives one or two
// short sentences; an emotional or outgoing one keeps going.
import { talkRecall } from '../social/convo.js';
import { getRel } from '../social/relationships.js';
import { bond, classify } from '../social/bonds.js';
import { caseAgainst, compResults } from '../game/case.js';
import { bestMemory, memoryOf, currentPlan, wrongsBy, eventsKnown, momentsBetween } from '../social/history.js';
import { attraction, romanceProfile } from '../social/romance.js';
import { openConflicts } from '../social/conflicts.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const PRO = { M: ['he', 'him', 'his'], F: ['she', 'her', 'her'], NB: ['they', 'them', 'their'] };
const pro = (s, id, i) => (PRO[s.cast[id]?.gender] || PRO.NB)[i];
const has = (s, id, t) => (s.cast[id]?.traits || []).includes(t);
// Lower-case the first letter unless the sentence starts with a name or "I".
const lc = (s, t) => { if (!t) return t; const w = t.split(/\s+/)[0].replace(/[^A-Za-z']/g, ''); if (w === 'I' || Object.values(s.cast).some(c => c.nickname === w || c.nickname + "'s" === w)) return t; return t.charAt(0).toLowerCase() + t.slice(1); };
const clip = (t, w) => { const ws = String(t).split(/\s+/); return ws.length <= w ? t.replace(/[.!?]+$/, '') : ws.slice(0, w).join(' ').replace(/[,;:]$/, '') + '…'; };

// 1 = says little, 2 = average, 3 = talks a lot.
export function voiceLength(s, id) {
  const v = s.cast[id].voice?.verbosity ?? 50;
  let k = v / 50;
  if (has(s, id, 'introverted') || has(s, id, 'shy') || has(s, id, 'awkward')) k -= 0.5;
  if (has(s, id, 'emotional') || has(s, id, 'outgoing') || has(s, id, 'dramatic')) k += 0.5;
  return k < 0.8 ? 1 : k > 1.3 ? 3 : 2;
}
const trim = (s, id, arr) => arr.filter(Boolean).slice(0, voiceLength(s, id) + 1);
// Several ways to say the same thing; the Diary Room picks one this person hasn't said yet.
const alt = (...xs) => ({ alt: xs });

// The player's current game read on someone, in one sentence (or null).
function gameRead(s, id, x, day) {
  const plan = currentPlan(s, id);
  const c = caseAgainst(s, id, x, day)[0];
  const ally = s.alliances.find(a => a.active && a.members.includes(id) && a.members.includes(x));
  if (plan && !plan.closed && plan.target === x) return { kind: 'target', text: c ? c.first : null };
  if (ally) return { kind: 'ally', text: `${n(s, x)} and I are both in ${ally.name || 'the same alliance'}.` };
  if (c && c.pw > 40) return { kind: 'problem', text: c.first };
  return null;
}

// ------------------------------------------------------------------------------------------
// A Diary Room about one Live Feed scene, from `id`'s side of it.
export function recallEntry(s, rng, id, e, day) {
  if (e.type === 'convo' || e.type === 'groupTalk' || e.type === 'invented') { const r = talkRecall(s, id, e); return r.length ? r : null; }
  const who = e.who || [];
  const other = who.find(x => x !== id);
  const O = other ? n(s, other) : null;
  const t = e.type;
  if (t === 'personal' && e.teller && e.story) {
    if (e.teller === id) {
      const to = who.filter(x => x !== id);
      const T = to.map(x => n(s, x)).join(' and ');
      const mem = to[0] ? bestMemory(s, id, to[0], day - 1) : null;
      return trim(s, id, [
        alt(`I told ${T} about ${topicMine(e.topic)} today.`, `Today I ended up telling ${T} about ${topicMine(e.topic)}.`, `${T} got the story about ${topicMine(e.topic)} out of me today.`),
        mem ? `Why ${T}? Probably because ${lc(s, memoryOf(s, mem, id, to[0]))}, and that stuck with me.` : `I don't usually say that stuff out loud. I didn't plan to.`,
        e.depth >= 3 && s.cast[id].social.strategic > 60 ? `Being that honest in a game like this is a risk. I know exactly who I handed it to.` : e.depth >= 3 ? `I cried a little. I'm not embarrassed about it.` : null,
      ]);
    }
    const T = n(s, e.teller);
    const prior = bestMemory(s, id, e.teller, day - 1);
    const read = gameRead(s, id, e.teller, day);
    const grudge = wrongsBy(s, id, e.teller, day)[0];
    const q = e.depth >= 2 ? ` ${cap(pro(s, e.teller, 0))} said, "${clip(e.story, 16)}"` : '';
    const first = alt(`${T} told me about ${topicTheirs(s, e.teller, e.topic)}.${q}`, `${T} opened up about ${topicTheirs(s, e.teller, e.topic)} today.${q}`, `I got the real story about ${topicTheirs(s, e.teller, e.topic)} from ${T} today.${q}`);
    const surprise = grudge ? `Which is hard, because I'm still not over Day ${grudge.day}, when ${T} ${grudge.textMe || grudge.text}.`
      : prior && prior.data?.etype !== 'personal' ? alt(`Before today it was surface stuff — ${lc(s, memoryOf(s, prior, id, e.teller))}, that kind of thing. This was different.`, `Up to now, ${lc(s, memoryOf(s, prior, id, e.teller))} was about as deep as it got.`)
      : !prior ? `We'd barely talked before this.` : null;
    const game = read?.kind === 'target' ? `And ${T} is still the person I'd put up if I won HOH tomorrow. That doesn't change. It just got harder.`
      : read?.kind === 'ally' ? `${read.text} After that conversation, it's more than a number.`
      : e.depth >= 3 ? `I don't know if it changes my game. It changes how I see ${T}.` : null;
    return trim(s, id, [first, surprise, game]);
  }
  if (t === 'flirt') return recallRomance(s, rng, id, e, day);
  if (t === 'gossip' && e.shape === 'vent' && e.about) {
    const C = n(s, e.about), a = who[0], b = who[1];
    const g = caseAgainst(s, a, e.about, day).find(x => x.key === e.grievance);
    if (id === a) return trim(s, id, [
      alt(`I finally said it out loud to ${n(s, b)}: ${g ? lc(s, g.first) : `I have a problem with ${C}.`}`, `I told ${n(s, b)} what's been eating at me about ${C}.`),
      e.outcome === 'aligns' ? `Turns out ${n(s, b)} has ${pro(s, b, 2)} own problem with ${C}. Now there are two of us.` : e.outcome === 'defends' || e.outcome === 'warns' ? `${n(s, b)} defended ${C}. I didn't expect that. I'm going to remember it.` : `${n(s, b)} just listened. I'm not sure what ${pro(s, b, 0)} thinks.`,
    ]);
    if (id === b) {
      const mine = caseAgainst(s, b, e.about, day).find(x => x.key !== e.grievance);
      const mem = bestMemory(s, b, e.about, day);
      return trim(s, id, [
        alt(`${n(s, a)} pulled me aside about ${C}${g ? `: ${n(s, a)} ${g.pred}` : ''}.`, `${n(s, a)} unloaded on me about ${C} today.`),
        e.outcome === 'aligns' && mine ? `I told ${n(s, a)} the truth: ${lc(s, mine.first)}` : (e.outcome === 'defends' || e.outcome === 'warns') && mem ? `But ${memoryOf(s, mem, b, e.about)}. I'm not turning on ${C} because ${n(s, a)} is annoyed.` : null,
        e.outcome === 'warns' ? `So yeah — I told ${C}. ${C} deserved to know.` : null,
      ]);
    }
  }
  if (t === 'strategy' && e.target && s.cast[e.target]) {
    const T = n(s, e.target), a = who[0], b = who[1];
    if (id === a) {
      const c = caseAgainst(s, a, e.target, day)[0];
      return trim(s, id, [alt(`I put ${T}'s name on the table with ${n(s, b)} today.`, `${n(s, b)} heard ${T}'s name from me today.`, `I told ${n(s, b)} where my head is: ${T}.`), c ? alt(c.first, ...(c.alts || [])) : null,
        e.outcome === 'agree' ? `${n(s, b)} was with me.` : e.outcome === 'disagree' ? `${n(s, b)} shut it down — ${n(s, b)} is close with ${T}. Now I have to wonder if ${T} hears about this.` : e.outcome === 'fakeAgree' ? `${n(s, b)} said yes. I believed it. Mostly.` : `${n(s, b)} wasn't sold. That's fine. I'll find someone who is.`]);
    }
    if (id === b) {
      const c = caseAgainst(s, a, e.target, day)[0], mine = caseAgainst(s, b, e.target, day)[0], mem = bestMemory(s, b, e.target, day);
      return trim(s, id, [alt(`${n(s, a)} wants ${T} out${c ? `. ${n(s, a)}'s reason: ${n(s, a)} ${c.pred}` : ''}.`, `${n(s, a)} came to me about ${T}${c ? ` — ${n(s, a)} ${c.pred}` : ''}.`),
        e.outcome === 'agree' && mine ? `I'd already gotten there on my own. ${mine.first}` : e.outcome === 'disagree' && mem ? `I said no. ${cap(memoryOf(s, mem, b, e.target))}. I'm not doing that.` : e.outcome === 'fakeAgree' ? `I nodded. I'm not going after ${T}, and ${n(s, a)} doesn't need to know that.` : null]);
    }
  }
  if (t === 'deliberation' && e.hoh) {
    const d = s.weekState?.deliberation, H = n(s, e.hoh);
    const c = (d?.consults || []).find(x => x.ally === id);
    if (id === e.hoh && d) return trim(s, id, [`Night one with the key, and I'm already leaning ${n(s, d.initialLean)}.`, d.options[0]?.reason?.first || null, d.backdoor ? `I'm thinking backdoor. ${cap(d.backdoor.why[0].t)}.` : null]);
    if (c) return trim(s, id, [alt(`${H} called me up to the HOH room to talk about ${n(s, c.target)}.`, `${H} wanted my read on ${n(s, c.target)} tonight.`, `So ${H} pulled me into the HOH room, and the name was ${n(s, c.target)}.`), c.response === 'agree' && c.allyReason ? `I'm fine with it. ${c.allyReason.first}` : c.response === 'oppose' ? `I couldn't go along with it.${c.alt ? ` I gave ${H} a different name: ${n(s, c.alt.id)}.` : ''}` : c.response === 'fake' ? `I said what ${H} wanted to hear. I'm not sure I meant it.` : `I told ${H} I'd think about it.`]);
  }
  if (t === 'conflict' && e.conflictId) {
    const c = (s.conflicts || []).find(x => x.id === e.conflictId);
    if (!c) return null;
    const mine = c.a === id, X = n(s, mine ? c.b : c.a);
    const beat = e.beat;
    const what = beat === 'publicFight' ? `${X} and I blew up in front of everybody today.` : beat === 'privateConfrontation' ? `I sat down with ${X} today to have it out.` : beat === 'apology' || beat === 'apologyAccepted' || beat === 'apologyRejected' ? `${X} and I tried to talk it through today.` : beat === 'coldShoulder' ? `I'm not talking to ${X}.` : beat === 'vent' || beat === 'gossip' ? `I needed to talk to somebody about ${X} today.` : null;
    if (!what) return null;
    return trim(s, id, [what, mine ? `${X} ${c.aSays}. ${c.cause.day < day ? `That was Day ${c.cause.day}, and ${X} still acts like it was nothing.` : ''}`.trim() : `${X} is still angry that I ${aboutThem(s, c.cause.text, c.a)}. My side: ${c.bSays}.`, beat === 'apologyRejected' && mine ? `${X} apologized. The words were fine. I just don't believe ${pro(s, mine ? c.b : c.a, 1)}.` : null]);
  }
  if (t === 'emotional' && e.kind === 'homesick' && e.comforter) {
    const a = who[0], b = e.comforter;
    if (id === a) { const mem = bestMemory(s, a, b, day - 1); return trim(s, id, [alt(`I had a moment at the kitchen counter today. I just miss home.`, `Home hit me hard today.`, `I fell apart a little today. I miss everybody back home.`), `${n(s, b)} came over and sat with me${mem ? `. That's not the first time — ${lc(s, memoryOf(s, mem, a, b))}` : ''}.`]); }
    if (id === b) { const read = gameRead(s, b, a, day); return trim(s, id, [`I found ${n(s, a)} at the kitchen counter, missing home, so I sat with ${pro(s, a, 1)}.`, read?.kind === 'target' ? `It's strange comforting somebody I'm trying to get out. I did it anyway.` : null]); }
  }
  if (t === 'friendship' && other) {
    const mem = bestMemory(s, id, other, day - 1);
    return trim(s, id, [alt(`${O} and I were up on the HOH stairs at 2 a.m. again.`, `Another 2 a.m. on the stairs with ${O}.`, `${O} and I talked until the lights came back on.`), mem ? `It started ${memoryOf(s, mem, id, other).replace(new RegExp(`^${O} and I `), 'when we ').replace(/^(?!when)/, 'when ').replace(/^when ([A-Z])/, (m, c) => 'when ' + c)}. Now ${O} is the person I look for first.` : null]);
  }
  if ((t === 'hohPitch' || t === 'campaign') && other) {
    const pitcher = who[0], hearer = who[1];
    if (t === 'hohPitch' && e.target && s.cast[e.target] && e.target !== pitcher && e.target !== hearer) {
      const c = caseAgainst(s, pitcher, e.target, day)[0];
      return id === pitcher ? trim(s, id, [`I went up to the HOH room and gave ${n(s, hearer)} a name: ${n(s, e.target)}.`, c?.first]) : trim(s, id, [`${n(s, pitcher)} came up to my room pushing ${n(s, e.target)}${c ? ` — ${n(s, pitcher)} ${c.pred}` : ''}.`, `I listened. I'm not promising ${n(s, pitcher)} anything.`]);
    }
  }
  return null;
}

// "put Jake on the block" (about Jake) -> "put him on the block", for Jake's opponent talking.
function aboutThem(s, text, x) { const X = n(s, x); return text.replace(new RegExp(`\\b${X}'s\\b`, 'g'), pro(s, x, 2)).replace(new RegExp(`\\b${X}\\b`, 'g'), pro(s, x, 1)); }

const TOPIC_MINE = { childhood: 'growing up', family: 'my family', career: 'my job back home', embarrassing: 'the most embarrassing day of my life', hardship: 'the worst year of my life', insecurity: 'something I am really insecure about', dating: 'my dating life', ambition: 'what I actually want out of life', hobby: 'what I do for fun' };
function topicMine(k) { return TOPIC_MINE[k] || 'home'; }
function topicTheirs(s, id, k) {
  const he = pro(s, id, 0), his = pro(s, id, 2), pl = he === 'they';
  return ({ childhood: 'growing up', family: `${his} family`, career: `${his} job back home`, embarrassing: `the most embarrassing day of ${his} life`, hardship: `the worst year of ${his} life`, insecurity: `something ${he} ${pl ? 'are' : 'is'} really insecure about`, dating: `${his} dating life`, ambition: `what ${he} actually ${pl ? 'want' : 'wants'} out of life`, hobby: `what ${he} ${pl ? 'do' : 'does'} for fun` })[k] || 'home';
}

function recallRomance(s, rng, id, e, day) {
  const who = e.who || [];
  if (e.stage === 'noticing') {
    const a = who[0], f = who[1], b = e.about;
    if (!b || !s.cast[b]) return null;
    if (id === a) return trim(s, id, [`I told ${n(s, f)} I have a thing for ${n(s, b)}. Out loud. In this house.`, s.cast[a].social.strategic > 60 ? `I know what a showmance does to your game. That's exactly why nobody else knows.` : `I don't even know if ${n(s, b)} feels it.`]);
    if (id === f) { const g = caseAgainst(s, f, b, day)[0]; return trim(s, id, [`${n(s, a)} told me ${pro(s, a, 0)} likes ${n(s, b)}.`, g && g.pw > 30 ? `Of all people. ${g.first}` : `I told ${pro(s, a, 1)} to go slow.`]); }
  }
  const a = who[0], b = who[1];
  if (!a || !b) return null;
  const other = id === a ? b : a, O = n(s, other);
  if (e.stage === 'mutual') return trim(s, id, [id === a ? `I flirted with ${O} today, and ${O} flirted back.` : `${O} flirted with me today. I flirted back. I don't totally know what I'm doing.`, attraction(s, id, other) > 55 ? `I didn't come here for this. ${O} is making that really hard.` : `It's fun. I'm not sure it's more than fun yet.`, s.cast[id].social.strategic > 65 ? `If the house sees us as a pair, we're both in trouble. I'm aware.` : null]);
  if (e.stage === 'showmance') return trim(s, id, [`${O} and I kissed. So that happened.`, s.cast[id].social.strategic > 60 ? `Now we're a pair, and pairs go home. I have to be smarter than ever.` : `I'm not going to apologize for it. It's real.`]);
  if (e.stage === 'oneSided') {
    if (id === b) { const pa = romanceProfile(s, b); const notType = !pa.attractedTo.includes(s.cast[a].gender); return trim(s, id, [`${n(s, a)} flirted with me today.`, notType ? `${n(s, a)} is great. ${n(s, a)} is just not who I'd ever be looking for.` : pa.openness < 25 ? `I'm not here for that. I have one thing to do in this house, and it isn't that.` : `I like ${n(s, a)}. Just not like that, and I'd rather be honest than strategic about it.`]); }
    if (id === a) return trim(s, id, [`So I flirted with ${n(s, b)}, and ${n(s, b)} changed the subject.`, s.cast[a].social.temperament < 45 ? `Fine. I'm fine. I'm not fine.` : `I'm not asking twice.`]);
  }
  if (e.stage === 'strain' && e.about) return trim(s, id, [id === a ? `I told ${O} that ${n(s, e.about)} has to go. ${O} didn't love it.` : `${O} wants ${n(s, e.about)} out, and ${n(s, e.about)} is one of my closest friends in here.`, id === b ? `I don't know what I'm supposed to do with that.` : `I need ${O} with me on this, and I'm not sure ${O} is.`]);
  return null;
}

// ------------------------------------------------------------------------------------------
// One sentence (sometimes two) about a relationship, anchored in a real moment. Null if there
// isn't one.
// Every grounded way to sum up a relationship (one per shared memory), best first — so a
// houseguest who has said one of them before can say a different true thing.
export function relationshipNotes(s, rng, id, x, day) {
  const evs = momentsBetween(s, id, x, day).filter(e => e.tone === 'pos' && memoryOf(s, e, id, x)).reverse().slice(0, 6);
  const out = [];
  const base = relationshipNote(s, rng, id, x, day);
  if (base) out.push(base);
  for (const e of evs) {
    const m = cap(memoryOf(s, e, id, x));
    out.push(`${m}.`, `I keep coming back to Day ${e.day}: ${lc(s, memoryOf(s, e, id, x)).replace(/ on Day \d+$/, '')}.`);
  }
  return out;
}
export function relationshipNote(s, rng, id, x, day) {
  const mem = bestMemory(s, id, x, day);
  const X = n(s, x);
  const k = classify(s, id, x).kind;
  const al = s.alliances.find(a => a.active && a.members.includes(id) && a.members.includes(x));
  const promise = s.facts.find(f => !f.retired && f.kind === 'promise' && f.holder === x && f.target === id && f.truth !== false && !f.broken);
  const parts = [];
  if (mem) parts.push(`${cap(memoryOf(s, mem, id, x))}.`);
  if (k === 'romantic') parts.push(`${X} and I are more than friends now, and everyone knows it.`);
  else if (k === 'unrequited') parts.push(`I like ${X} more than ${X} likes me. I'm handling it.`);
  if (al) parts.push(mem ? `We're also both in ${al.name || 'an alliance'}.` : `${X} and I are both in ${al.name || 'an alliance'}.`);
  if (promise) parts.push(`${X} promised me ${promise.what === 'safety' ? 'safety' : promise.what === 'their vote' ? 'a vote' : 'information'} on Day ${promise.day}, and so far ${pro(s, x, 0)} has kept it.`);
  if (!parts.length) return null;
  return parts.slice(0, voiceLength(s, id)).join(' ');
}

// The specific reason someone is a problem for `id` (null if there isn't a real one).
export function grievanceNote(s, rng, id, x, day) {
  const c = openConflicts(s).find(c0 => c0.a === id && c0.b === x);
  if (c) return `${n(s, x)} ${c.aSays}.${c.events.some(e => e.type === 'apology' || e.type === 'apologyRejected') ? ` There was an apology. It didn't fix anything.` : ''}`;
  const them = openConflicts(s).find(c0 => c0.b === id && c0.a === x);
  if (them) return `${n(s, x)} is still angry that I ${aboutThem(s, them.cause.text, x)}. My side: ${them.bSays}.`;
  const top = caseAgainst(s, id, x, day)[0];
  if (top && top.kind !== 'numbers' && top.pw > 25) return top.first;
  return null;
}
