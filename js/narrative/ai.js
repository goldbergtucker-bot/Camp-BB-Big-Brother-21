// AI dialogue layer (optional). The simulation decides WHAT happens (who is there, what is said,
// what is learned, what changes); the model writes HOW it sounds. It is given the scene as beats
// — the events and information the scene must contain — plus each person's voice, their real
// relationship and what the house has already talked about recently, and it writes new dialogue
// rather than paraphrasing the simulator's template lines. Every response is validated against
// the same continuity checks as the simulator's own feeds (presence, twist timing, each speaker's
// knowledge); anything that fails keeps the simulated lines.
import { registerOf } from './voice.js';
import { pronounsOf } from '../core/pronouns.js';
import { factText } from '../social/knowledge.js';
import { validateFeedEntry, knowledgeProblems } from '../game/continuity.js';
import { classify } from '../social/bonds.js';
import { STYLE_LABELS, styleOf } from './phrases.js';
import { getRel } from '../social/relationships.js';
import { checkLine, registerLine, allRegistered } from './registry.js';

const POWER_WORDS = /\b(nightmare|chaos|panic|prankster|diamond)\b/i;
const EVENT_WORDS = /\b(evicted|evict(?:ing)? (?:me|you|him|her|them)|nominat(?:ed|ing) (?:me|you|him|her|them)|won (?:hoh|head of household|the veto|veto)|backdoor)\b/i;

function persona(s, id) {
  const h = s.cast[id];
  const p = s.profiles?.[id] || {};
  return { id, name: h.name, nickname: h.nickname, pronouns: pronounsOf(h), traits: h.traits, speakingStyle: STYLE_LABELS[styleOf(h)] || styleOf(h), voice: { register: registerOf(h), profanity: h.voice?.profanity ?? 30, humor: h.voice?.humor ?? 40, catchphrases: h.voice?.catchphrases || [] }, background: { hometown: p.hometown, occupation: p.occupation, interests: p.interests }, description: (h.description || '').slice(0, 200), mood: s.memory[id]?.mood ?? 0 };
}

function outlineText(entry) { return [entry.summary, ...entry.lines.map(l => l.t)].join(' '); }

function mentionedNames(s, text) {
  const out = new Set();
  for (const id of Object.keys(s.cast)) {
    const h = s.cast[id];
    const re = new RegExp(`\\b(${escapeRe(h.nickname)}|${escapeRe(h.name)})\\b`, 'i');
    if (re.test(text)) out.add(id);
  }
  return out;
}
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function scenePacket(s, entry) {
  const outline = outlineText(entry);
  const mentionable = new Set([...entry.who, ...mentionedNames(s, outline)]);
  const knows = {};
  for (const id of entry.who) {
    knows[id] = s.facts.filter(f => !f.retired && f.knownBy[id] && [...mentionable].some(m => f.holder === m || f.target === m)).slice(-6).map(f => (f.truth ? '' : '(they believe) ') + factText(s, f));
  }
  // How each pair actually relates (fun / trust / strategic / romance / betrayed / rivals).
  const relationships = [];
  for (const a of entry.who) for (const b of entry.who) if (a < b) relationships.push({ a: s.cast[a].nickname, b: s.cast[b].nickname, kind: classify(s, a, b).kind, warmth: Math.round(getRel(s, a, b).aff) });
  // What these people already talked about in the last few days, so the dialogue moves on.
  const recent = s.feeds.slice(-4).flatMap(f => f.entries.filter(e => e !== entry && e.who?.some(x => entry.who.includes(x))).map(e => `Day ${f.day}: ${e.summary}`)).slice(-8);
  return {
    kind: 'scene', mode: 'write', type: entry.type, where: entry.where, time: entry.time,
    participants: entry.who.map(id => persona(s, id)),
    mentionable: [...mentionable].map(id => s.cast[id].nickname),
    knows, relationships, recentlyDiscussed: recent,
    beats: entry.beats ? `${entry.summary} Beats, in order: ${entry.beats}.` : entry.summary,
    // Sentences these people have already said this season: the writer must not reuse them or
    // their expressions (the response is checked against the full season registry anyway).
    alreadySaid: allRegistered(s).filter(r => entry.who.includes(r.speaker)).slice(-40).map(r => r.text),
    referenceOnly: entry.lines.map(l => ({ sp: l.sp, t: l.t })),
  };
}

export function diaryPacket(s, d) {
  const outline = d.lines.join(' ');
  const mentionable = new Set([d.id, ...mentionedNames(s, outline)]);
  return {
    kind: 'diary', participants: [persona(s, d.id)], mentionable: [...mentionable].map(id => s.cast[id].nickname),
    knows: { [d.id]: s.facts.filter(f => !f.retired && f.knownBy[d.id] && (f.knownBy[d.id].day ?? 0) <= d.day).slice(-8).map(f => (f.truth ? '' : '(they believe) ') + factText(s, f)) },
    outcome: `Diary Room session (${d.moment}). Keep every point; first person, speaking to camera.`,
    outline: d.lines.map(t => ({ sp: d.id, t })),
  };
}

// Returns { ok, lines, problems }
export function validateLines(s, entry, lines, allowedSpeakers, day) {
  const problems = [];
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > 16) return { ok: false, problems: ['wrong number of lines'] };
  const outline = outlineText(entry);
  const allowedNames = new Set([...allowedSpeakers, ...mentionedNames(s, outline)]);
  const clean = [];
  for (const l of lines) {
    const sp = l?.sp ?? null;
    const t = String(l?.t ?? '').trim();
    if (!t || t.length > 400) { problems.push('empty or overlong line'); continue; }
    if (sp !== null && !allowedSpeakers.includes(sp)) { problems.push(`speaker ${sp} is not in the scene`); continue; }
    for (const id of mentionedNames(s, t)) if (!allowedNames.has(id)) problems.push(`mentions ${s.cast[id].nickname}, who is not part of this scene's information`);
    if (POWER_WORDS.test(t) && !POWER_WORDS.test(outline)) problems.push('mentions a secret power the scene does not involve');
    if (EVENT_WORDS.test(t) && !EVENT_WORDS.test(outline) && !/nominat|evict|veto|hoh|head of household/i.test(outline)) problems.push('invents a game event');
    if (sp) {
      problems.push(...knowledgeProblems(s, sp, t));
      // A speaker normally speaks in first person; their own display name used as a third-person
      // subject is a strong signal of the malformed self-reference seen in generated dialogue.
      const selfNames = [s.cast[sp]?.nickname, s.cast[sp]?.name].filter(Boolean).map(escapeRe);
      if (selfNames.some(name => new RegExp(`\\b${name}\\s+(?:is|was|has|had|does|did|needs|wants|knows|thinks|feels|said|told|can|will|would|should)\\b`, 'i').test(t))) {
        problems.push(`speaker ${sp} refers to themself in the third person`);
      }
    }
    // Season-wide uniqueness: the model may not recycle a line or expression from the season.
    if (sp) { const r = checkLine(s, t, { src: 'ai', event: `ai:${entry.uid || ''}`, speaker: sp, day }); if (r) problems.push(`repeats earlier dialogue (${r.kind}${r.match ? `: "${r.match.text}"` : r.detail ? `: ${r.detail}` : ''})`); }
    clean.push({ sp, t });
  }
  // The same continuity gate the simulator's own feeds pass: presence, twist timing, secrets.
  if (day !== undefined) problems.push(...validateFeedEntry(s, { ...entry, lines: clean }, day));
  return { ok: problems.length === 0 && clean.length >= 1, lines: clean, problems };
}

async function post(endpoint, packet) {
  const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(packet) });
  if (!res.ok) throw new Error(`AI endpoint returned ${res.status}`);
  return res.json();
}

// Rewrite one feed day. Entries that fail validation keep their simulated dialogue.
export async function enhanceFeedDay(s, feed, endpoint, onProgress = () => {}) {
  let ok = 0, rejected = 0, failed = 0;
  for (let i = 0; i < feed.entries.length; i++) {
    const e = feed.entries[i];
    if (e.aiLines) { ok++; continue; }
    try {
      const r = await post(endpoint, scenePacket(s, e));
      const v = validateLines(s, e, r.lines, e.who, feed.day);
      if (v.ok) { e.aiLines = v.lines; for (const l of v.lines) if (l.sp) registerLine(s, l.t, { src: 'ai', event: `ai:${e.uid}`, speaker: l.sp, day: feed.day }); ok++; }
      else { e.aiRejected = v.problems.slice(0, 3); rejected++; }
    } catch (err) { failed++; e.aiError = String(err.message || err); }
    onProgress(i + 1, feed.entries.length);
  }
  return { ok, rejected, failed };
}

export async function enhanceDiaries(s, diaries, endpoint, onProgress = () => {}) {
  let ok = 0, rejected = 0, failed = 0;
  for (let i = 0; i < diaries.length; i++) {
    const d = diaries[i];
    if (d.aiLines) { ok++; continue; }
    try {
      const pseudo = { summary: d.lines.join(' '), lines: d.lines.map(t => ({ sp: d.id, t })) };
      const r = await post(endpoint, diaryPacket(s, d));
      const v = validateLines(s, pseudo, r.lines, [d.id]);
      if (v.ok && v.lines.every(l => l.sp === d.id || l.sp === null)) { d.aiLines = v.lines.filter(l => l.sp).map(l => l.t); for (const t of d.aiLines) registerLine(s, t, { src: 'ai', event: `ai:dr:${d.uid}`, speaker: d.id, day: d.day }); ok++; }
      else { rejected++; }
    } catch { failed++; }
    onProgress(i + 1, diaries.length);
  }
  return { ok, rejected, failed };
}
