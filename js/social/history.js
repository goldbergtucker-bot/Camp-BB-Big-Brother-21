// The season's persistent record of what actually happened between people.
//
// Every generator (Live Feeds, Diary Rooms, nominations, episodes, the stats pages) reads the same
// record instead of inventing its own explanation. Three things are kept:
//
//   events  — specific things that happened: who did what, to whom, where, what was said, who
//             saw it or heard about it, and what it led to. "Kayla left her dishes in the sink
//             again and laughed when Delia asked" is an event; "Kayla annoys Delia" is not.
//   plans   — each houseguest's target decisions with their history: when the idea started, what
//             caused it, who they talked to, who pushed back, whether the target changed, and the
//             final reasoning.
//   moments — the positive side of relationships (a story told, a joke that stuck, comfort after
//             a nomination), so a Diary Room about a friendship can point at the real moment.
//
// Everything is keyed to days, so content built later can't use what someone didn't know yet.

const n = (s, id) => s.cast[id]?.nickname || '?';

function H(s) { return (s.hist ||= { events: [], plans: {}, seq: 0 }); }

// ev: { day, kind, actor, subject, who, where, text, said, tone ('neg'|'pos'|'romance'|'game'),
//       knownBy: [ids], data }
export function logEvent(s, ev) {
  const h = H(s);
  const e = { id: 'e' + (++h.seq), day: ev.day ?? s.socialDay ?? s.weekState?.day ?? 1, week: s.weekIndex, tone: 'neg', knownBy: [], who: [], ...ev };
  e.knownBy = [...new Set([...(e.knownBy || []), ...(e.who || []), e.actor, e.subject].filter(x => x && s.cast[x]))];
  h.events.push(e);
  if (h.events.length > 12000) h.events.splice(0, h.events.length - 12000);
  return e;
}

export function hear(s, e, who) { if (e && who && !e.knownBy.includes(who)) e.knownBy.push(who); }

export function eventsKnown(s, v, pred = () => true, day = 999) {
  return H(s).events.filter(e => e.knownBy.includes(v) && e.day <= day && pred(e));
}

// Things t did that hurt or bothered v, that v knows about (newest first).
export function wrongsBy(s, v, t, day = 999) {
  return eventsKnown(s, v, e => e.tone === 'neg' && e.actor === t && (e.subject === v || (e.data?.alsoHurts || []).includes(v)), day).reverse();
}

// The good moments between two people (oldest first).
export function momentsBetween(s, a, b, day = 999) {
  return H(s).events.filter(e => (e.tone === 'pos' || e.tone === 'romance') && e.day <= day && e.who.includes(a) && e.who.includes(b));
}

// Petty friction with a memory: the specific incident is kept, not just a number.
export function irritate(s, a, b, amount, day, what, where) {
  if (!s.cast[a] || !s.cast[b] || a === b) return;
  const m = s.memory[a];
  (m.annoy ||= {})[b] = (m.annoy[b] || 0) + amount;
  logEvent(s, { day, kind: 'irritation', actor: b, subject: a, who: [a, b], text: what, where, tone: 'neg', data: { amount } });
}

// ------------------------------------------------------------------------------------------
// Target plans. A plan is one houseguest's current idea of who should go and why.
export function currentPlan(s, owner) { return H(s).plans[owner]?.slice(-1)[0] || null; }
export function planHistory(s, owner) { return H(s).plans[owner] || []; }

// reason: an evidence item from case.js ({ key, third, first, day, cat }).
export function setPlan(s, owner, target, reason, day, via = 'own') {
  const list = (H(s).plans[owner] ||= []);
  const cur = list[list.length - 1];
  if (cur && cur.target === target && !cur.closed) {
    if (reason && reason.key !== cur.reason?.key) cur.updates.push({ day, reason });
    return cur;
  }
  if (cur && !cur.closed) { cur.closed = { day, why: 'changed', to: target }; }
  const p = { owner, target, startedDay: day, week: s.weekIndex, via, reason, consulted: [], opposedBy: [], updates: [], from: cur && !cur.closed?.why?.startsWith('evicted') ? cur.target : null };
  list.push(p);
  if (list.length > 40) list.splice(0, list.length - 40);
  return p;
}

export function consultPlan(s, owner, ally, response, day, note) {
  const p = currentPlan(s, owner);
  if (!p || p.closed) return;
  p.consulted.push({ who: ally, response, day, note });
  if (response === 'oppose') p.opposedBy.push(ally);
}

export function closePlans(s, target, day, why) {
  for (const list of Object.values(H(s).plans)) {
    const p = list[list.length - 1];
    if (p && p.target === target && !p.closed) p.closed = { day, why };
  }
}

// A plain-English account of how a plan developed (used by the stats page and the episode).
export function planStory(s, p) {
  if (!p) return '';
  const T = n(s, p.target), O = n(s, p.owner);
  const out = [`Day ${p.startedDay}: ${O} decided ${T} should go${p.from ? ` (before that, ${O}'s target was ${n(s, p.from)})` : ''}${p.reason ? ` — ${p.reason.third}` : ''}.`];
  if (p.via && p.via !== 'own' && s.cast[p.via]) out.push(`The idea came from ${n(s, p.via)}.`);
  for (const c of p.consulted) out.push(`Day ${c.day}: talked it over with ${n(s, c.who)}, who ${c.response === 'agree' ? 'agreed' : c.response === 'oppose' ? 'pushed back' : c.response === 'fake' ? 'said yes but didn\'t mean it' : 'wasn\'t sure'}${c.note ? ` (${c.note})` : ''}.`);
  for (const u of p.updates) out.push(`Day ${u.day}: a new reason — ${u.reason.third}.`);
  if (p.closed) out.push(p.closed.why === 'changed' ? `Day ${p.closed.day}: switched targets to ${n(s, p.closed.to)}.` : `Day ${p.closed.day}: ${p.closed.why}.`);
  return out.join(' ');
}

// ------------------------------------------------------------------------------------------
// Every Live Feed scene that airs is recorded as an event, so later conversations and Diary Rooms
// can point at it ("you sat with me on Day 9 when I was homesick").
const POS = new Set(['activity', 'personal', 'friendship', 'emotional', 'smalltalk', 'cooking', 'workout', 'hangout', 'joke', 'lateNightTalk', 'group', 'chores', 'celebration']);
export function recordScene(s, e, day) {
  if (!e || !e.who?.length || e.type === 'update') return null;
  const tone = e.type === 'flirt' ? 'romance' : POS.has(e.type) && !(e.tags || []).includes('friction') && !(e.type === 'chores' && /annoyed/.test(e.summary)) ? 'pos' : 'scene';
  return logEvent(s, { day, kind: 'scene', who: e.who.slice(), where: e.where, tone, text: e.summary, data: { story: e.story ? String(e.story).split(/\s+/).slice(0, 7).join(' ').replace(/[,.;:!?]+$/, '') : undefined, etype: e.type, shape: e.shape, target: e.target, activity: e.activity, topic: e.topic, stage: e.stage, beat: e.beat, teller: e.teller, comforter: e.comforter, about: e.about, hour: e.hour, hoh: e.hoh } });
}

const ACT_PAST = { chess: 'played chess', cards: 'played cards', boardGames: 'played board games', pool: 'shot pool', wordGames: 'played word games', trivia: 'quizzed each other', cooking: 'cooked dinner', baking: 'baked', workout: 'worked out', yoga: 'did yoga', swimming: 'swam laps', sunbathing: 'laid out by the pool', singing: 'sang', dancing: 'danced in the kitchen', crafts: 'did crafts', storytelling: 'told stories', pranks: 'pulled a prank', basketball: 'shot hoops', makeovers: 'did makeovers', napping: 'napped in the hammock' };
const TOPIC = { childhood: 'growing up', family: 'family', career: 'work back home', embarrassing: 'the most embarrassing day of their life', hardship: 'the hardest stretch of their life', insecurity: 'an insecurity that has followed them around for years', dating: 'dating', ambition: 'what they want out of life', hobby: 'what they do for fun' };

// One sentence, from `me`'s point of view, about a shared moment with `other`. Null if there's
// nothing specific to say.
export function memoryOf(s, e, me, other) {
  const N = n(s, other), d = e.data || {}, t = d.etype;
  const day = `on Day ${e.day}`;
  const at = e.where && !['house', 'private', 'late night', 'around the house'].includes(e.where) ? ` ${/^(the|a) /.test(e.where) ? (/(room|bedroom|kitchen|backyard|hammock|lounge|pool|stairs|table|swing|bathroom|pantry)/.test(e.where) ? 'in ' : 'at ') + e.where : 'in ' + e.where}` : '';
  const hr = d.hour != null ? (d.hour >= 24 || d.hour < 5 ? ' at 2 a.m.' : d.hour >= 18 ? ' after dinner' : d.hour < 12 ? ' one morning' : '') : '';
  if (t === 'talk' && d.third) return me === e.actor ? `I told ${N} that ${d.mine}${at} ${day}` : `${N} told me ${d.third}${at} ${day}`;
  if (t === 'activity' && d.invented) return `${N} and I ${d.invented}${at}${hr} ${day}`;
  if (t === 'activity' && ACT_PAST[d.activity]) return `${N} and I ${ACT_PAST[d.activity]}${at}${hr} ${day}`;
  if (t === 'personal') {
    const pl = pr(s, d.teller, 2) === 'they';
    const topic = (TOPIC[d.topic] || 'home').replace(/\bthey want\b/g, pl ? 'they want' : `${pr(s, d.teller, 2)} wants`).replace(/\bthey do\b/g, pl ? 'they do' : `${pr(s, d.teller, 2)} does`).replace(/\bthey\b|\bthem\b|\btheir\b/g, w => ({ they: pr(s, d.teller, 2), them: pr(s, d.teller, 0), their: pr(s, d.teller, 1) })[w] || w);
    if (d.teller === other) return `${N} told me about ${topic}${d.story ? ` ("${d.story}…")` : ''}${at} ${day}`;
    if (d.teller === me) return `I told ${N} about ${(TOPIC[d.topic] || 'home').replace(/\btheir\b/g, 'my').replace(/\bthey\b/g, 'I').replace(/\bthem\b/g, 'me')} ${day}`;
  }
  if (t === 'emotional') return (d.comforter ? d.comforter === other : e.who[1] === other) ? `${N} sat with me${at} when I was having a hard time ${day}` : `I sat with ${N}${at} when ${pr(s, other, 2)} was having a hard time ${day}`;
  if (t === 'friendship') return `${N} and I stayed up talking${at || ' on the HOH stairs'}${hr && hr !== ' at 2 a.m.' ? hr : ''} ${day}`;
  if (t === 'cooking') return `${N} and I cooked together${hr} ${day}`;
  if (t === 'workout') return `${N} and I worked out together${hr} ${day}`;
  if (t === 'lateNightTalk') return `${N} and I talked until 3 a.m. ${day}`;
  if (t === 'joke' || t === 'group') return `${N} and I were the ones laughing hardest ${day}`;
  // Game moments they shared (used when people look back; positive-only lists skip these).
  const W = e.where && !['house', 'private', 'late night'].includes(e.where) ? ` in ${e.where}` : '';
  const T = d.target && s.cast[d.target] ? n(s, d.target) : null, Ab = d.about && s.cast[d.about] ? n(s, d.about) : null;
  if (t === 'strategy' && T && d.target !== me && d.target !== other) return `${N} and I sat${W}${hr} ${day} and agreed ${T} had to go`;
  if (t === 'strategy' && d.shape === 'juryMath') return `${N} and I counted jury votes${W} ${day}`;
  if (t === 'gossip' && Ab && d.about !== me && d.about !== other) return `${N} and I were${W || ' off in a corner'} ${day} talking about ${Ab}`;
  if (t === 'alliance') return `${N} and I were both in that alliance meeting${W} ${day}`;
  if ((t === 'hohRoom' || t === 'celebration') && e.who[0] === other) return `I was up in the HOH room with ${N} ${day}, the night ${pr(s, other, 2)} won`;
  if ((t === 'hohRoom' || t === 'celebration') && e.who[0] === me) return `${N} came up to celebrate with me ${day}, the night I won HOH`;
  if (t === 'deliberation' && d.hoh === other) return `${N} pulled me into the HOH room ${day} to talk nominations`;
  if (t === 'deliberation' && d.hoh === me) return `I brought ${N} up to the HOH room ${day} to talk nominations`;
  if (t === 'campaign') return e.who[0] === other ? `${N} campaigned to me${W} ${day}` : `I campaigned to ${N}${W} ${day}`;
  if (t === 'hohPitch') return e.who[0] === other ? `${N} came up to the HOH room ${day} to pitch me a name` : `I went up to ${N}'s HOH room ${day} with a name`;
  if (t === 'conflict' && e.who.indexOf(me) > 1 && e.who.indexOf(other) > 1) return `${N} and I both watched that fight ${day}`;
  if (t === 'flirt' && d.stage === 'mutual') return `${N} and I flirted${W} ${day}`;
  if (e.kind === 'vetoSave' && e.actor === other) return `${N} used the Veto on me ${day}`;
  if (e.kind === 'defended' && e.actor === other) return `${N} stuck up for me ${day} when people were talking behind my back`;
  return null;
}
const PRN = { M: ['him', 'his', 'he'], F: ['her', 'her', 'she'], NB: ['them', 'their', 'they'] };
function pr(s, id, i) { return (PRN[s.cast[id]?.gender] || PRN.NB)[i]; }

// The most meaningful shared moment (romance excluded), preferring the more personal kinds.
export function bestMemory(s, me, other, day = 999) {
  const rank = { personal: 5, emotional: 5, friendship: 4, vetoSave: 6, defended: 5, lateNightTalk: 3, activity: 2, cooking: 2, workout: 2, joke: 1, group: 1 };
  const evs = momentsBetween(s, me, other, day).filter(e => e.tone === 'pos');
  let best = null, bs = -1;
  for (const e of evs) { const r = (rank[e.data?.etype] || rank[e.kind] || 0) + e.day / 200; if (r > bs && memoryOf(s, e, me, other)) { best = e; bs = r; } }
  return best;
}
