// Why does V want T out? The one place that answers it.
//
// caseAgainst() collects only reasons the season record supports and that V actually knows about:
// an argument and what started it, the specific incidents that wore on V, a nomination, a known
// vote, a broken promise, someone telling V that T has V's name, T going after V's closest friend
// or showmance, the competitions T won (by name), an alliance V found out about, the people T
// has in their corner (by name), a specific rumor T carried, a pitch from an ally (with the ally's
// own reason). Each item is written three ways — about V (third person), in V's own voice, and
// said to T's face — so the Live Feeds, Diary Room, nomination speech and stats page all give the
// same explanation for the same decision.
//
// Which reason drives the decision depends on V's strategic priority (loyalty, competition
// threats, grudges, keeping shields, protecting a partner, controlling information, the jury
// endgame, self-preservation). Two houseguests looking at the same T can want T out for
// completely different reasons — or one of them won't want T out at all.
import { getRel } from '../social/relationships.js';
import { bond } from '../social/bonds.js';
import { knows } from '../social/knowledge.js';
import { wrongsBy, momentsBetween, memoryOf } from '../social/history.js';
import { styleOf } from '../narrative/phrases.js';

// How this particular person lands a point — so the same situation sounds different in
// different mouths (a blunt player, an analytical one, a dramatic one...).
const TAILS = {
  threat: { blunt: 'Fine. Then it\'s me or them.', sarcastic: 'Cool. Love that for me.', analytical: 'Good to know. Now I know where my nomination goes if I win.', dramatic: 'I actually felt sick when I heard it.', cocky: 'Bad idea on their part.', smooth: 'I\'ll smile at them tomorrow like nothing happened.', hesitant: 'I don\'t even know what I did.', warm: 'Lord, give me patience.', goofy: 'Great. I\'m on a list. Love lists.', chill: 'Okay. Noted.', passiveAggressive: 'But sure, we\'re all friends here.', awkward: 'I found out at breakfast. Over cereal. It was weird.', bubbly: 'Which, rude!', _: 'I\'m not waiting around to see if it\'s true.' },
  promise: { blunt: 'Done with that.', analytical: 'A promise is only worth what it costs to break, and it cost them nothing.', dramatic: 'I trusted that with my whole heart.', smooth: 'Noted. Everything in here is noted.', cocky: 'That was their mistake, not mine.', warm: 'I forgive. I don\'t forget.', _: 'That\'s all I need to know.' },
  comp: { blunt: 'Get them out before the next one.', analytical: 'The math gets worse every week they stay.', cocky: 'I\'d rather beat them, but I\'ll take a vote.', dramatic: 'Every comp, I\'m praying it isn\'t them.', hesitant: 'I don\'t think I can beat that.', goofy: 'They\'re basically a vending machine for wins.', _: 'I can\'t keep hoping they lose.' },
};
function tailFor(s, v, k, t) { const st = styleOf(s.cast[v]); const T = s.cast[t]?.nickname || 'them'; return (TAILS[k][st] || TAILS[k]._).replace(/\bThey're\b/g, `${T}'s`).replace(/\bthey're\b/g, `${T}'s`).replace(/\bThey\b/g, T).replace(/\bthem\b/g, T).replace(/\bthey\b/g, T).replace(/\btheir\b/g, `${T}'s`).replace(new RegExp(`\\b${T} (win|lose|stay)\\b`, 'g'), `${T} $1s`).replace(/\bbefore ([A-Z]\w+) wins again\b/, 'before $1 wins again'); }

const n = (s, id) => s.cast[id]?.nickname || '?';
const has = (s, id, t) => (s.cast[id]?.traits || []).includes(t);
const activeIds = (s) => Object.keys(s.hg).filter(id => s.hg[id].status === 'active');
const PRON = { M: ['him', 'his', 'he'], F: ['her', 'her', 'she'], NB: ['them', 'their', 'they'] };
const pr = (s, id, i) => (PRON[s.cast[id]?.gender] || PRON.NB)[i];
const listNames = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const alive = (s, id) => s.hg[id] && (s.hg[id].status === 'active' || s.hg[id].status === 'comeback');
const ordinal = (k) => ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth'][k] || `${k}th`;

export const PRIORITIES = {
  loyalty: 'Loyalty — protects allies, punishes anyone who breaks faith',
  compThreats: 'Competition threats — get the comp winners out early',
  grudges: 'Personal — remembers every slight',
  shields: 'Keep shields — leaves bigger targets in front of them',
  partner: 'Protect a partner — their closest person comes first',
  control: 'Control — goes after whoever is running the information',
  jury: 'Jury math — who would beat them at the end',
  selfPreservation: 'Self-preservation — targets whoever is targeting them',
};

export function priorityOf(s, id) {
  const c = s.cast[id];
  if (c.priority && PRIORITIES[c.priority]) return c.priority;
  const t = new Set(c.traits || []);
  if (t.has('vindictive')) return 'grudges';
  if (t.has('loyal')) return 'loyalty';
  if (t.has('competitive')) return 'compThreats';
  if (t.has('superfan')) return 'shields';
  if (t.has('manipulative')) return 'control';
  if (t.has('paranoid') || t.has('lazy')) return 'selfPreservation';
  if (t.has('flirtatious')) return 'partner';
  if (t.has('confrontational')) return 'grudges';
  if ((c.social?.strategic || 50) >= 65) return 'jury';
  return 'loyalty';
}

// How much each priority cares about each kind of reason.
const PRIO = {
  loyalty: { protectAlly: 2.2, brokePromise: 2, betrayal: 1.8, otherSide: 1.6, persuaded: 1.7, alliancePressure: 1.8, bothSides: 1.7, compThreat: 0.8 },
  compThreats: { compThreat: 2.4, compNear: 2, socialThreat: 0.6, irritation: 0.7 },
  grudges: { conflict: 2.2, irritation: 2, nominatedMe: 2, votedAgainstMe: 2, betrayal: 1.8, brokePromise: 1.7, compThreat: 0.7 },
  shields: { compThreat: 0.35, compNear: 0.4, socialThreat: 0.5, outsider: 1.6, numbers: 1.5, targetingMe: 1.6, infoSpreader: 1.3 },
  partner: { threatToPartner: 2.6, protectAlly: 1.5, targetingMe: 1.3 },
  control: { targetingMe: 1.7, infoSpreader: 2, otherSide: 1.8, mastermind: 2, bothSides: 1.9 },
  jury: { socialThreat: 1.9, endgame: 2.4, mastermind: 1.4, compThreat: 1.1 },
  selfPreservation: { targetingMe: 2.4, alliancePressure: 1.9, persuaded: 1.8, numbers: 1.3 },
};

function weekFeedEntries(s, from, to) { return s.feeds.filter(f => f.day >= from && f.day <= to).flatMap(f => f.entries.map(e => ({ ...e, day: f.day }))); }

export function compResults(s, t) {
  const out = [];
  for (const p of s.pages) {
    if (p.type !== 'competition' || !p.data?.result?.ranking) continue;
    const r = p.data.result, i = r.ranking.indexOf(t);
    if (i < 0) continue;
    const name = s.config.competitions?.[p.data.comp]?.name;
    const what = (p.data.heading || p.title).replace('HoH', 'HOH').replace(' Competition', '');
    out.push({ week: p.week, day: p.day, place: i + 1, of: r.ranking.length, won: r.winner === t, label: `the Week ${p.week} ${what}${name ? ` ("${name}")` : ''}` });
  }
  return out;
}

// Every grounded reason V has to want T out, newest and strongest first.
const CACHE = new WeakMap();
export function caseAgainst(s, v, t, day = s.socialDay || s.weekState?.day || 99) {
  if (!s.cast[v] || !s.cast[t] || v === t) return [];
  const stamp = `${day}|${s.pages.length}|${s.facts.length}|${s.hist?.seq || 0}|${s.feeds.length}|${(s.conflicts || []).length}|${s.alliances.length}|${s.weekIndex}`;
  let c = CACHE.get(s);
  if (!c || c.stamp !== stamp) { c = { stamp, m: new Map() }; CACHE.set(s, c); }
  const k = v + '>' + t;
  if (!c.m.has(k)) c.m.set(k, build(s, v, t, day));
  return c.m.get(k);
}
function build(s, v, t, day) {
  const V = n(s, v), T = n(s, t), out = [];
  const add = (kind, cat, w, pred, first, toYou, d, alts = []) => { if (w > 0) out.push({ kind, key: `${kind}:${t}`, cat, w, third: `${V} ${pred}`, pred, first, toYou, alts: alts.filter(Boolean), day: d ?? day }); };
  const rel = getRel(s, v, t);

  // --- personal history -------------------------------------------------------------------
  const conflict = (s.conflicts || []).filter(c => !c.ended && c.a === v && c.b === t && c.cause && (c.knownBy || []).includes(v)).pop();
  if (conflict) {
    const d = conflict.cause.day;
    const last = conflict.events.filter(e => ['privateConfrontation', 'publicFight', 'apologyRejected', 'apology'].includes(e.type)).pop();
    const tail = last?.type === 'publicFight' ? ` It blew up in front of the whole house on Day ${last.day}.` : last?.type === 'privateConfrontation' ? ` They had it out on Day ${last.day}, and it didn't fix anything.` : last?.type?.startsWith('apology') ? ` ${T} apologized; it didn't land.` : '';
    add('conflict', 'personal', 40 + conflict.intensity / 2,
      `hasn't let go of what started on Day ${d}: ${T} ${conflict.cause.text}${conflict.detail ? ` (${conflict.detail})` : ''}`,
      `Day ${d}. ${T} ${conflict.aSays}${conflict.detail ? ` — ${conflict.detail}` : ''}.${tail.replace(new RegExp(`\\b${T} apologized`), `${T} apologized`)}`,
      `on Day ${d} you ${toYouVerb(conflict.aSays)}, and we never fixed it`, d,
      [`I still think about Day ${d}. ${T} ${conflict.aSays}.`, `What ${T} did on Day ${d} — ${conflict.aSays} — I haven't gotten past it.`]);
  }
  const wrongs = wrongsBy(s, v, t, day);
  const irrit = wrongs.filter(e => e.kind === 'irritation');
  if (irrit.length >= 2 || (irrit.length && (s.memory[v].annoy?.[t] || 0) >= 8)) {
    const two = irrit.slice(0, 2);
    add('irritation', 'personal', 10 + Math.min(30, (s.memory[v].annoy?.[t] || 0)) + irrit.length * 3,
      `is fed up with ${T}: on Day ${two[0].day}, ${T} ${two[0].text}${two[1] ? `, and on Day ${two[1].day}, ${two[1].text}` : ''}`,
      `It's the everyday stuff with ${T}. Day ${two[0].day}, ${T} ${two[0].textMe || two[0].text}.${two[1] ? ` Before that, Day ${two[1].day}: ${two[1].textMe || two[1].text}.` : ''} Every day it's something.`,
      `living with you has been hard. Day ${two[0].day} was just the latest example`, two[0].day,
      [`${T} and I don't have one big problem. We have a hundred small ones, and the latest was Day ${two[0].day}: ${T} ${two[0].textMe || two[0].text}.`]);
  }
  for (const p of s.pages) {
    if (p.day > day) break;
    if (p.type === 'nominations' && p.data?.hoh === t && (p.data.finalNominees || p.data.nominees || []).includes(v))
      add('nominatedMe', 'personal', 32 + (s.memory[v].grudges[t] || 0) / 3, `hasn't forgotten that ${T} nominated ${pr(s, v, 1) === 'his' ? 'him' : pr(s, v, 0)} in Week ${p.week}`, `${T} put me on the block in Week ${p.week}. I sat in that chair because of ${T}.`, `you put me on the block in Week ${p.week}`, p.day, [`Week ${p.week}, ${T} nominated me. I haven't forgotten, and I'm not going to.`, `I know what it feels like to sit next to someone on the block because ${T} put me there in Week ${p.week}.`]);
    if (p.type === 'vetoCeremony' && p.data?.replacement === v && p.data?.chooser === t)
      add('nominatedMe', 'personal', 40, `still feels blindsided that ${T} named ${pr(s, v, 0)} the replacement nominee in Week ${p.week}`, `${T} named me as the replacement in Week ${p.week}. I didn't see it coming, and I'm not going to forget it.`, `you named me as the replacement in Week ${p.week}`, p.day);
  }
  const vote = s.facts.find(f => f.kind === 'vote' && f.holder === t && f.target === v && knows(f, v) && !f.retired);
  if (vote) add('votedAgainstMe', 'personal', 34, `knows ${T} voted to evict ${pr(s, v, 0)} in Week ${vote.week}`, `${T} voted to evict me in Week ${vote.week}. I know where that vote went.`, `you voted to evict me in Week ${vote.week}`, vote.day, [`In Week ${vote.week}, ${T}'s vote had my name on it.`]);
  const broken = s.facts.find(f => f.kind === 'promise' && f.holder === t && f.target === v && f.broken && knows(f, v));
  if (broken) {
    const what = broken.what === 'safety' ? 'safety' : broken.what === 'their vote' ? `${pr(s, t, 1)} vote` : broken.what;
    const how3 = (broken.broken.how || 'went back on it').replace(/\bthem\b/g, pr(s, v, 0)).replace(/\btheir\b/g, pr(s, v, 1));
    const how1 = (broken.broken.how || 'went back on it').replace(/\bthem\b/g, 'me').replace(/\btheir\b/g, 'my');
    add('brokePromise', 'personal', 46, `can't get past the promise ${T} broke — ${T} promised ${pr(s, v, 0)} ${what} and then ${how3} on Day ${broken.broken.day}`, `${T} promised me ${what}. Then on Day ${broken.broken.day}, ${T} ${how1}. ${tailFor(s, v, 'promise', t)}`, `you promised me ${what === `${pr(s, t, 1)} vote` ? 'your vote' : what} and didn't keep it`, broken.broken.day, [`I had ${T}'s word. Day ${broken.broken.day} showed me what that's worth.`]);
  }
  const b = bond(s, v, t);
  if (b.betrayal > 25 && !conflict && !broken) {
    const h = b.history.filter(x => (x.d?.betrayal || 0) > 0).pop();
    if (h) add('betrayal', 'personal', 30 + b.betrayal / 2, `trusted ${T} until Day ${h.day}, when ${h.note.replace(/^./, c => c.toLowerCase())}`, `I trusted ${T}. Then Day ${h.day} happened: ${h.note.replace(/^./, c => c.toLowerCase())}.`, `I trusted you until Day ${h.day}`, h.day);
  }

  // --- coming after me or mine -------------------------------------------------------------
  const tgt = s.facts.filter(f => !f.retired && (f.kind === 'targetOf' || f.kind === 'hohPlan') && f.holder === t && f.target === v && knows(f, v) && (f.knownBy[v]?.day ?? 0) <= day);
  if (tgt.length) {
    const f = tgt[tgt.length - 1], src = f.knownBy[v]?.source, srcN = src && src !== 'self' && src !== t && s.cast[src] ? n(s, src) : null;
    const d = f.knownBy[v]?.day ?? f.day;
    add('targetingMe', 'alliance', 38, `${srcN ? `heard from ${srcN} on Day ${d}` : `found out on Day ${d}`} that ${T} wants ${pr(s, v, 0)} out${f.reason && !/talked into it|is hearing|heard from/.test(f.reason) ? ` (${T} ${f.reason})` : ''}`,
      src === t ? `On Day ${d}, ${T} told me to my face that I'm the one ${pr(s, t, 2)} wants gone.` : `${srcN ? `${srcN} told me on Day ${d}` : `On Day ${d} I found out`} that ${T} wants me gone. ${tailFor(s, v, 'threat', t)}`,
      `${srcN ? 'people told me' : 'I found out'} you've been saying my name`, d, [srcN ? `According to ${srcN}, ${T} has my name at the top of the list. ${srcN} told me on Day ${d}.` : null, `My name came out of ${T}'s mouth. I found out on Day ${d}, and I've been waiting for my chance since.`]);
  }
  const myAls = s.alliances.filter(a => a.active && a.members.includes(v));
  const allies = [...new Set(myAls.flatMap(a => a.members))].filter(x => x !== v && s.hg[x]?.status === 'active');
  const closest = activeIds(s).filter(x => x !== v && x !== t).sort((a, c) => (bond(s, v, c).intimacy + bond(s, v, c).strategic + getRel(s, v, c).trust) - (bond(s, v, a).intimacy + bond(s, v, a).strategic + getRel(s, v, a).trust)).slice(0, 2);
  for (const ally of closest) {
    const f = s.facts.find(f => !f.retired && (f.kind === 'targetOf' || f.kind === 'hohPlan') && f.holder === t && f.target === ally && knows(f, v) && (f.knownBy[v]?.day ?? 0) <= day);
    if (!f) continue;
    const partner = s.rel[v]?.[ally]?.type === 'showmance' || bond(s, v, ally).romance > 45;
    add(partner ? 'threatToPartner' : 'protectAlly', 'alliance', partner ? 40 : 30,
      `learned on Day ${f.knownBy[v]?.day ?? f.day} that ${T} is gunning for ${n(s, ally)}, ${partner ? `${pr(s, v, 1)} showmance` : `${pr(s, v, 1)} closest person in the house`}`,
      `${T} wants ${n(s, ally)} out. I found that out on Day ${f.knownBy[v]?.day ?? f.day}. ${n(s, ally)} is ${partner ? 'my person in here' : 'the one person I trust completely'}, so that makes ${T} my problem.`,
      `you've been coming after ${n(s, ally)}, and ${n(s, ally)} is my person`, f.knownBy[v]?.day ?? f.day);
    break;
  }
  // A showmance partner's biggest competition rival, for someone who plays for their partner.
  const partnerId = Object.keys(s.rel[v] || {}).find(x => s.rel[v][x].type === 'showmance' && s.hg[x]?.status === 'active');
  if (partnerId && partnerId !== t && compResults(s, t).filter(r => r.won).length >= 1 && getRel(s, t, partnerId).aff < 10)
    add('threatToPartner', 'alliance', 22, `wants ${T} gone before ${T} can turn a competition win on ${n(s, partnerId)}`, `If ${T} wins HOH, ${n(s, partnerId)} goes up. ${T} and ${n(s, partnerId)} barely talk. I'm not letting that happen.`, `if you win, ${n(s, partnerId)} goes up, and I can't let that happen`);

  // --- alliances -------------------------------------------------------------------------
  const tAls = s.alliances.filter(a => a.active && a.members.includes(t) && !a.members.includes(v));
  const knownTAls = tAls.filter(a => s.facts.some(f => f.kind === 'alliance' && f.allianceId === a.id && knows(f, v)));
  if (knownTAls.length) {
    const al = knownTAls[0], f = s.facts.find(f => f.kind === 'alliance' && f.allianceId === al.id && knows(f, v));
    const mates = al.members.filter(x => x !== t && s.hg[x]?.status === 'active').map(x => n(s, x));
    const src = f.knownBy[v]?.source, srcN = src && src !== 'self' && s.cast[src] ? n(s, src) : null;
    if (myAls.some(a => a.members.includes(t))) add('bothSides', 'strategic', 36, `found out ${T} is in ${al.name || 'another group'} with ${listNames(mates)} while also being in ${pr(s, v, 1)} alliance`, `${T} is in my alliance — and${srcN ? `, according to ${srcN},` : ''} in ${al.name || 'another group'} with ${listNames(mates)}. Nobody gets to sit on both sides.`, `I know about ${al.name || 'the other group'}. You can't sit on both sides`, f.knownBy[v]?.day);
    else add('otherSide', 'alliance', 22 + mates.length * 4, `knows ${T} is working with ${listNames(mates)}${srcN ? ` (${srcN} told ${pr(s, v, 0)})` : ''}`, `${T} is working with ${listNames(mates)}.${srcN ? ` ${srcN} told me.` : ''} Break that group up and my side has the numbers.`, `I know you're working with ${listNames(mates)}`, f.knownBy[v]?.day, [`${T}, ${listNames(mates)}: that's a group, whether they admit it or not. ${T} is the piece I can actually reach.`]);
  }
  // Allies pushing for T — and the ally's own reason travels with it.
  const pushers = allies.filter(a => alive(s, a)).map(a => s.facts.find(f => !f.retired && f.kind === 'targetOf' && f.holder === a && f.target === t && knows(f, v) && (f.knownBy[v]?.day ?? 0) <= day)).filter(Boolean);
  if (pushers.length >= 2) {
    const good = (r) => r && !/talked into it|is hearing|heard from|not one of them is close|would fight/.test(r);
    const lead = pushers.find(f => good(f.reason)) || pushers[0], LN = n(s, lead.holder);
    const lr = good(lead.reason) ? lead.reason : null;
    add('alliancePressure', 'situational', 18 + pushers.length * 8, `is hearing ${T}'s name from ${listNames(pushers.map(f => n(s, f.holder)))}${lr ? ` — ${LN} ${lr}` : ''}`, `${listNames(pushers.map(f => n(s, f.holder)))} ${pushers.length === 2 ? 'both' : 'all'} want ${T}.${lr ? ` ${LN} ${lr}.` : ''} I can go against my own people, or I can go along. I'm going along.`, `this wasn't only my decision — a lot of people wanted your name up`, undefined, [`My people have made up their minds about ${T}.${lr ? ` ${LN} ${lr}.` : ''} I'm not going to be the one who breaks the group over it.`, `It's not just me. ${listNames(pushers.map(f => n(s, f.holder)))} have been saying ${T}'s name all week.`]);
  }
  else if (pushers.length === 1 && getRel(s, v, pushers[0].holder).trust > 50) {
    const f = pushers[0], A = n(s, f.holder);
    add('persuaded', 'situational', 16 + getRel(s, v, f.holder).trust / 6, `was talked into it by ${A}${f.reason ? `, who ${f.reason}` : ''}`, `${A} came to me about ${T}${f.reason ? `. ${A}'s case: ${A} ${f.reason}` : ''}. I trust ${A}, and the more I watched, the more it made sense.`, `I listened to people I trust this week, and your name kept coming up`, f.knownBy[v]?.day);
  }

  // --- the game ---------------------------------------------------------------------------
  const comps = compResults(s, t).filter(r => r.day <= day);
  const wins = comps.filter(r => r.won);
  if (wins.length) {
    const names = wins.slice(-2).map(r => r.label);
    const lastWin = wins[wins.length - 1];
    const mine = compResults(s, v).find(r => r.label === lastWin.label);
    const vs = mine ? ` I was in that one too — I finished ${ordinal(mine.place)}.` : '';
    add('compThreat', 'strategic', 12 + wins.length * 10, `watched ${T} win ${listNames(names)}${wins.length > 2 ? ` (${wins.length} wins in all)` : ''}`, `${T} won ${listNames(names)}${wins.length > 2 ? `. That's ${wins.length} wins` : ''}.${vs} ${tailFor(s, v, 'comp', t)}`, `you've won ${wins.length === 1 ? names[0] : `${wins.length} competitions`}, and nobody else is going to take that shot`, lastWin.day, [`${T} has won ${wins.length === 1 ? 'once already' : `${wins.length} times`} — most recently ${lastWin.label}.${vs} Somebody has to stop that before jury.`]);
  }
  const near = comps.filter(r => !r.won && r.place === 2);
  if (!wins.length && near.length >= 1) add('compNear', 'strategic', 10 + near.length * 7, `noticed ${T} came second in ${listNames(near.slice(-2).map(r => r.label))}`, `${T} hasn't won yet, but ${T} came second in ${listNames(near.slice(-2).map(r => r.label))}.${(() => { const m = compResults(s, v).find(r => r.label === near[near.length - 1].label); return m ? ` I finished ${ordinal(m.place)} in that one.` : ''; })()} That win is coming.`, `you've been one step from winning ${near.length > 1 ? 'more than once' : 'already'}`, near[near.length - 1].day, [`Second place in ${near[near.length - 1].label}. ${T} is one good day away from the key.`]);
  const friends = activeIds(s).filter(x => x !== t && x !== v && getRel(s, x, t).aff > 45 && getRel(s, v, x).aff < 50).sort((a, c) => getRel(s, c, t).aff - getRel(s, a, t).aff);
  if (friends.length >= 3) {
    // The reason is the actual thing the speaker saw between them (their most recent good
    // moment), not a stock line about how long they've been close.
    const f0 = friends[0], ms = momentsBetween(s, t, f0, day), m = ms[ms.length - 1];
    const seen = m ? memoryOf(s, m, t, f0) : null;
    const third = seen ? seen.replace(/^([A-Z][\w'-]*) and I\b/, `${T} and $1`).replace(/\bme\b/g, T).replace(/\bmy\b/g, `${T}'s`).replace(/^I\b/, T) : null;
    const three = listNames(friends.slice(0, 3).map(x => n(s, x)));
    const mine = friends.slice(0, 3).find(x => getRel(s, v, x).aff > 35);
    add('socialThreat', 'strategic', 8 + friends.length * 4, `sees ${T} with ${three} in ${pr(s, t, 1)} corner${third ? ` (${third})` : ''}`,
      `${T} has ${three}.${third ? ` ${third.charAt(0).toUpperCase() + third.slice(1)} — I was watching.` : ''} ${mine ? `${n(s, mine)} is on my side too, until it's ${T} against me.` : `If ${T} goes up, I'm answering to ${friends.length > 3 ? 'all of them' : 'three people'} at once.`}`,
      `${three} would go to the wall for you, and I'm not one of the names you'd count`, m?.day, [`Put ${T} on the block and ${three} campaign before the keys are back in the box.`]);
  }
  const act = activeIds(s);
  if (act.length <= 9) {
    const jurors = Object.keys(s.hg).filter(x => s.hg[x].status === 'jury' && getRel(s, x, t).aff > 30 && getRel(s, x, v).aff < getRel(s, x, t).aff);
    if (jurors.length >= 2) add('endgame', 'strategic', 16 + jurors.length * 5, `counts ${listNames(jurors.map(x => n(s, x)))} on the jury as votes ${T} would get over ${pr(s, v, 0)}`, `${listNames(jurors.map(x => n(s, x)))} are on the jury, and they all like ${T} more than me. If ${T} sits next to me at the end, I lose.`, `I don't think I can beat you in front of that jury`);
  }
  const recent = weekFeedEntries(s, Math.max(1, day - 7), day);
  const carried = recent.filter(e => ['gossip', 'leak'].includes(e.type) && e.who?.[0] === t && e.who.includes(v));
  if (carried.length >= 1) {
    const e = carried[carried.length - 1];
    add('infoSpreader', 'strategic', 10 + carried.length * 6, `caught ${T} carrying stories around the house — on Day ${e.day} ${T} came to ${pr(s, v, 0)} with ${e.about && s.cast[e.about] ? `a story about ${n(s, e.about)}` : 'a rumor'}`, `On Day ${e.day}, ${T} came to me with ${e.about && s.cast[e.about] ? `a story about ${n(s, e.about)}` : 'a rumor about somebody'}. Information in this house always seems to start with ${T}.`, `a lot of the stories going around this house have started with you`, e.day, [`${T} brought me ${e.about && s.cast[e.about] ? `that thing about ${n(s, e.about)}` : 'a rumor'} on Day ${e.day}. If ${T} tells me things, ${T} tells everybody things — including about me.`]);
  }
  const pitches = recent.filter(e => (e.type === 'strategy' || e.type === 'hohPitch') && e.who?.[0] === t && e.who.includes(v) && e.target && e.target !== v);
  const pitchTargets = [...new Set(pitches.map(e => e.target))];
  if (pitchTargets.length >= 2 || (has(s, t, 'manipulative') && pitchTargets.length >= 1)) add('mastermind', 'strategic', 12 + pitchTargets.length * 5, `noticed ${T} pitched ${pitchTargets.length > 1 ? `${pitchTargets.length} different targets` : n(s, pitchTargets[0])} to ${pr(s, v, 0)} this week`, `${T} has pitched me ${pitchTargets.length > 1 ? listNames(pitchTargets.map(x => n(s, x))) : n(s, pitchTargets[0])} in the last week. ${T} is steering this house, and ${T} wants me steering it with ${pr(s, t, 0)}.`, `you've been steering this house, and I'm not going to be steered`);
  if (myAls.length && !myAls.some(a => a.members.includes(t)) && !knownTAls.length) {
    const al = myAls[0], mates = al.members.filter(x => x !== v && s.hg[x]?.status === 'active');
    const orList = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];
    if (mates.length && mates.every(x => getRel(s, x, t).aff < 20)) add('outsider', 'alliance', 4 + mates.length, `is in ${al.name || 'an alliance'} with ${listNames(mates.map(x => n(s, x)))}, and not one of them is close with ${T}`, `Nobody in ${al.name || 'my group'} — not ${orList(mates.map(x => n(s, x)))} — has a real relationship with ${T}. If someone outside our group has to go, it's ${T}.`, `you're not part of anything I'm part of, and I owe the people I am with`);
  }
  if (!out.length) {
    const backers = act.filter(x => x !== t && getRel(s, x, t).aff > 35);
    add('numbers', 'strategic', 6, backers.length ? `figures only ${listNames(backers.map(x => n(s, x)))} would fight for ${T}` : `figures nobody in the house would fight to keep ${T}`,
      backers.length ? `If ${T} goes up, who saves ${pr(s, t, 0)}? ${listNames(backers.map(x => n(s, x)))}. That's ${backers.length === 1 ? 'one vote' : 'not enough votes'}.` : `If ${T} goes up, nobody fights for ${pr(s, t, 0)}. That's not personal. That's math.`,
      backers.length ? `the numbers just aren't with you this week` : `the numbers aren't with you this week`);
  }
  // V's priority decides which reason matters most to V.
  const pri = PRIO[priorityOf(s, v)] || {};
  const early = act.length > 9;
  for (const e of out) {
    e.pw = e.w * (pri[e.kind] ?? 1);
    if (priorityOf(s, v) === 'shields' && !early && (e.kind === 'compThreat' || e.kind === 'socialThreat')) e.pw = e.w * 1.6; // shields get cashed in later
  }
  return out.sort((a, c) => c.pw - a.pw);
}

// V's own first-hand reason (not "someone talked me into it"), for passing along with a target —
// so reasons don't nest ("A was talked into it by B, who was talked into it by C...").
export function ownReason(s, v, t, day) {
  const c = caseAgainst(s, v, t, day);
  const own = c.find(x => x.kind !== 'persuaded' && x.kind !== 'alliancePressure' && x.kind !== 'numbers');
  if (own) return own.pred;
  const via = s.facts.find(f => !f.retired && f.kind === 'targetOf' && f.target === t && f.holder !== v && f.reason && knows(f, v));
  return via ? `heard from ${n(s, via.holder)} that ${n(s, via.holder)} ${via.reason}` : null;
}

// The reason that drives V's thinking about T (the same one everywhere).
export function mainReason(s, v, t, day) { return caseAgainst(s, v, t, day)[0] || null; }

// How strongly V's own history pushes toward T (added to the target score).
export function caseWeight(s, v, t, day) {
  const c = caseAgainst(s, v, t, day);
  if (!c.length) return 0;
  return Math.min(0.5, c[0].pw / 140 + c.slice(1, 3).reduce((a, x) => a + x.pw, 0) / 600);
}

// "has been telling people I'm the one who needs to go" -> "have been telling people ..."
function toYouVerb(meText) {
  return meText.replace(/^has\b/, 'have').replace(/^is\b/, 'are').replace(/^was\b/, 'were').replace(/^keeps\b/, 'keep').replace(/^(\w+?)(ies)\b/, '$1y').replace(/\btheir\b/g, 'your').replace(/\bthey\b/g, 'you');
}

// One way of saying the reason, preferring the phrasing this person hasn't used yet.
export function sayCase(rng, c, i) { if (!c) return null; const all = [c.first, ...(c.alts || [])]; return i === undefined ? rng.pick(all) : all[i % all.length]; }

// ------------------------------------------------------------------------------------------
// The same reason, in this speaker's own manner. Returns every way this person might put it:
// the core (one of the reason's phrasings, all built from the record) framed by how they talk —
// a blunt player gets to the point, an analytical one lays out the logic, a dramatic one makes it
// about how it felt. The Live Feeds' uniqueness check picks one nobody has heard before.
const LEADS = {
  blunt: ['Here it is.', 'Plain and simple:', 'I\'m not going to dress it up.', 'Look —', 'Straight up:', 'I\'ll just say it.'],
  analytical: ['Think it through.', 'Here\'s my read.', 'Objectively —', 'Lay it out and it\'s obvious.', 'The way I see the board,', 'Follow the logic.'],
  dramatic: ['I swear, I can\'t let this go.', 'Okay, I\'m just going to say it.', 'I need you to hear this.', 'I\'m about to lose it.', 'I can\'t shake it.'],
  sarcastic: ['Fun fact:', 'Oh, it gets better.', 'You\'ll love this.', 'Shocking, I know, but', 'Spoiler:', 'Great news:'],
  smooth: ['Between us,', 'Just so you have it,', 'I\'ll be honest with you, because it\'s you.', 'Quietly —', 'Here\'s what I know.', 'Keep this close.'],
  cocky: ['I called this.', 'I see everything in here.', 'Nobody else is paying attention, but', 'Trust me on this.', 'I\'ve had it figured out for days.', 'Simple read:'],
  hesitant: ['I don\'t know, maybe I\'m wrong, but', 'Okay, so — this is hard to say.', 'I keep going back and forth, but', 'Don\'t judge me.', 'I think — I\'m pretty sure —', 'This might sound bad.'],
  warm: ['Honey, listen.', 'I\'m not trying to be ugly, but', 'Bless it, but', 'I\'ve prayed on this.', 'I love everybody, but', 'Sweetheart,'],
  goofy: ['Okay, serious face.', 'No jokes for one second.', 'Real talk, which is rare for me:', 'Plot twist:', 'Put the snack down, this is important.', 'Breaking news:'],
  bubbly: ['Okay okay okay.', 'So, um, this is a lot, but', 'I literally can\'t stop thinking about it.', 'Okay, hear me out!', 'Wait, so —', 'Okay, so.'],
  chill: ['Not a big deal, but', 'Just being real,', 'Whatever, but', 'No drama, just facts:', 'So, yeah —', 'Low-key,'],
  passiveAggressive: ['Not that anyone asked, but', 'I\'m sure it\'s nothing, but', 'Funny thing:', 'I\'m just saying,', 'No offense to anyone, but', 'Interesting how'],
  awkward: ['Um. Okay. So.', 'This is weird to say out loud, but', 'Sorry, I\'m bad at this —', 'Is it okay if I just —', 'So, uh,', 'Okay, I rehearsed this.'],
};
const ENDS = {
  blunt: ['That\'s it.', 'End of story.', 'Done.', 'Not complicated.', ''], analytical: ['The math says so.', 'It only gets worse from here.', 'That\'s the whole calculation.', 'Nothing about that is emotional.', ''],
  dramatic: ['I can\'t.', 'I\'m shaking just saying it.', 'I am so done.', 'It\'s too much.', ''], sarcastic: ['Truly iconic behavior.', 'Great.', ''],
  smooth: ['Nobody else needs to know that.', 'Keep it between us.', 'Just something to think about.', ''], cocky: ['I\'m never wrong about this stuff.', 'Watch.', 'Easy.', ''],
  hesitant: ['Right? I think?', 'Maybe I\'m overthinking.', 'I don\'t know.', 'Is that crazy?', ''], warm: ['Lord help us.', 'I hate it, but it\'s true.', 'I\'m praying on it.', 'Bless it.', ''],
  goofy: ['Anyway, I need a snack.', 'Okay, jokes back on.', 'Wild times.', ''], bubbly: ['Like, what?!', 'I can\'t even.', 'Okay, I said it!', 'Ahh.', ''],
  chill: ['No stress.', 'Just facts.', ''], passiveAggressive: ['But sure, I\'m the problem.', 'Not that it matters.', 'Just an observation.', 'Anyway.', ''],
  awkward: ['Sorry. That was a lot.', 'Okay. Said it.', 'I\'m going to stop talking.', 'Is that normal to say?', ''],
};
export function voicedReason(s, rng, v, c, prefix = '') {
  if (!c) return null;
  const st = styleOf(s.cast[v]);
  const leads = ['', ...(LEADS[st] || LEADS.chill)], ends = ENDS[st] || ENDS.chill;
  const cores = [c.first, ...(c.alts || [])];
  // Alternatives are the reason's other phrasings (different content from the record), each in
  // this speaker's manner. Swapping only the opener or the tag line is not a different line,
  // so those aren't offered as alternatives.
  const out = cores.map(core => {
    const l = rng.pick(leads), e = rng.pick(ends);
    const lc = l && /(,|—|-|:|\bbut)$/.test(l.trim()) && !Object.values(s.cast).some(h => core.startsWith(h.nickname)) && !/^(I\b|I'm\b|[A-Z][a-z]+\b(?= (and|has|is|was|won|came|told|put|named|voted|promised|wants|hasn't|in|sat)))/.test(core) ? core.charAt(0).toLowerCase() + core.slice(1) : core;
    return `${prefix}${l ? l + ' ' : ''}${lc || core}${e ? ' ' + e : ''}`.replace(/\s+/g, ' ').trim();
  });
  return { t: out[0], alts: out.slice(1) };
}
