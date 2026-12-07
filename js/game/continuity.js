// One source of truth for who is physically in the house on a given day and which twists the
// houseguests have been told about. Everything here is derived from the game's own page log
// (s.pages), so the Live Feeds, Diary Room, episodes and validators all read the same record.
//
// Presence rules (BB21):
//  - Active houseguests live in the house.
//  - The Night 1 Hit the Road loser is sequestered (out of sight) until Camp Comeback is revealed
//    at the first live eviction; from then on, Camp Comeback members live in the house but cannot
//    compete or vote, until the Camp Comeback competition.
//  - When Camp Comeback is played, the winner is an active houseguest again and the losers leave
//    the game for good that day.
//  - Every other eviction removes the houseguest from the house on eviction night. Jurors are out.

const cache = new WeakMap();

export function timeline(s) {
  const hit = cache.get(s);
  if (hit && hit.n === s.pages.length) return hit.t;
  const t = { out: {}, outIdx: {}, comebackFrom: {}, comebackUntil: {}, returned: {}, comebackReveal: Infinity, reveals: {} };
  for (const p of s.pages) {
    const d = p.data || {};
    const reveal = (k) => { if (!(k in t.reveals)) t.reveals[k] = p.day; };
    if (p.type === 'campDirector') reveal('campDirector');
    if (p.type === 'banishSelect') reveal('hitTheRoad');
    if (p.type === 'banishment') { reveal('hitTheRoad'); t.out[d.loser] = p.day; t.outIdx[d.loser] = p.idx; t.comebackFrom[d.loser] = p.day; }
    if (p.type === 'whacktivitySignup') reveal('whacktivity');
    if (p.type === 'haveNots') reveal('haveNots');
    if (p.type === 'fieldTrip') reveal('fieldTrip');
    if (p.type === 'prankster') reveal('prankster');
    if (p.type === 'eviction') {
      t.out[d.evicted] = p.day; t.outIdx[d.evicted] = p.idx;
      if (d.fate === 'comeback') t.comebackFrom[d.evicted] = p.day;
      if (t.comebackReveal === Infinity && Object.keys(t.comebackFrom).length) { t.comebackReveal = p.day; reveal('campComeback'); }
    }
    if (p.type === 'finalEviction') { t.out[d.evicted] = p.day; t.outIdx[d.evicted] = p.idx; }
    if (p.type === 'competition' && d.comeback) {
      reveal('campComeback');
      t.returned[d.comeback.winner] = p.day; delete t.out[d.comeback.winner];
      for (const id of Object.keys(t.comebackFrom)) t.comebackUntil[id] = p.day;
      for (const id of d.comeback.losers) { t.out[id] = p.day; t.outIdx[id] = p.idx; }
    }
    if (p.week && s.config?.weeks?.[p.week - 1]?.doubleEviction) reveal('doubleEviction');
  }
  cache.set(s, { n: s.pages.length, t });
  return t;
}

// Is this person living in the house (and able to appear in an ordinary house scene) on `day`?
// The feed for a day is simulated after that day's game event, so someone evicted on day D is
// already gone from day D's feed, and the Camp Comeback winner is back in it.
// `pageIdx` (optional) pins the moment more precisely than the day: content recorded before the
// eviction page of that same day (a double eviction, say) still counts as in the house.
export function inHouse(s, id, day, pageIdx) {
  if (!s.cast[id]) return false;
  const t = timeline(s);
  if (pageIdx !== undefined && t.outIdx[id] !== undefined && t.out[id] === day && pageIdx <= t.outIdx[id]) return true;
  if (t.returned[id] !== undefined && day >= t.returned[id]) return true;
  if (t.comebackFrom[id] !== undefined) {
    const until = t.comebackUntil[id] ?? Infinity;
    if (day >= until) return false;                               // lost Camp Comeback
    if (day >= t.comebackFrom[id]) return day >= t.comebackReveal; // sequestered until the reveal
  }
  if (t.out[id] !== undefined) return day < t.out[id];
  return s.hg[id]?.status === 'active' || s.hg[id]?.status === 'winner' || s.hg[id]?.status === 'runnerup' || s.hg[id]?.status === 'comeback';
}

// Twists and what gives them away. Before the reveal, houseguests can't name or plan around them.
export const TWISTS = {
  campDirector: [/camp director/i, /\bbanish/i],
  hitTheRoad: [/hit the road/i],
  whacktivity: [/whacktivit/i, /nightmare power/i, /chaos power/i, /panic power/i],
  campComeback: [/camp comeback/i],
  fieldTrip: [/field trip/i],
  prankster: [/prankster/i, /prank week/i],
  doubleEviction: [/double eviction/i],
};

export function revealDay(s, key) { const d = timeline(s).reveals[key]; return d === undefined ? Infinity : d; }

// Twist terms houseguests are not allowed to know about on `day`.
export function hiddenTwists(s, day) {
  return Object.keys(TWISTS).filter(k => revealDay(s, k) > day);
}

export function leaksTwist(s, text, day) {
  for (const k of hiddenTwists(s, day)) for (const re of TWISTS[k]) if (re.test(text)) return k;
  return null;
}

// Validate one Live Feed entry against the record: everyone in it (participants and speakers)
// must be in the house that day, and no houseguest line may reveal an unannounced twist or a
// secret power the speaker doesn't know about.
export function validateFeedEntry(s, e, day) {
  const problems = [];
  const ids = new Set([...(e.who || []), ...(e.lines || []).map(l => l.sp).filter(Boolean)]);
  for (const id of ids) if (!inHouse(s, id, day)) problems.push(`${s.cast[id]?.nickname || id} is not in the house on day ${day}`);
  const text = [e.summary, ...(e.lines || []).map(l => l.t)].join(' ');
  const leak = leaksTwist(s, text, day);
  if (leak) problems.push(`mentions the ${leak} twist before it is revealed`);
  // Secret powers: a line naming a power's holder must come from someone who knows.
  for (const pw of s.powers || []) {
    if (pw.public || !['nightmare', 'chaos', 'panic'].includes(pw.type)) continue;
    const H = s.cast[pw.holder]?.nickname; if (!H) continue;
    const re = new RegExp(`\\b${H}\\b[^.]*\\b(has|won|holds|got)\\b[^.]*${pw.type} power`, 'i');
    for (const l of e.lines || []) if (l.sp && l.sp !== pw.holder && re.test(l.t)) {
      const f = (s.facts || []).find(x => x.kind === 'power' && x.holder === pw.holder);
      if (!f || !f.knownBy?.[l.sp]) problems.push(`${s.cast[l.sp].nickname} names ${H}'s secret power without knowing it`);
    }
  }
  for (const l of e.lines || []) if (l.sp) problems.push(...knowledgeProblems(s, l.sp, l.t));
  return problems;
}

// Does a line state something its speaker can't know? Checks confident claims about who is
// targeting whom, secret plans and alliance names against the speaker's own knowledge record.
// Hedged speculation ("I think...", "maybe...") is allowed — guessing is not knowing.
const HEDGE = /\b(think|thinks|maybe|might|pretty sure|bet|feel like|guess|wonder|probably|could be|suspect|if )\b/i;
export function knowledgeProblems(s, speaker, text) {
  const out = [];
  if (!text || HEDGE.test(text)) return out;
  const nick = Object.fromEntries(Object.entries(s.cast).map(([id, c]) => [c.nickname, id]));
  const names = Object.keys(nick).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!names) return out;
  const re = new RegExp(`\\b(${names})(?:'s real target is| wants| is targeting| plans to backdoor| is gunning for| is coming after) (${names})\\b`, 'g');
  let m;
  while ((m = re.exec(text))) {
    const a = nick[m[1]], b = nick[m[2]];
    if (a === speaker) continue;
    const ok = (s.facts || []).some(f => (f.kind === 'targetOf' || f.kind === 'hohPlan') && f.holder === a && f.target === b && f.knownBy?.[speaker]);
    if (!ok) out.push(`${s.cast[speaker].nickname} states that ${m[1]} is after ${m[2]} without having learned it`);
  }
  for (const al of s.alliances || []) {
    if (!al.name || al.members.includes(speaker) || (al.formerMembers || []).includes(speaker) || (al.founders || []).includes(speaker) || !text.includes(al.name)) continue;
    if (!(s.facts || []).some(f => f.kind === 'alliance' && f.allianceId === al.id && f.knownBy?.[speaker])) out.push(`${s.cast[speaker].nickname} names the alliance "${al.name}" without knowing it exists`);
  }
  return out;
}

// Diary Room sessions: the speaker must be in the game that day (a juror or Camp Comeback loser
// does not record house Diary Rooms), and must not know an unannounced twist.
export function validateDiary(s, d) {
  const problems = [];
  if (!inHouse(s, d.id, d.day ?? 0, d.pageIdx) && d.moment !== 'evictedAlly' && d.moment !== 'finalist') problems.push(`${s.cast[d.id]?.nickname} is not in the house on day ${d.day}`);
  const leak = leaksTwist(s, (d.lines || []).join(' '), d.day ?? 0);
  if (leak) problems.push(`mentions the ${leak} twist before it is revealed`);
  for (const l of d.lines || []) problems.push(...knowledgeProblems(s, d.id, l));
  return problems;
}
