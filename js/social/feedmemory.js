// Live Feed memory: what has already been said and shown, so the feeds keep moving forward
// instead of replaying the same conversations with different names.
//
//  - Every sentence is reduced to a template (names -> X, numbers -> N, punctuation dropped), so
//    "Kayla wins at Spades" and "Luis wins at Spades" are recognized as the same line.
//  - freshRng() wraps the day's random generator: whenever a scene picks a phrase or a variant
//    from a list, it prefers options nobody has used recently, anywhere in the house.
//  - repetitive() checks a finished entry against the history (exact duplicates, near-identical
//    summaries, recycled dialogue) so it can be rejected and replaced before it reaches the feeds.
//  - remember() records an accepted entry: its lines, its summary, the activity and the pairing.

import { checkLine, registerLine, purgeScope, noteRejection, pruneLine } from '../narrative/registry.js';
import { rethinkOptions } from './rethink.js';

let namesKey = '', namesRe = null;
function nameRe(s) {
  const names = Object.values(s.cast).map(c => c.nickname).filter(Boolean);
  const key = names.join('|');
  if (key !== namesKey) {
    namesKey = key;
    namesRe = names.length ? new RegExp(`\\b(${names.sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})('s)?\\b`, 'g') : null;
  }
  return namesRe;
}

export function tpl(s, text) {
  let t = String(text || '');
  const re = nameRe(s);
  if (re) t = t.replace(re, 'X');
  return t.toLowerCase().replace(/\d+/g, 'n').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function mem(s) {
  s.feedMemory ||= { lines: {}, sums: {}, acts: {}, pairs: {}, rejected: 0, rejectedReasons: {} };
  return s.feedMemory;
}

// Wrap the generator so phrase choices avoid what the house has said in the last `window` days.
export function freshRng(s, rng, day, window = 999) {
  const m = mem(s);
  const f = Object.create(rng);
  f.pick = (arr) => {
    if (!Array.isArray(arr) || arr.length < 2 || typeof arr[0] !== 'string' || !arr.some(x => typeof x === 'string' && (x.length >= 12 || x.includes(' ')))) return rng.pick(arr);
    const age = (x) => { const d = m.lines[tpl(s, x)]; return d === undefined ? Infinity : day - d; };
    const fresh = arr.filter(x => age(x) > window);
    const choice = fresh.length ? rng.pick(fresh) : arr.slice().sort((a, b) => age(b) - age(a))[0];
    return choice;
  };
  return f;
}

const isAction = (l) => !l.sp;

// Returns a reason string if the entry would repeat the feeds, else null.
// Only everyday-life entries can be thrown away and replaced: game conversations and conflict
// beats have already changed what people know and feel, so those are kept varied at the source
// (fresh phrase choice, larger variant pools) instead of being discarded after the fact.
const REPLACEABLE = new Set(['activity', 'group', 'solo', 'chat', 'cooking', 'workout', 'hangout', 'joke', 'smalltalk', 'storytelling', 'chores', 'convo', 'groupTalk', 'invented']);
export function repetitive(s, e, day) {
  const m = mem(s);
  if (e.type === 'update' && e.kind === 'event') return null;
  // Game talk, conflict beats and emotional scenes have already changed the game when they are
  // generated (a promise made, a fact learned, a grudge formed). Throwing one away afterwards
  // would leave an event nobody saw, so they are kept fresh BEFORE generation instead: the story
  // ledger (js/social/ledger.js) refuses to re-run a situation — same pair, same target, same
  // pitch — until something new is on the table. Only everyday-life scenes are re-rolled here.
  if (!REPLACEABLE.has(e.type) && !(e.type === 'update' && e.kind === 'routine')) return null;
  // Season-wide: a scene whose summary or whose dialogue has been heard before (names aside) is
  // re-rolled, however long ago it was.
  const sum = tpl(s, e.summary);
  const lastSum = m.sums[sum];
  if (lastSum !== undefined && day - lastSum < 10) return 'summary repeats Day ' + lastSum;
  const spoken = (e.lines || []).filter(l => !isAction(l) && String(l.t).split(/\s+/).length >= 6);
  // (spoken lines are made unique by uniqueLines() before this check)
  // The same activity with the same people two days running is a rerun, not a new moment.
  if (e.activity) { const k = e.activity + ':' + (e.who || []).slice().sort().join(','); if (m.acts[k] !== undefined && day - m.acts[k] < 3) return 'same activity, same people'; }
  return null;
}

export function remember(s, e, day) {
  const m = mem(s);
  m.sums[tpl(s, e.summary)] = day;
  for (const l of e.lines || []) if (l.t && String(l.t).length >= 8) m.lines[tpl(s, l.t)] = day;
  if (e.activity) m.acts[e.activity + ':' + (e.who || []).slice().sort().join(',')] = day;
  const w = (e.who || []).slice(0, 2).sort().join(',');
  if (w.includes(',')) m.pairs[w] = (m.pairs[w] || 0) + 1;
}

export function noteRejected(s, reason) {
  const m = mem(s);
  m.rejected++;
  const k = reason.replace(/Day \d+/, 'Day N').replace(/^.* is not in the house.*$/, 'participant not in the house');
  m.rejectedReasons[k] = (m.rejectedReasons[k] || 0) + 1;
}

// Keep the memory from growing without bound: forget lines nobody has used in 45 days.
export function pruneMemory(s, day) {
  const m = mem(s);
  for (const [t, d] of Object.entries(m.acts)) if (day - d > 45) delete m.acts[t];   // lines and summaries are kept all season
}

export function staleLine(s, text, day, window = 14) {
  const d = mem(s).lines[tpl(s, text)];
  return d !== undefined && day - d < window;
}

// For game and conflict scenes (which can't be thrown away once they've happened): drop spoken
// lines the house has already heard this season, as long as the conversation still stands
// (its opening exchange is kept, and at least three lines remain).
export function dropRecycled(s, e) {
  const m = mem(s);
  const lines = e.lines || [];
  const keep = lines.filter((l, i) => {
    if (isAction(l) || i <= 1) return true;
    if (String(l.t).split(/\s+/).length < 5) return true;
    return m.lines[tpl(s, l.t)] === undefined;
  });
  if (keep.length >= 3 && keep.length < lines.length) { e.lines = keep; return lines.length - keep.length; }
  return 0;
}

// No spoken line of six words or more is said twice in a season (names and numbers don't make a
// line different). For each repeat: use another phrasing of the same content if the generator
// supplied one; otherwise, if the line is just conversational glue (no names, days, quotes or
// facts in it), leave it out — the conversation keeps its substance. A line that carries the
// scene's content and can't be re-phrased stays only if nothing else in the scene carries content.
// Returns false if nothing worth airing is left (the scene is then regenerated or skipped).
function essential(s, l) {
  if (l.ess) return true;
  const t = String(l.t);
  if (/\d|"/.test(t)) return true;
  const re = nameRe(s); const names = re ? (t.match(re) || []).length : 0;
  return names >= 2;
}
export function uniqueLines(s, e) {
  const m = mem(s);
  const lines = e.lines || [];
  const seenHere = new Set();
  const drop = new Set();
  lines.forEach((l, i) => {
    if (!l.sp || String(l.t).split(/\s+/).length < 6) return;
    let k = tpl(s, l.t);
    if (m.lines[k] === undefined && !seenHere.has(k)) { seenHere.add(k); return; }
    const alt = (l.alts || []).find(x => { const kk = tpl(s, x); return m.lines[kk] === undefined && !seenHere.has(kk); });
    if (alt) { l.t = alt; seenHere.add(tpl(s, alt)); return; }
    drop.add(i);
  });
  if (!drop.size) return true;
  // A repeated line survives only if it is the one thing carrying the scene's content.
  let kept = false;
  const keep = lines.filter((l, i) => {
    if (!drop.has(i)) return true;
    if (!kept && essential(s, l) && !lines.some((o, j) => j !== i && !drop.has(j) && o.sp)) { kept = true; return true; }
    return false;
  });
  const spokenLeft = keep.filter(l => l.sp).length;
  // Everyday scenes with nothing new to say are thrown away and replaced. Game scenes have already
  // changed the game, so they stay as a feed highlight (summary and stage directions) without
  // the recycled dialogue.
  if (!spokenLeft && REPLACEABLE.has(e.type)) return false;
  if (!keep.length) keep.push({ sp: null, t: e.summary });
  e.lines = keep;
  return true;
}

// The season-wide registry gate (js/narrative/registry.js). Every spoken line of the scene is
// checked before the scene is accepted. A line that fails is replaced by one of its own
// alternatives, then by something the speaker could actually say here (rethink.js: a real
// memory with the listener, their own reason about the person under discussion, something they
// know, what they just went through). If nothing passes, the line is left out. An everyday scene
// left with nothing to say is rejected and replaced; a game scene keeps its stage directions.
export function claimEntry(s, rng, e, day) {
  e.uid ||= `${day}.${(s._feedUid = (s._feedUid || 0) + 1)}`;
  const scope = `pend:${e.uid}`;
  const keep = [];
  let rethought = null;
  (e.lines || []).forEach((l, j) => {
    if (!l.sp) { keep.push(l); return; }
    const prov = { src: 'feed', event: `feed:${e.uid}#${j}`, scope, speaker: l.sp, day, week: s.weekIndex, type: e.type };
    const first = checkLine(s, l.t, prov);
    if (!first) { registerLine(s, l.t, prov); keep.push(l); return; }
    const pick = (opts) => opts.find(o => o && !checkLine(s, o, prov));
    let alt = pick(l.alts || []);
    if (!alt) alt = pruneLine(s, l.t, prov)?.text;
    else noteRejection(s, l.t, first, prov);
    if (!alt) { rethought ||= rethinkOptions(s, rng, l.sp, e, day); alt = pick(rethought.filter(o => !keep.some(k => k.t === o))); }
    if (!alt) return;
    registerLine(s, alt, prov);
    keep.push({ ...l, t: alt, was: l.t });
  });
  // A scene that had dialogue and lost all of it is replaced; a scene that never had any (time
  // alone, someone asleep) is fine as it is.
  const spokenLeft = keep.filter(l => l.sp).length, hadSpoken = (e.lines || []).some(l => l.sp);
  if (!spokenLeft && hadSpoken && REPLACEABLE.has(e.type)) { purgeScope(s, scope); return false; }
  if (!keep.length) keep.push({ sp: null, t: e.summary });
  for (const l of keep) delete l.alts;
  e.lines = keep;
  return true;
}

// Has the house already heard this line this season (names and numbers aside)? Generators use
// this to pick a way of saying something that hasn't been said.
export function isFresh(s, text, alsoUsed) {
  const k = tpl(s, text);
  if (alsoUsed && alsoUsed.has(k)) return false;
  return mem(s).lines[k] === undefined;
}
export function pickFresh(s, options, alsoUsed) {
  for (const o of options) if (o && isFresh(s, o, alsoUsed)) { if (alsoUsed) alsoUsed.add(tpl(s, o)); return o; }
  return null;
}
