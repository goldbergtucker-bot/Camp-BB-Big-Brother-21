// Blank-feed test: deliberately feeds broken scene data and failing generators into the
// pipeline, then renders every Live Feeds day and episode and checks that nothing blank, broken
// or crashing reaches the screen, and that every problem was logged with its cause.
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState, attachConfig } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { SCENES } from '../js/social/scenes.js';
import { validateEntry, repairFeeds } from '../js/social/feedcheck.js';
import { feedsScreen, episodesScreen } from '../js/ui/feeds.js';

let failures = 0;
const check = (c, m) => { console.log(`${c ? 'ok' : 'FAIL'}: ${m}`); if (!c) failures++; };

// A cast that includes a houseguest with almost nothing filled in (no last name, empty profile).
const cast = defaultCast();
cast[5] = { ...cast[5], name: 'Zed', first: undefined, last: undefined, nickname: 'Zed', profile: {}, description: '', voice: undefined };
const s = newSeasonState({ setup: { cast }, config: BB21, seed: 4242 });
const ids = Object.keys(s.cast);

// 1. Unit checks: each kind of broken entry is repaired or rejected, never passed through blank.
const cases = {
  'empty dialogue': { type: 'chat', who: [ids[0], ids[1]], summary: 'Two people talk.', lines: [], hour: 12 },
  'missing participants': { type: 'chat', summary: 'Someone talks.', lines: [{ sp: ids[2], t: 'I am starving.' }], hour: 13 },
  'missing timestamp': { type: 'chat', who: [ids[0]], summary: 'Talk.', lines: [{ sp: ids[0], t: 'Morning.' }] },
  'null scene': null,
  'scene is a string': 'oops',
  'line text undefined': { type: 'chat', who: [ids[0], ids[1]], summary: 'Talk.', lines: [{ sp: ids[0], t: undefined }, { sp: ids[1], t: 'Hi.' }], hour: 14 },
  'unknown speaker': { type: 'chat', who: [ids[0], 'hg99_ghost'], summary: 'Talk.', lines: [{ sp: 'hg99_ghost', t: 'Boo.' }, { sp: ids[0], t: 'Who said that?' }], hour: 15 },
  'summary is "undefined"': { type: 'chat', who: [ids[3], ids[4]], summary: 'undefined', lines: [{ sp: ids[3], t: 'Long day.' }, { sp: ids[4], t: 'Tell me about it.' }], hour: 16 },
  'nothing at all': { type: 'chat', who: [], summary: '', lines: [], hour: 17 },
  'empty AI rewrite': { type: 'chat', who: [ids[0], ids[1]], summary: 'Talk.', lines: [{ sp: ids[0], t: 'Hey.' }], aiLines: [{ sp: null, t: '' }], hour: 18 },
};
for (const [name, raw] of Object.entries(cases)) {
  const { entry, problems } = validateEntry(s, raw, { day: 1, mutate: false });
  const blank = entry && !entry.summary && !(entry.lines || []).length;
  const noTime = entry && !entry.time;
  check(!blank && !noTime && (entry || problems.length), `${name}: ${entry ? `repaired (${problems.join('; ') || 'no problems'})${entry.compact ? ', shown as a one-line update' : ''}` : `rejected (${problems.join('; ')})`}`);
}

// 2. Failing generators: for two days, the conversation generator throws and the everyday-life
// generator returns nothing. The day must still have coverage, and the failures must be logged.
const realConvo = SCENES.convo, realLife = SCENES.life;
SCENES.convo = () => { throw new Error('simulated generation failure'); };
SCENES.life = () => null;
while (s.socialDay < 3) proceed(s);
SCENES.convo = realConvo; SCENES.life = realLife;
check(s.feedLog.some(r => /generator failed: simulated generation failure/.test(r.problems.join(' '))), `generator failures are logged with their cause (${s.feedLog.filter(r => /generator failed/.test(r.problems.join(' '))).reduce((a, r) => a + r.count, 0)} failures logged)`);
const outage = s.feeds.filter(d => d.day <= 3);
const hoursCovered = (d) => new Set(d.entries.map(e => Math.floor(e.hour)).filter(h => h >= 10 && h < 28)).size;
check(outage.every(d => hoursCovered(d) >= 14), `feeds still cover the days the generators failed (${outage.map(d => `Day ${d.day}: ${d.entries.length} entries, ${hoursCovered(d)}/18 hours`).join('; ')})`);
while (s.socialDay < 6) proceed(s);

// 3. Broken data in a saved season: inject bad entries, save and load (migration repairs them).
const f = s.feeds[1];
f.entries.push(null, 'garbage', { type: 'chat', who: ['nobody'], summary: null, lines: [{ sp: 'nobody', t: null }] }, { type: 'convo', who: [ids[0], ids[1]], summary: 'They talk about home.', lines: [{ sp: null, t: 'They talk about home.' }], hour: 20.5 });
f.entries[3] = { ...f.entries[3], time: 'sometime' };
const loaded = attachConfig(JSON.parse(JSON.stringify(s)), BB21);
check(loaded.feedLog.some(r => r.action === 'replaced with house state') && loaded.feedLog.some(r => r.action === 'repaired'), 'loading a save repairs broken entries and logs each one');

// 4. Render every feed day (expanded) and every episode; nothing blank, nothing broken.
let cards = 0, emptyBodies = 0, emptySummaries = 0, badText = 0, crashed = 0;
for (const day of loaded.feeds) {
  try {
    const html = feedsScreen({ season: loaded, view: { week: day.week, day: day.day, expandAll: true } });
    cards += (html.match(/class="feed /g) || []).length;
    emptyBodies += (html.match(/<div class="dialogue"><\/div>/g) || []).length;
    emptySummaries += (html.match(/<span class="fsum">\s*<\/span>/g) || []).length;
    badText += (html.match(/\b(undefined|NaN)\b|\[object /g) || []).length;
  } catch (err) { crashed++; console.log('render error', err.message); }
}
for (const w of Object.keys(loaded.episodes)) for (let i = 0; i < loaded.episodes[w].length; i++) {
  try {
    const html = episodesScreen({ season: loaded, view: { week: Number(w), ep: i } });
    badText += (html.match(/\b(undefined|NaN)\b|\[object /g) || []).length;
    emptyBodies += (html.match(/<div class="dr"><div class="drlabel">[^<]*<\/div>[^<]*<b>[^<]*<\/b><\/div>/g) || []).length;
  } catch (err) { crashed++; console.log('episode render error', err.message); }
}
check(crashed === 0, `no render crashes (${loaded.feeds.length} feed days, ${Object.values(loaded.episodes).flat().length} episodes)`);
check(emptyBodies === 0, `no empty dialogue boxes in ${cards} feed cards`);
check(emptySummaries === 0, 'no blank summaries');
check(badText === 0, 'no "undefined", "NaN" or "[object" text anywhere');
const z = ids[5];
check(loaded.cast[z].nickname === 'Zed' && loaded.feeds.some(d => d.entries.some(e => e.who.includes(z))), 'the houseguest with no last name and an empty profile takes part normally');
console.log('\nFeed log (cause → action):');
const tally = {};
for (const r of loaded.feedLog) { const k = `${r.problems[0]} → ${r.action}`; tally[k] = (tally[k] || 0) + (r.count || 1); }
for (const [k, v] of Object.entries(tally)) console.log(`  ${v} × ${k}`);
console.log(failures ? `${failures} failure(s)` : 'Feed validation: all checks passed');
process.exit(failures ? 1 : 0);
