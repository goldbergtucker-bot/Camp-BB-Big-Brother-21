// Feed entry validation: every Live Feed entry is checked before it is stored and again before it
// is displayed, so nothing blank or broken reaches the screen.
//
// Causes of blank entries found in the generated data:
//   1. A game scene whose spoken lines were all cut by the uniqueness gate was left with only its
//      summary as a "line". The renderer hides a line identical to the summary, so the expanded
//      card had an empty body.
//   2. One unknown houseguest id (an edited cast, an old save) made the renderer throw
//      (`s.cast[id].portrait`), blanking the whole Live Feeds screen.
//   3. An AI rewrite whose lines were all narration (or empty) replaced the dialogue with nothing.
// The fixes are at those sources (claimEntry keeps the scene as a one-line update; ids are
// checked; AI lines must contain dialogue). This module is the safety net: it repairs what can
// be repaired, regenerates or replaces what can't, and logs every problem with its cause.
// "…with Alex B.." -> "…with Alex B." (display names that end in an initial).
export const tidy = (t) => typeof t === 'string' ? t.replace(/(\b[A-Z])\.\.(?!\.)/g, '$1.') : t;
const BAD_TEXT = /\b(undefined|null|NaN)\b|\[object |^\s*$/;
const HOUR_RE = /^(\d{1,2}):(\d{2}) (AM|PM)$/;

export function timeLabel(h) {
  const hh = Math.floor(h) % 24, mm = Math.floor((h - Math.floor(h)) * 60);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}

export function logFeedProblem(s, rec) {
  s.feedLog ||= [];
  // Repeats of the same cause on the same day are counted, not listed again.
  const last = s.feedLog.find(r => r.day === rec.day && r.action === rec.action && r.problems?.[0] === rec.problems?.[0]);
  if (last) { last.count = (last.count || 1) + 1; return; }
  s.feedLog.push({ at: Date.now(), count: 1, ...rec });
  if (s.feedLog.length > 500) s.feedLog.splice(0, s.feedLog.length - 500);
  if (typeof globalThis.__FEED_DEBUG === 'function') globalThis.__FEED_DEBUG(rec);
}

// Check (and where possible repair) one entry. Returns { entry, problems }; entry is null when
// nothing usable is left. `mutate: false` repairs a copy (used when rendering saved data).
export function validateEntry(s, raw, { day, mutate = true } = {}) {
  const problems = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { entry: null, problems: ['invalid scene object'] };
  const e = mutate ? raw : { ...raw, lines: Array.isArray(raw.lines) ? raw.lines.map(l => (l && typeof l === 'object' ? { ...l } : l)) : raw.lines, who: Array.isArray(raw.who) ? raw.who.slice() : raw.who };
  const valid = (id) => !!(id && s.cast?.[id]);
  // Lines: objects with real text; speakers must exist.
  if (!Array.isArray(e.lines)) { if (e.lines != null) problems.push('lines is not a list'); e.lines = []; }
  const before = e.lines.length;
  e.lines = e.lines.filter(l => {
    if (!l || typeof l !== 'object') { problems.push('line is not an object'); return false; }
    if (typeof l.t !== 'string' || BAD_TEXT.test(l.t)) { problems.push(`empty or broken line text (${JSON.stringify(l.t)})`); return false; }
    if (l.sp != null && !valid(l.sp)) { problems.push(`unknown speaker ${l.sp}`); return false; }
    if (l.sp === undefined) l.sp = null;
    l.t = tidy(l.t);
    return true;
  });
  // Participants.
  if (!Array.isArray(e.who)) { problems.push('missing participants'); e.who = []; }
  const w0 = e.who.length;
  e.who = e.who.filter(valid);
  if (e.who.length < w0) problems.push('unknown participant id');
  if (!e.who.length) { e.who = [...new Set(e.lines.map(l => l.sp).filter(Boolean))]; if (e.who.length) problems.push('participants rebuilt from speakers'); }
  // Summary.
  if (typeof e.summary !== 'string' || BAD_TEXT.test(e.summary)) {
    problems.push('missing or broken summary');
    const narr = e.lines.find(l => !l.sp);
    const spk = e.who.map(id => s.cast[id].nickname);
    e.summary = narr ? narr.t : spk.length ? `${spk.slice(0, 3).join(', ').replace(/, ([^,]*)$/, ' and $1')} ${spk.length > 1 ? 'talk' : 'is on the feeds'}${e.where && e.where !== 'private' ? ` in ${e.where}` : ''}.` : null;
  }
  e.summary = tidy(e.summary);
  // Time.
  if (typeof e.time !== 'string' || !HOUR_RE.test(e.time)) {
    if (Number.isFinite(e.hour)) { if (e.time !== undefined) problems.push('timestamp rebuilt from the hour'); e.time = timeLabel(e.hour); }
    else { problems.push('missing timestamp'); e.time = null; }
  }
  if (!Number.isFinite(e.hour) && e.time) { const m = HOUR_RE.exec(e.time); let h = Number(m[1]) % 12 + (m[3] === 'PM' ? 12 : 0); if (h < 6) h += 24; e.hour = h + Number(m[2]) / 60; }
  if (!e.type) { problems.push('missing type'); e.type = e.lines.some(l => l.sp) ? 'chat' : 'update'; }
  // AI dialogue must contain dialogue; otherwise it is dropped and the original shows.
  if (e.aiLines !== undefined && (!Array.isArray(e.aiLines) || !e.aiLines.some(l => l && l.sp && valid(l.sp) && typeof l.t === 'string' && !BAD_TEXT.test(l.t)))) { problems.push('AI dialogue empty or invalid'); delete e.aiLines; }
  // Is there anything to show? A scene with no lines beyond its summary is shown as a one-line
  // feed update, not as an empty expandable card.
  const body = e.lines.filter(l => !(l.sp === null && l.t === e.summary));
  e.compact = !body.length;
  if (!e.summary && !body.length) return { entry: null, problems: [...problems, 'no content at all'] };
  if (!e.summary) e.summary = (body.find(l => !l.sp) || body[0]).t;
  if (!e.time) return { entry: null, problems };
  if (before && !e.lines.length) problems.push('every line was invalid');
  return { entry: e, problems };
}

// A real house state for an hour with nothing usable: who is where, read off the game state.
// Never a conversation or a strategic event.
export function houseStateEntry(s, rng, day, hour, people) {
  const ws = s.weekState || {};
  const names = (ids) => ids.map(id => s.cast[id].nickname).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const ppl = (people || []).filter(id => s.cast[id]);
  const hoh = ws.hoh && ppl.includes(ws.hoh) ? ws.hoh : null;
  let text;
  const h = hour % 24;
  if (h >= 2 && h < 9) text = ppl.length ? `Most of the house is asleep. ${names(ppl.slice(0, 2))} ${ppl.length > 1 ? 'are' : 'is'} still awake in the dark, quiet.` : 'The house is asleep.';
  else if (hoh && rng.chance(0.5)) text = `${s.cast[hoh].nickname} is up in the HOH room with the door closed; the rest of the house is scattered between the kitchen and the backyard.`;
  else if (ppl.length >= 2) { const pick = rng.sample(ppl, Math.min(3, ppl.length)); text = `A quiet stretch: ${names(pick)} ${rng.pick(['are lying out in the backyard', 'are reading in the living room', 'are napping in the bedroom', 'are picking at snacks in the kitchen'])}, nobody saying much.`; }
  else text = 'A quiet stretch in the house.';
  return { type: 'update', kind: 'routine', who: ppl.slice(0, 3), where: 'house', summary: text, lines: [{ sp: null, t: text }], hour, time: timeLabel(hour), drama: 0, fallback: true, compact: true };
}

// Repair a whole season's feeds (old saves): invalid entries are replaced by a house-state entry
// at the same time, so no day loses an hour.
export function repairFeeds(s, rng = { chance: () => false, pick: (a) => a[0], sample: (a, k) => a.slice(0, k) }) {
  let fixed = 0, replaced = 0;
  for (const f of s.feeds || []) {
    if (!Array.isArray(f.entries)) { f.entries = []; logFeedProblem(s, { day: f.day, problems: ['day has no entry list'], action: 'reset' }); continue; }
    f.entries = f.entries.map((raw, i) => {
      const { entry, problems } = validateEntry(s, raw, { day: f.day });
      if (entry) { if (problems.length) { fixed++; logFeedProblem(s, { day: f.day, time: entry.time, type: entry.type, problems, action: 'repaired' }); } return entry; }
      replaced++;
      const hour = Number.isFinite(raw?.hour) ? raw.hour : (f.entries[i - 1]?.hour ?? 12) + 0.05;
      logFeedProblem(s, { day: f.day, time: timeLabel(hour), type: raw?.type, problems, action: 'replaced with house state' });
      return houseStateEntry(s, rng, f.day, hour, Object.keys(s.hg || {}).filter(id => s.hg[id].status === 'active'));
    });
  }
  return { fixed, replaced };
}
