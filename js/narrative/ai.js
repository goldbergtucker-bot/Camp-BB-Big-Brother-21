// AI dialogue layer (optional). The simulation decides everything; the model only rewrites the
// wording of scenes and Diary Room sessions. Every response is validated against the game state
// and each speaker's knowledge before it is accepted; anything that fails keeps the original lines.
import { registerOf } from './voice.js';
import { factText } from '../social/knowledge.js';

const POWER_WORDS = /\b(nightmare|chaos|panic|prankster|diamond)\b/i;
const EVENT_WORDS = /\b(evicted|evict(?:ing)? (?:me|you|him|her|them)|nominat(?:ed|ing) (?:me|you|him|her|them)|won (?:hoh|head of household|the veto|veto)|backdoor)\b/i;

function persona(s, id) {
  const h = s.cast[id];
  return { id, name: h.name, nickname: h.nickname, traits: h.traits, voice: { register: registerOf(h), profanity: h.voice?.profanity ?? 30, humor: h.voice?.humor ?? 40, catchphrases: h.voice?.catchphrases || [] }, description: (h.description || '').slice(0, 200), mood: s.memory[id]?.mood ?? 0 };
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
  return {
    kind: 'scene', type: entry.type, where: entry.where, time: entry.time,
    participants: entry.who.map(id => persona(s, id)),
    mentionable: [...mentionable].map(id => s.cast[id].nickname),
    knows, outcome: entry.summary,
    outline: entry.lines.map(l => ({ sp: l.sp, t: l.t })),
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
export function validateLines(s, entry, lines, allowedSpeakers) {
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
    clean.push({ sp, t });
  }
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
      const v = validateLines(s, e, r.lines, e.who);
      if (v.ok) { e.aiLines = v.lines; ok++; }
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
      if (v.ok && v.lines.every(l => l.sp === d.id || l.sp === null)) { d.aiLines = v.lines.filter(l => l.sp).map(l => l.t); ok++; }
      else { rejected++; }
    } catch { failed++; }
    onProgress(i + 1, diaries.length);
  }
  return { ok, rejected, failed };
}
