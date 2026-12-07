// Real output from the expanded-profile cast (tests/fixtures/profile-cast.mjs) on several seeds:
// scenes that use profile details, personality, politics/religion, private disclosures, promises,
// misunderstandings, interruptions, time alone and peacemaking, plus Diary Room and episode use.
// Usage: node tools/demo-profiles.mjs [days=30] [seeds...] > demo.md
import { BB21 } from '../js/seasons/bb21.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { allEpisodes } from '../js/narrative/episodes.js';
import { profileCast } from '../tests/fixtures/profile-cast.mjs';

const args = process.argv.slice(2).map(Number);
const days = args[0] || 30, seeds = args.length > 1 ? args.slice(1) : [9101, 9137, 9173];
const runs = seeds.map(seed => { const s = newSeasonState({ setup: { cast: profileCast() }, config: BB21, seed }); while (!s.finished && s.socialDay < days) proceed(s); return s; });
const out = [], P = (x = '') => out.push(x), shown = new Set();
const block = (s, f, e) => {
  P(`*Seed ${s.seed} · Day ${f.day}, ${e.time} · ${e.where || ''}* — ${e.summary}`); P();
  for (const l of e.lines) P(l.sp ? `> **${s.cast[l.sp].nickname}:** ${l.t}  ` : `> *${l.t}*  `);
  P();
};
const all = runs.flatMap(s => s.feeds.flatMap(f => f.entries.map(e => ({ s, f, e }))));
const pick = (title, pred, k = 2, why) => {
  P(`## ${title}`); P(); if (why) { P(why); P(); }
  const per = {}; let c = 0;
  for (const x of all.filter(pred).sort((a, b) => b.e.lines.filter(l => l.sp).length - a.e.lines.filter(l => l.sp).length)) {
    const key = x.s.seed + x.e.uid; if (c >= k || shown.has(key) || (per[x.s.seed] || 0) >= 1) continue;
    shown.add(key); per[x.s.seed] = (per[x.s.seed] || 0) + 1; c++; block(x.s, x.f, x.e);
  }
  if (!c) P('_(none in these seeds)_\n');
};
const has = (e, f) => (e.notes || []).some(f);
const said = (e, re) => e.lines.some(l => l.sp && re.test(l.t));

P('# Expanded profiles on the Live Feeds — real output'); P();
P(`The test cast (\`tests/fixtures/profile-cast.mjs\`) on seeds ${seeds.join(', ')}, ${days} days each. Every scene below is copied from the season record.`); P();
pick('Sports talk from favorite teams (and a rivalry)', x => said(x.e, /die-hard .* fan|Lightning|Broncos|Suns|Vikings|Hawks|Braves/) && x.e.type === 'convo', 3);
pick('Music, shows and custom interests', x => said(x.e, /Dolly Parton|R&B|Afrobeats|thrifting|murder-mystery|spreadsheets of past seasons|keyboards|day trading|cold plunges/), 3);
pick('A common interest discovered', x => has(x.e, q => q.common), 3);
pick('Life experiences and background, told in their own words', x => said(x.e, /bracelets|rebuilt my knee|Boston Marathon|first class at twenty-two|grandmother's old church/), 3);
pick('Politics, only between people willing to talk about it', x => has(x.e, q => q.k === 'politics' || (q.declined && q.topic === 'politics')), 3, 'Only houseguests set to "enjoys talking politics" and "comfortable sharing" ever bring it up. Anyone else declines, and it never changes a game decision.');
pick('Faith, mentioned by people comfortable discussing it', x => has(x.e, q => q.k === 'faith'), 2);
pick('Something private shared with someone close', x => has(x.e, q => q.private), 2, 'Insecurities and regrets come out only once two people are close (closeness 15+).');
pick('Personality: a joke that lands wrong', x => has(x.e, q => q.misread), 2);
pick('Personality: someone interrupts, or invites someone in', x => has(x.e, q => q.interrupt || q.invite), 2);
pick('Personality: an argument, and how each person handles it', x => has(x.e, q => q.fight || q.mediated), 3);
pick('A promise, and it being called in later', x => has(x.e, q => q.promise || q.promiseRecalled), 3);
pick('Time alone, shaped by their interests', x => x.e.type === 'solo', 3);

P('## Diary Room sessions that draw on these conversations'); P();
let d0 = 0;
for (const s of runs) for (const d of s.diaries) if (d0 < 6 && d.lines.some(l => /Turns out|promised|told me something|Nobody in here knows|both into|I'm not getting into/.test(l))) { d0++; P(`*Seed ${s.seed}, Day ${d.day}* — **${s.cast[d.id].nickname}:** ${d.lines.join(' ')}`); P(); }

P('## Episodes that air them'); P();
let e0 = 0;
for (const s of runs) for (const ep of allEpisodes(s)) {
  const segs = ep.segments.filter(g => g.k === 'scene' && g.ref && s.feeds.find(f => f.day === g.ref.day)?.entries[g.ref.i]?.notes?.some(q => q.common || q.private || q.k === 'politics' || q.k === 'faith' || q.promise || q.fight));
  if (!segs.length || e0 >= 2) continue;
  e0++;
  P(`**Seed ${s.seed}, Episode ${ep.number}: "${ep.title}"** (${ep.words} words) airs ${segs.length} of these scenes, e.g.:`); P();
  const g = segs[0], f = s.feeds.find(x => x.day === g.ref.day); block(s, f, f.entries[g.ref.i]);
}

P('## Names in different contexts (seed ' + runs[0].seed + ')'); P();
const s0 = runs[0];
const ev = allEpisodes(s0).flatMap(ep => ep.segments).find(g => g.k === 'host' && /evicted/.test(g.text || ''));
P(`- Feeds and Diary Room use display names: "${all.find(x => x.s === s0 && x.e.type === 'convo').e.summary}"`);
if (ev) P(`- Eviction (formal, full name): "${ev.text}"`);
console.log(out.join('\n'));
