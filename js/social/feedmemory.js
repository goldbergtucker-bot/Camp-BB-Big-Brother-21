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
export function freshRng(s, rng, day, window = 14) {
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
const REPLACEABLE = new Set(['activity', 'group', 'solo', 'chat', 'cooking', 'workout', 'hangout', 'joke', 'smalltalk', 'storytelling', 'chores']);
export function repetitive(s, e, day) {
  const m = mem(s);
  if (e.type === 'update' && e.kind === 'event') return null;
  // Game talk, conflict beats and emotional scenes have already changed the game when they are
  // generated (a promise made, a fact learned, a grudge formed). Throwing one away afterwards
  // would leave an event nobody saw, so they are kept fresh BEFORE generation instead: the story
  // ledger (js/social/ledger.js) refuses to re-run a situation — same pair, same target, same
  // pitch — until something new is on the table. Only everyday-life scenes are re-rolled here.
  if (!REPLACEABLE.has(e.type) && !(e.type === 'update' && e.kind === 'routine')) return null;
  const sum = tpl(s, e.summary);
  const lastSum = m.sums[sum];
  if (lastSum !== undefined && day - lastSum < 6) return 'summary repeats Day ' + lastSum;
  const spoken = (e.lines || []).filter(l => !isAction(l) && String(l.t).split(/\s+/).length >= 5);
  let stale = 0;
  for (const l of spoken) { const d = m.lines[tpl(s, l.t)]; if (d !== undefined && day - d < 7) stale++; }
  if (spoken.length >= 2 && stale / spoken.length > 0.5) return 'recycled dialogue';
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
  for (const k of ['lines', 'sums', 'acts']) for (const [t, d] of Object.entries(m[k])) if (day - d > 45) delete m[k][t];
}

export function staleLine(s, text, day, window = 14) {
  const d = mem(s).lines[tpl(s, text)];
  return d !== undefined && day - d < window;
}
