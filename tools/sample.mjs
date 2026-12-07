// Small-sample demonstration: runs one season only as far as needed (about four weeks) and prints
// the requested examples straight from the simulation record. Usage:
//   node tools/sample.mjs [seed] [maxDay] > sample.md
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { romanceProfile, attraction } from '../js/social/romance.js';
import { planHistory, planStory } from '../js/social/history.js';
import { priorityOf, PRIORITIES } from '../js/game/case.js';

const seed = Number(process.argv[2] || 7), maxDay = Number(process.argv[3] || 31);
const s = newSeasonState({ setup: { cast: defaultCast() }, config: BB21, seed });
while (!s.finished && s.socialDay < maxDay) proceed(s);
const n = id => s.cast[id]?.nickname || id;
const out = [];
const P = (x = '') => out.push(x);
const feedLines = e => (e.lines || []).map(l => l.sp ? `> **${n(l.sp)}:** ${l.t}` : `> *${l.t}*`).join('\n');

P(`# Small sample — seed ${seed}, Days 1–${s.socialDay} (Weeks 1–${s.weekIndex})`);
P();
P(`## The cast's game priorities and romantic preferences`);
P('| Houseguest | Priority | Attracted to | Open to a showmance |'); P('|---|---|---|---|');
for (const id of Object.keys(s.cast)) { const r = romanceProfile(s, id); P(`| ${n(id)} (${s.cast[id].gender}) | ${PRIORITIES[priorityOf(s, id)].split(' —')[0]} | ${r.attractedTo.join(', ') || 'nobody'} | ${r.openness} |`); }
P();

// 1+2: nomination ceremonies — one with a backdoor, one without.
const noms = s.pages.filter(p => p.type === 'nominations');
P(`## Nomination ceremonies`);
for (const p of noms) {
  const d = p.data;
  P(`### Week ${p.week} — HOH ${n(d.hoh)} (${d.plan.backdoor ? 'BACKDOOR' : d.plan.pawn ? 'target + pawn' : 'straight nominations'})`);
  P(`**Ceremony style:** ${d.ceremonyStyle}. **Opening:** "${d.opening}"`);
  for (const id of d.nominees) P(`- **${n(id)}** — role: ${d.motives[id]?.role}. Public: "${d.speeches[id]}"${d.motives[id]?.hidden ? ' *(public reason hides a personal one)*' : ''}\n  - Private (Diary Room): ${d.motives[id]?.priv}`);
  if (d.plan.backdoor) P(`- **Real target (backdoor):** ${n(d.plan.target)} — ${n(d.hoh)} ${d.plan.reason}. Why a backdoor: ${(d.plan.backdoorWhy || []).join('; ')}.`);
  else P(`- **Target:** ${n(d.plan.target)} — ${n(d.hoh)} ${d.plan.reason}.`);
  if (d.plan.backdoorConsidered) P(`- Backdoor considered and rejected: ${d.plan.backdoorConsidered}.`);
  const hohDay = (s.pages.find(q => q.type === 'competition' && q.title === 'HoH Competition' && q.week === p.week) || p).day;
  const h = planHistory(s, d.hoh).filter(x => x.startedDay >= hohDay && x.startedDay <= p.day);
  for (const x of h) P(`- **Decision history:** ${planStory(s, x)}`);
  const vc = s.pages.find(q => q.type === 'vetoCeremony' && q.week === p.week);
  if (vc) P(`- **Veto meeting:** ${n(vc.data.holder)} ${vc.data.decision.use ? `used the Veto on ${n(vc.data.decision.on)} (${vc.data.decision.reason})${vc.data.replacement ? `; replacement: ${n(vc.data.replacement)}${vc.data.backdoor ? ' — the backdoor worked' : ''}` : ''}` : `did not use the Veto (${vc.data.decision.reason})`}.`);
  const ev = s.pages.find(q => q.type === 'eviction' && q.week === p.week);
  if (ev) P(`- **Evicted:** ${n(ev.data.evicted)} (${ev.data.vote}).`);
  P();
}

// The plan's development on the feeds (deliberation + backdoor beats).
P(`## How nominations developed on the Live Feeds`);
for (const f of s.feeds) for (const e of f.entries) if (e.type === 'deliberation' || ['backdoorWatch', 'backdoorOn', 'backdoorFailed', 'backdoorDepends'].includes(e.shape) || (e.type === 'leak' && e.about && e.lines?.length >= 4)) {
  P(`**Day ${f.day}, ${e.time} — ${e.where}.** ${e.summary}`); P(feedLines(e)); P();
}

// 3: Diary Rooms from different houseguests.
P(`## Diary Room sessions (one per houseguest, most recent storyline sessions)`);
const seenId = new Set();
for (const d of s.diaries.slice().reverse()) {
  if (seenId.size >= 8) break;
  if (seenId.has(d.id) || d.moment !== 'storyline' || d.lines.length < 2) continue;
  seenId.add(d.id);
  P(`**${n(d.id)} — Day ${d.day}${d.about ? `, about ${n(d.about)}` : ''}:**`); P(`> ${d.lines.join(' ')}`); P();
}
const nomDR = s.diaries.filter(d => d.moment === 'nominator').slice(-1)[0];
if (nomDR) { P(`**${n(nomDR.id)} — nominator Diary Room, Week ${nomDR.week}:**`); P(`> ${nomDR.lines.join(' ')}`); P(); }

// 4: ten consecutive hours of feeds.
const quiet = s.feeds.filter(f => f.day > 3 && !s.pages.some(p => p.day === f.day && p.type === "competition")); const fday = quiet[quiet.length - 2] || s.feeds[s.feeds.length - 2];
P(`## Ten consecutive hours of Live Feeds — Day ${fday.day}, 12 PM to 10 PM`);
const win = fday.entries.filter(e => e.hour >= 12 && e.hour < 22);
for (let h = 12; h < 22; h++) {
  const es = win.filter(e => e.hour >= h && e.hour < h + 1);
  P(`### ${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'} (${es.length} scene${es.length === 1 ? '' : 's'})`);
  for (const e of es) { P(`**${e.time} — ${e.where || 'house'}.** ${e.summary}`); P(feedLines(e)); P(); }
}

// 5: a developing argument across days.
P(`## A developing argument`);
const conf = (s.conflicts || []).filter(c => new Set(c.events.map(e => e.day)).size >= 3).sort((a, b) => b.events.length - a.events.length)[0];
if (conf) {
  P(`**${n(conf.a)} vs ${n(conf.b)}** — started Day ${conf.startedDay}: ${n(conf.b)} ${conf.cause.text}${conf.detail ? ` (${conf.detail})` : ''}. Stage now: ${conf.stage}. Intensity ${conf.intensity}.`);
  for (const ev of conf.events) P(`- Day ${ev.day} (${ev.type}): ${ev.summary}`);
  if (conf.influenced?.length) P(`- **Consequences:** ${conf.influenced.map(i => `Week ${i.week}: ${i.what}`).join('; ')}`);
  P();
  for (const f of s.feeds) for (const e of f.entries) if (e.conflictId === conf.id && e.lines?.length >= 3 && ['privateConfrontation', 'publicFight', 'apology', 'apologyRejected', 'apologyAccepted'].includes(e.beat)) { P(`**Day ${f.day}, ${e.time} (${e.beat}).** ${e.summary}`); P(feedLines(e)); P(); }
}

// 6: friendship + romance.
P(`## Friendship and romance`);
const fr = s.feeds.flatMap(f => f.entries.map(e => ({ e, day: f.day }))).filter(x => x.e.type === 'friendship').pop();
if (fr) { P(`**Friendship — Day ${fr.day}, ${fr.e.time}.** ${fr.e.summary}`); P(feedLines(fr.e)); P(); }
const roms = s.feeds.flatMap(f => f.entries.map(e => ({ e, day: f.day }))).filter(x => x.e.type === 'flirt');
const byStage = {}; for (const x of roms) (byStage[x.e.stage] ||= []).push(x);
const pickRoms = ['noticing', 'mutual', 'oneSided', 'showmance', 'strain'].flatMap(st => (byStage[st] || []).slice(-1));
for (const x of pickRoms) {
  const [a, b] = x.e.who;
  const tgt = x.e.about || b;
  P(`**Romance (${x.e.stage}) — Day ${x.day}, ${x.e.time}.** ${x.e.summary}`);
  P(`*Attraction check: ${n(a)} → ${n(tgt)} ${Math.round(attraction(s, a, tgt))}; ${n(tgt)} → ${n(a)} ${Math.round(attraction(s, tgt, a))} (${n(a)} is attracted to ${romanceProfile(s, a).attractedTo.join('/')}; ${n(tgt)} to ${romanceProfile(s, tgt).attractedTo.join('/') || 'nobody'}).*`);
  P(feedLines(x.e)); P();
}
console.log(out.join('\n'));
