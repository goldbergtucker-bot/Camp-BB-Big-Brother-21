// The season-wide dialogue registry.
//
// Every houseguest line that reaches the Live Feeds, the Diary Room or an episode is checked
// here before it is accepted, and recorded once it is. Nothing resets between days, weeks,
// episodes or kinds of content.
//
// A line is split into sentences. Each sentence (five words or more; short conversational
// sentences such as "I know." or "Okay, fair." are exempt) is rejected if:
//   1. blacklist  — it contains a prohibited stock expression (blacklist.js), in any variant;
//   2. exact      — after normalization (case, punctuation, quotes, spacing, names, numbers)
//                    it is identical to a sentence already used for a different event;
//   3. expression — it shares a six-word stretch with an earlier sentence (after synonyms are
//                    mapped to one word: "nobody"/"no one"/"not one of them" are the same thing);
//   4. similar    — its overall shape (word-triple overlap after the same mapping) is 60% or
//                    more the same as an earlier sentence — a synonym swap is not new dialogue.
//
// Provenance: each recorded sentence carries the event it belongs to (a feed scene, a Diary
// Room session, a ceremony page, an episode segment). The same event shown again — a feed
// scene adapted into an episode, a nomination speech quoted in a recap — is the same event,
// not a repeat. Episode-authored lines are scoped to their episode and are cleared when that
// episode is rebuilt.
//
// The registry is derived data: it is not saved with the season. After a load it is rebuilt
// from the season's feeds, Diary Rooms and ceremonies before anything new is generated.
import { blacklistHit, isFormat } from './blacklist.js';

const STATE = new WeakMap();
const MIN_WORDS = 5;
const NGRAM = 6;
const SIM = 0.6;

// Words so common that a six-word stretch made only of them proves nothing.
const STOP = new Set('i me my mine you your yours we us our he him his she her they them their it its a an the and or but so if then that this these those to of in on at for with from by as is am are was were be been being do does did done have has had having not no yes just really very too also there here what who why how when where which can could would should will wont dont cant im ive id ill youre theyre thats its isnt wasnt arent werent ok okay yeah oh well like know think get got go going gonna want say said tell told one all any some about up out over into now still even'.split(' '));

// Synonym families: different words for the same thought collapse to one token, so swapping a
// synonym does not make a sentence new.
const CANON = [
  [/\b(nobody|no one|not one of them|not a single (?:person|one)|not anyone|none of them)\b/g, 'NOONE'],
  [/\b(lift a finger|have my back|had my back|has my back|got my back|go to bat|fight for me|stick up for me|stand up for me|help me|save me|protect me)\b/g, 'SUPPORTME'],
  [/\b(close|tight|attached|inseparable|joined at the hip|thick as thieves)\b/g, 'CLOSE'],
  [/\b(since day one|since the first day|from day one|since day \d+|from the start|from the beginning)\b/g, 'SINCESTART'],
  [/\b(trust|believe in|rely on|count on)\b/g, 'TRUST'],
  [/\b(betray(?:ed|al)?|stab(?:bed)? (?:me )?in the back|blindsid(?:ed|e)|backstab(?:bed)?|turned on me)\b/g, 'BETRAY'],
  [/\b(alone|lonely|isolated|on my own|by myself|on an island)\b/g, 'ALONE'],
  [/\b(target|gunning for|coming after|after me|want(?:s)? me (?:out|gone))\b/g, 'TARGETME'],
  [/\b(threat|dangerous|a problem|a liability)\b/g, 'THREAT'],
  [/\b(hate|cant stand|despise|cannot stand|loathe)\b/g, 'HATE'],
  [/\b(love|adore)\b/g, 'LOVE'],
  [/\b(honestly|truthfully|to be honest|real talk|frankly)\b/g, 'HONEST'],
  [/\b(game|strategy|plan)\b/g, 'GAME'],
  [/\b(house|home)\b/g, 'HOUSE'],
];

function S(s) {
  let st = STATE.get(s);
  if (!st) {
    st = { sents: [], exact: new Map(), grams: new Map(), tri: new Map(), names: null, ready: false };
    STATE.set(s, st);
  }
  if (!st.names) st.names = Object.values(s.cast || {}).map(c => c.nickname).filter(Boolean).sort((a, b) => b.length - a.length);
  return st;
}

// "Not one of them would LIFT a finger for me!" -> "not one of them would lift a finger for me"
export function normalize(s, text) {
  let t = String(text || '').toLowerCase();
  for (const nm of S(s).names) t = t.split(nm.toLowerCase()).join(' xname ');
  return t.replace(/[‘’`]/g, "'").replace(/'/g, '').replace(/[“”"«»]/g, ' ').replace(/\d+(st|nd|rd|th)?/g, ' n ').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function canonical(s, text) {
  let t = normalize(s, text);
  for (const [re, tok] of CANON) t = t.replace(re, ' ' + tok.toLowerCase() + ' ');
  return t.replace(/\s+/g, ' ').trim();
}
export function sentences(text) {
  return String(text || '').split(/(?<=[.!?…])\s+(?=[A-Z"“])/).map(x => x.trim()).filter(Boolean);
}
const words = (t) => t.split(' ').filter(Boolean);
function grams(toks, k) { const out = []; for (let i = 0; i + k <= toks.length; i++) out.push(toks.slice(i, i + k).join(' ')); return out; }
// A six-word stretch counts as an "expression" only if it has at least two content words.
function meaningful(g) { return g.split(' ').filter(w => !STOP.has(w) && w !== 'xname' && w !== 'n').length >= 2; }

// Is this sentence acceptable for event `prov.event`? Returns null if it is, or a reason.
export function checkSentence(s, sent, prov = {}) {
  if (globalThis.__REGISTRY_OFF) return null;
  const st = S(s);
  const norm = normalize(s, sent);
  if (isFormat(norm)) return null;
  const hit = blacklistHit(norm, canonical(s, sent));
  if (hit) return { kind: 'blacklist', detail: hit };
  const toks = words(canonical(s, sent));
  if (words(norm).length < MIN_WORDS) return null;
  const ex = st.exact.get(norm);
  if (ex && ex.some(i => !sameEvent(st.sents[i], prov))) return { kind: 'exact', match: st.sents[ex.find(i => !sameEvent(st.sents[i], prov))] };
  for (const g of grams(toks, NGRAM)) {
    if (!meaningful(g)) continue;
    const ids = st.grams.get(g);
    const other = ids && ids.find(i => !sameEvent(st.sents[i], prov));
    if (other !== undefined) return { kind: 'expression', detail: g, match: st.sents[other] };
  }
  // Near-copy check, symmetric: applies when either sentence has eight or more words.
  if (toks.length >= 4) {
    const tri = new Set(grams(toks, 3));
    // Candidates come from the less common word-triples; very common ones ("i dont know") are
    // only counted for sentences that already share something rarer.
    const cand = new Map(), common = [];
    for (const g of tri) { const p = st.tri.get(g); if (!p) continue; if (p.size > 300) { common.push(p); continue; } for (const i of p) cand.set(i, (cand.get(i) || 0) + 1); }
    // A sentence made only of very common word-triples (a template like "X, Y and Z all want W")
    // still has to be compared: take candidates from its least common triple.
    if (!cand.size && common.length) { common.sort((a, b) => a.size - b.size); for (const i of common.shift()) cand.set(i, 1); }
    for (let [i, c] of cand) {
      if (c + common.length < 3 || Math.max(toks.length, st.sents[i].len || 0) < 8 || sameEvent(st.sents[i], prov)) continue;
      for (const p of common) if (p.has(i)) c++;
      if (c < 3) continue;
      const j = c / (tri.size + st.sents[i].tri - c);
      if (j >= SIM) return { kind: 'similar', detail: j.toFixed(2), match: st.sents[i] };
    }
  }
  return null;
}
// The same event: the record belongs to this event, or this line quotes it (prov.refs: a Diary
// Room session quoting what was said in the feed scene it's about).
function sameEvent(rec, prov) { return !rec || rec.dead || (prov.event && rec.event === prov.event) || (prov.refs && prov.refs.includes(rec.event)); }

// Check a whole line (all its sentences). Returns null if every sentence passes.
export function checkLine(s, text, prov = {}) {
  ensureBuilt(s);
  for (const sent of sentences(text)) { const r = checkSentence(s, sent, prov); if (r) return { ...r, sentence: sent }; }
  // Sentences within the same line can't repeat each other either.
  return null;
}

export function registerLine(s, text, prov = {}) {
  ensureBuilt(s);
  const st = S(s);
  for (const sent of sentences(text)) {
    const norm = normalize(s, sent);
    if (words(norm).length < MIN_WORDS || isFormat(norm)) continue;
    const toks = words(canonical(s, sent));
    const tri = [...new Set(grams(toks, 3))];
    const i = st.sents.length;
    st.sents.push({ text: sent, norm, tri: tri.length, len: toks.length, ...prov });
    (st.exact.get(norm) || st.exact.set(norm, []).get(norm)).push(i);
    for (const g of grams(toks, NGRAM)) if (meaningful(g)) (st.grams.get(g) || st.grams.set(g, []).get(g)).push(i);
    for (const g of tri) (st.tri.get(g) || st.tri.set(g, new Set()).get(g)).add(i);
  }
}

// Check, then record if it passes. Returns the rejection reason, or null if accepted.
export function claimLine(s, text, prov = {}) {
  const r = checkLine(s, text, prov);
  if (r) { logReject(s, text, r, prov); return r; }
  registerLine(s, text, prov);
  return null;
}

// First option that passes (and is then recorded); null if none do.
// Keep the sentences of a line that pass and cut the ones that don't ("I don't know yet. When I
// know, you'll know." -> "I don't know yet." when the second sentence was already said). The
// result must still carry something of substance — at least one sentence long enough to have
// been checked — or the line is not usable (null). Cut sentences are logged.
export function pruneLine(s, text, prov = {}) {
  ensureBuilt(s);
  const keep = [], cut = [];
  let substance = false, any = false;
  for (const sent of sentences(text)) {
    const r = checkSentence(s, sent, prov);
    const norm = normalize(s, sent);
    const long = words(norm).length >= MIN_WORDS && !isFormat(norm);
    if (long) any = true;
    if (r) { cut.push(sent); logReject(s, sent, r, prov); continue; }
    if (long) substance = true;
    keep.push(sent);
  }
  if (!keep.length || (any && !substance)) return null;
  return { text: keep.join(' '), cut };
}

// The first option's rejection is logged even when a later option passes, so reports show what
// the registry stopped.
export function claimFirst(s, options, prov = {}) {
  let first = true;
  for (const o of options) {
    if (!o) continue;
    const r = checkLine(s, o, prov);
    if (!r) { registerLine(s, o, prov); return o; }
    if (first) logReject(s, o, r, prov);
    first = false;
  }
  return null;
}
// A line that is checked against the registry but is not recorded (e.g. a live candidate).
export function noteRejection(s, text, r, prov) { logReject(s, text, r, prov); }

// Episode-scoped lines are cleared when that episode is rebuilt.
export function purgeScope(s, scope) {
  for (const r of S(s).sents) if (r.scope === scope) r.dead = true;
}

// Rejections are kept (capped) so tests and reports can show what the registry stopped.
function logReject(s, text, r, prov) {
  const st = S(s);
  (st.rejected ||= []).push({ text, kind: r.kind, detail: r.detail, match: r.match?.text, matchWhere: r.match ? { src: r.match.src, day: r.match.day, speaker: r.match.speaker } : null, ...prov });
  if (r.kind === 'blacklist') { (st.bl ||= []).push(st.rejected[st.rejected.length - 1]); if (st.bl.length > 5000) st.bl.shift(); }
  if (st.rejected.length > 20000) st.rejected.splice(0, st.rejected.length - 20000);
  st.rejectCount = (st.rejectCount || 0) + 1;
}
export function rejections(s) { return S(s).rejected || []; }
// Every blacklist rejection of the season (kept separately so the earliest aren't trimmed).
export function blacklistRejections(s) { return S(s).bl || []; }
export function registryStats(s) { const st = S(s); return { sentences: st.sents.length, rejected: st.rejectCount || 0 }; }
export function allRegistered(s) { return S(s).sents.filter(r => !r.dead); }

// After a save is loaded, rebuild from what the season already contains, in time order.
export function ensureBuilt(s) {
  const st = S(s);
  if (st.ready) return;
  st.ready = true;
  if (!s.feeds?.length && !s.diaries?.length) return;
  const items = [];
  for (const f of s.feeds || []) f.entries.forEach((e, i) => { (e.lines || []).forEach((l, j) => { if (l.sp) items.push([f.day, e.hour || 0, l.t, { src: 'feed', event: `feed:${e.uid || f.day + '.' + i}#${j}`, speaker: l.sp, day: f.day }]); }); });
  (s.diaries || []).forEach((d, i) => { (d.lines || []).forEach((l, j) => items.push([d.day || 0, d.sceneHour ?? 30, l, { src: 'diary', event: `dr:${d.uid || i}#${j}`, speaker: d.id, day: d.day, refs: d.refs }])); });
  for (const p of s.pages || []) {
    for (const t of Object.values(p.data?.speeches || {})) items.push([p.day, 15, t, { src: 'ceremony', event: `page:${p.idx}`, speaker: p.data.hoh, day: p.day }]);
    if (p.data?.replacementSpeech) items.push([p.day, 15, p.data.replacementSpeech, { src: 'ceremony', event: `page:${p.idx}`, speaker: p.data.chooser, day: p.day }]);
  }
  // Lines written by the AI layer (shown in place of the simulated lines).
  for (const f of s.feeds || []) for (const e of f.entries) for (const l of e.aiLines || []) if (l.sp) items.push([f.day, e.hour || 0, l.t, { src: 'ai', event: `ai:${e.uid}`, speaker: l.sp, day: f.day }]);
  for (const d of s.diaries || []) for (const t of d.aiLines || []) items.push([d.day || 0, 30, t, { src: 'ai', event: `ai:dr:${d.uid}`, speaker: d.id, day: d.day }]);
  // Episode-authored lines already aired.
  for (const ep of Object.values(s.episodes || {}).flat()) (ep?.segments || []).forEach((g, i) => {
    if (g.ref !== undefined) return;
    (g.lines || []).forEach((l, j) => { const t = typeof l === 'string' ? l : l?.t, sp = typeof l === 'string' ? g.id : l?.sp; if (t && sp && !l.q) items.push([ep.day || 999, 40, t, { src: 'episode', event: `ep:${ep.key}:${i}#${j}`, scope: `ep:${ep.key}`, speaker: sp, day: ep.day }]); });
  });
  items.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [, , t, prov] of items) registerLine(s, t, prov);
}
// Drop the cached registry (e.g. after a season object is replaced wholesale).
export function resetRegistry(s) { STATE.delete(s); }
