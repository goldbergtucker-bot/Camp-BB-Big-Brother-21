// Expanded-profile test: are the profile fields actually used, in the right way?
//   - specific details the user entered (teams, music, custom interests, life experiences,
//     values) show up in the Live Feeds;
//   - politics comes only from people who enjoy it and are willing to share; religion only from
//     people comfortable discussing it, and nobody argues about faith;
//   - private things (insecurities, regrets) are shared only with someone they're close to;
//   - personality changes behavior (teasing, sarcasm, time alone, arguments, peacemaking);
//   - romance settings are respected;
//   - a houseguest with an empty profile works;
//   - politics and religion are not inputs to game decisions.
import { BB21 } from '../js/seasons/bb21.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { profileCast } from './fixtures/profile-cast.mjs';

let failures = 0;
const check = (c, m) => { console.log(`${c ? 'ok' : 'FAIL'}: ${m}`); if (!c) failures++; };
const DAYS = Number(process.argv[2] || 30);

const runs = [];
for (const seed of [9101, 9137]) {
  const s = newSeasonState({ setup: { cast: profileCast() }, config: BB21, seed });
  while (!s.finished && s.socialDay < DAYS) proceed(s);
  runs.push(s);
}
const [s] = runs;
const ids = s.order, nm = id => s.cast[id].nickname;
const scenes = runs.flatMap(r => r.feeds.flatMap(f => f.entries.map(e => ({ s: r, f, e }))));
const notes = scenes.flatMap(x => (x.e.notes || []).map(q => ({ ...x, q })));
const text = (sx) => sx.e.lines.map(l => l.t).join(' ');
const allText = scenes.map(text).join('\n');

// Specific details.
for (const v of ['Tampa Bay Lightning', 'Dolly Parton', 'thrifting', 'friendship bracelets', 'Denver Broncos', 'mechanical keyboards', 'Boston Marathon', 'Phoenix Suns', 'enchiladas with green chile', 'drawing faces', 'bad puns'])
  check(allText.includes(v), `profile detail "${v}" comes up on the feeds`);

// Politics.
const polSpeakers = new Set(notes.filter(x => x.q.k === 'politics').map(x => x.q.teller));
const prf = (r, id) => r.profiles[id];
const allowed = new Set(ids.filter(id => prf(s, id).politics?.enjoys && prf(s, id).politics?.discloses));
check(polSpeakers.size > 0 && [...polSpeakers].every(id => allowed.has(id)), `politics comes up only from people who enjoy it and share their views (${[...polSpeakers].map(nm).join(', ')})`);
const neverPol = ids.filter(id => prf(s, id).politics?.party === 'undisclosed' || !prf(s, id).politics?.discloses);
check(!notes.some(x => x.q.k === 'politics' && neverPol.includes(x.q.teller)), `people who keep politics private never share it (${neverPol.map(nm).join(', ')})`);
const declines = notes.filter(x => x.q.declined && x.q.topic === 'politics');
check(declines.length > 0, `people who don't do politics politely decline (${declines.length} times)`);
const polCount = notes.filter(x => x.q.k === 'politics').length, convoCount = scenes.filter(x => x.e.type === 'convo').length;
check(polCount < convoCount * 0.05, `politics is rare, not forced (${polCount} times in ${convoCount} conversations)`);

// Religion.
const faith = notes.filter(x => x.q.k === 'faith');
check(faith.length > 0 && faith.every(x => prf(x.s, x.q.teller).religion?.comfortable), `faith is mentioned only by people comfortable discussing it (${faith.length} times)`);
// The reply to someone's faith is never a push-back, and no argument or conflict is ever about religion.
const PUSH = ['Absolutely not.', "You're wrong.", "I can't agree.", 'Nope.', 'Hard no.', "That's insane."];
const faithReplies = faith.map(x => { const i = x.e.lines.findIndex(l => l.sp === x.q.teller && /^(Okay, |So |Honestly, |Random, but |Objectively, |Um, |Okay, listen\. |Fun fact, )?I'm /.test(l.t) && /Catholic|Baptist|Christian|Hindu|Lutheran|religious|spiritual|agnostic|atheist|none/i.test(l.t)); return x.e.lines.slice(i + 1).find(l => l.sp && l.sp !== x.q.teller)?.t; }).filter(Boolean);
const squabbles = runs.flatMap(r => r.conflicts.filter(c => c.type === 'squabble'));
check(!faithReplies.some(t => PUSH.some(p => t.startsWith(p))) && !squabbles.some(c => /relig|faith|church|god/i.test(JSON.stringify(c.cause || ''))), `nobody argues about religion (${faithReplies.length} replies to faith, none push back; ${squabbles.length} squabbles, none about religion)`);
const mira = ids.find(id => prf(s, id).religion?.tradition === 'undisclosed');
check(!faith.some(x => x.q.teller === mira), `someone whose beliefs are undisclosed never brings them up (${nm(mira)})`);

// Private information.
const priv = notes.filter(x => x.q.private);
check(priv.every(x => x.q.close >= 15), `insecurities and regrets are shared only with someone close (${priv.length} times; closeness ${priv.map(x => x.q.close).join(', ') || 'n/a'})`);

// Personality changes behavior.
const per = (id) => notes.filter(x => x.e.type === 'convo' && x.e.who.includes(id)).length || 1;
const teases = (id) => notes.filter(x => x.q.tease === id || x.q.joke === id).length;
const hi = ids.find(id => s.cast[id].personality?.humor === 95), lo = ids.find(id => s.cast[id].personality?.humor === 30);
check(teases(hi) / per(hi) > teases(lo) / per(lo), `a funny houseguest jokes and teases more (${nm(hi)}: ${teases(hi)} in ${per(hi)} conversation beats, ${nm(lo)}: ${teases(lo)} in ${per(lo)})`);
const solo = (id) => scenes.filter(x => x.e.type === 'solo' && x.e.who[0] === id).length;
const intro = ids.find(id => s.cast[id].personality?.extroversion === 10), extro = ids.find(id => s.cast[id].personality?.extroversion === 95);
check(solo(intro) > solo(extro), `an introvert spends more time alone (${nm(intro)}: ${solo(intro)} solo scenes, ${nm(extro)}: ${solo(extro)})`);
const starts = (id) => scenes.filter(x => x.e.type === 'convo' && x.e.who[0] === id).length;
check(starts(extro) > starts(intro), `an extrovert starts more conversations (${nm(extro)}: ${starts(extro)}, ${nm(intro)}: ${starts(intro)})`);
const sarc = ids.find(id => s.cast[id].personality?.sarcasm === 90);
const sarcLines = scenes.flatMap(x => x.e.lines).filter(l => ['Groundbreaking.', 'Riveting.', 'Wow. Shocking.', 'Fascinating.', 'Bold.'].includes(l.t));
check(sarcLines.length && sarcLines.filter(l => runs.some(r => r.cast[l.sp]?.personality?.sarcasm >= 70)).length / sarcLines.length > 0.6, `sarcastic reactions come from sarcastic people (${sarcLines.length} lines, mostly ${nm(sarc)} and the other sarcastic ones)`);
const mediated = notes.filter(x => x.q.mediated);
check(mediated.every(x => x.s.cast[x.q.mediated].personality?.conflict === 'mediate' || !x.s.cast[x.q.mediated].personality?.conflict), `peacemaking comes from peacemakers (${mediated.length} times)`);

// Romance.
const noRom = ids.find(id => s.cast[id].romance?.interested === false);
const { bond } = await import('../js/social/bonds.js');
check(!scenes.some(x => x.e.type === 'flirt' && x.e.who[0] === noRom) && runs.every(r => r.order.every(o => (bond(r, noRom, o).romance || 0) < 15)), `someone not interested in romance never flirts or falls for anyone (${nm(noRom)})`);

// Missing data.
const empty = ids[15];
check(scenes.filter(x => x.e.who.includes(empty)).length > 50 && !/\bundefined\b|\bnull\b/.test(allText), `the houseguest with an empty profile takes part normally (${scenes.filter(x => x.e.who.includes(empty)).length} scenes, no blank fields)`);

// Common interests discovered and remembered.
const common = notes.filter(x => x.q.common);
check(common.length > 0, `houseguests discover common interests (${common.length} times, e.g. ${[...new Set(common.map(x => x.q.common))].slice(0, 5).join(', ')})`);

// Different seeds, different social worlds.
const pairsTopics = (r) => new Set(r.feeds.flatMap(f => f.entries.filter(e => e.type === 'convo').flatMap(e => (e.notes || []).filter(q => q.teller).map(q => `${[q.teller, ...q.to].sort().join('|')}:${q.k}`))));
const A = pairsTopics(runs[0]), B = pairsTopics(runs[1]);
const overlap = [...A].filter(x => B.has(x)).length / Math.min(A.size, B.size);
// The same conversation = the same people sharing the same things in the same order.
const shape = (e) => `${e.who.slice().sort().join('|')}#${(e.notes || []).map(q => q.k || q.debate || q.common || '').join(',')}`;
const shapesA = new Set(runs[0].feeds.flatMap(f => f.entries.filter(e => e.type === 'convo').map(shape)));
const convB = runs[1].feeds.flatMap(f => f.entries.filter(e => e.type === 'convo'));
const sameConv = convB.filter(e => shapesA.has(shape(e))).length;
check(sameConv / convB.length < 0.02, `two seeds with the same cast produce different conversations (${sameConv} of ${convB.length} conversations in seed ${runs[1].seed} repeat one from seed ${runs[0].seed}; ${(overlap * 100).toFixed(0)}% of individual who-told-whom-what facts recur, as the same people learn about each other)`);

// Politics/religion are not inputs to game decisions: the same seed played with the game engine
// only (no social simulation), with every political and religious setting changed, gives the
// identical season.
const fastRun = (mutate) => {
  const c = profileCast(); if (mutate) for (const h of c) { h.profile ||= {}; h.profile.politics = { party: 'green', outlook: 'progressive', enjoys: true, discloses: true }; h.profile.religion = { tradition: 'Buddhist', comfortable: true, practicing: true }; }
  const r = newSeasonState({ setup: { cast: c }, config: BB21, seed: 55 }); r.fast = true;
  let g = 0; while (!r.finished && g++ < 500) proceed(r);
  return r.order.map(id => `${id}:${r.hg[id].placement}`).join(',') + '|' + r.pages.filter(p => p.type === 'nominations').map(p => p.data.nominees.join('+')).join(',');
};
check(fastRun(false) === fastRun(true), 'changing every political and religious setting does not change a single game decision');

console.log(failures ? `${failures} failure(s)` : 'Profiles: all checks passed');
process.exit(failures ? 1 : 0);
