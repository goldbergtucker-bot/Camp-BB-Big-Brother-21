// Name display test. A full season with a cast that covers every case:
//   - goes by first name (Tucker Anderson -> "Tucker", Grace Pimental -> "Grace")
//   - goes by last name (Antonio Ricciardi -> "Ricciardi")
//   - goes by a nickname (Riley Korengel -> "Ace")
//   - two people with the same first name (Alex Bramble / Alex Cordova -> "Alex B." / "Alex C.")
//   - no last name at all ("Zed")
// Checks: generated content (Live Feeds, Diary Room, episode narration and dialogue) uses only
// display names; full names appear only in formal results (evictions, winner, runner-up,
// America's Favorite, final placements); data keeps full names; saves keep the settings.
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState, attachConfig } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { allEpisodes } from '../js/narrative/episodes.js';
import { renderPage, placementGrid } from '../js/ui/pages.js';
import { nameOf, fullName } from '../js/core/names.js';

let failures = 0;
const check = (c, m) => { console.log(`${c ? 'ok' : 'FAIL'}: ${m}`); if (!c) failures++; };
const cast = defaultCast();
const set = (i, o) => { const h = cast[i]; delete h.nickname; Object.assign(h, o); h.name = [o.first, o.last].filter(Boolean).join(' '); };
set(0, { first: 'Tucker', last: 'Anderson', displayAs: 'first' });
set(1, { first: 'Grace', last: 'Pimental', displayAs: 'first' });
set(2, { first: 'Antonio', last: 'Ricciardi', displayAs: 'last' });
set(3, { first: 'Riley', last: 'Korengel', displayAs: 'nickname', nick: 'Ace' });
set(4, { first: 'Alex', last: 'Bramble' });
set(5, { first: 'Alex', last: 'Cordova' });
set(6, { first: 'Zed', last: '' });
const s0 = newSeasonState({ setup: { cast }, config: BB21, seed: 777 });
const ids = s0.order;
const disp = ids.map(id => s0.cast[id].nickname);
check(disp[0] === 'Tucker' && disp[1] === 'Grace', `first-name display: ${disp[0]}, ${disp[1]}`);
check(disp[2] === 'Ricciardi', `last-name display: ${disp[2]}`);
check(disp[3] === 'Ace', `nickname display: ${disp[3]}`);
check(disp[4] === 'Alex B.' && disp[5] === 'Alex C.', `duplicate first names are distinguished: ${disp[4]}, ${disp[5]}`);
check(disp[6] === 'Zed' && fullName(s0.cast[ids[6]]) === 'Zed', 'no last name: display "Zed", full name "Zed"');
check(s0.cast[ids[0]].first === 'Tucker' && s0.cast[ids[0]].last === 'Anderson' && s0.cast[ids[0]].name === 'Tucker Anderson', 'full names stay in the data');

// Play to the middle, save and load (the app's JSON round trip), then finish.
let s = s0;
while (!s.finished && s.socialDay < 40) proceed(s);
s = attachConfig(JSON.parse(JSON.stringify(s)), BB21);
check(s.cast[ids[2]].displayAs === 'last' && s.cast[ids[3]].nick === 'Ace' && s.cast[ids[4]].nickname === 'Alex B.', 'a saved and loaded season keeps every display-name setting');
let guard = 0;
while (!s.finished && guard++ < 400) proceed(s);
check(s.finished, 'season finishes');

// Every last name that is not someone's display name must stay out of generated content.
const lastNames = Object.values(s.cast).filter(h => h.displayAs !== 'last' && h.last).map(h => h.last);
const lastRe = new RegExp(`\\b(${lastNames.join('|')})\\b`);
const gen = [];
for (const f of s.feeds) for (const e of f.entries) { gen.push(['feed summary', e.summary]); for (const l of e.lines) gen.push([l.sp ? `feed line (${s.cast[l.sp].nickname})` : 'feed narration', l.t]); }
for (const d of s.diaries) for (const l of d.lines) gen.push(['diary', l]);
const formal = [];
for (const ep of allEpisodes(s)) for (const g of ep.segments) {
  const texts = [g.text, g.title, g.summary, ...(g.paras || []), ...(g.lines || []).map(l => (typeof l === 'string' ? l : l?.t))].filter(Boolean);
  for (const t of texts) {
    // Official results are the formal exception.
    if (g.k === 'host' && /evicted|winner of Big Brother|runner-up|America's Favorite|last camper out/.test(t)) formal.push(t);
    else gen.push([`episode ${ep.number} ${g.k}`, t]);
  }
}
const leaks = gen.filter(([, t]) => lastRe.test(t));
check(leaks.length === 0, `no last names in ${gen.length} pieces of generated content${leaks.length ? ` — e.g. ${leaks.slice(0, 3).map(([w, t]) => `${w}: "${t}"`).join(' | ')}` : ''}`);
const all = gen.map(x => x[1]).join('\n');
check((all.match(/\bRicciardi\b/g) || []).length > 20 && !/\bAntonio\b/.test(all), `the last-name houseguest is "Ricciardi" throughout (${(all.match(/\bRicciardi\b/g) || []).length} mentions, "Antonio" 0)`);
check((all.match(/\bAce\b/g) || []).length > 20 && !/\bRiley\b/.test(all), `the nickname houseguest is "Ace" throughout (${(all.match(/\bAce\b/g) || []).length} mentions, "Riley" 0)`);
check(!/\bAlex\b(?! [BC]\.)/.test(all), 'the two Alexes are always "Alex B." or "Alex C.", never a bare "Alex"');
check(!/\bTucker Anderson\b|\bGrace Pimental\b/.test(all), 'no full names in feeds, Diary Room or ordinary episode content');

// Formal announcements use full names.
const evPages = s.pages.filter(p => p.type === 'eviction');
const evHtml = evPages.map(p => renderPage(s, p)).join('');
const evicted = evPages.map(p => p.data.evicted);
check(evicted.every(id => evHtml.includes(fullName(s.cast[id]))), `eviction pages announce full names (${evicted.slice(0, 3).map(id => fullName(s.cast[id])).join(', ')}, …)`);
const W = s.result.winner, R = s.result.runnerUp, A = s.result.afh;
const jury = renderPage(s, s.pages.find(p => p.type === 'juryVote'));
check(jury.includes(fullName(s.cast[W])) && jury.includes(fullName(s.cast[R])), `winner and runner-up pages use full names (${fullName(s.cast[W])}, ${fullName(s.cast[R])})`);
const afhPage = s.pages.find(p => p.type === 'afh');
if (afhPage) check(renderPage(s, afhPage).includes(fullName(s.cast[A])), `America's Favorite page uses the full name (${fullName(s.cast[A])})`);
check(formal.some(t => t.includes(fullName(s.cast[W])) && /winner/.test(t)) && formal.some(t => t.includes(fullName(s.cast[R])) && /runner-up/.test(t)), 'the finale episode announces the winner and runner-up by full name');
check(formal.some(t => /evicted/.test(t) && evicted.some(id => t.includes(fullName(s.cast[id])))), 'episode eviction announcements use full names');
if (A) check(formal.some(t => t.includes(fullName(s.cast[A]))), "the episode announces America's Favorite by full name");
// Final placements: full names, 5 / 6 / 5.
const pl = s.pages.find(p => p.type === 'placements');
const html = placementGrid(s, pl.data.rows, pl.data.result);
const rows = [...html.matchAll(/<div class="prow" data-count="(\d+)">(.*?)<\/div><\/div><\/div>(?=<div class="prow"|<p|<\/div>$)/g)];
const counts = [...html.matchAll(/data-count="(\d+)"/g)].map(m => Number(m[1]));
check(counts.join('-') === '5-6-5', `final placements are laid out 5-6-5 (${counts.join('-')})`);
const order = [...html.matchAll(/data-place="(\d+)"/g)].map(m => Number(m[1]));
check(order.join(',') === Array.from({ length: 16 }, (_, i) => i + 1).join(','), 'placements run 1st to 16th, left to right, top to bottom');
check(Object.keys(s.cast).every(id => html.includes(fullName(s.cast[id]))), 'every placement shows the full name');
check(nameOf(s, ids[2]) === 'Ricciardi' && nameOf(s, ids[2], 'formal') === 'Antonio Ricciardi', 'nameOf: short and formal contexts');
console.log(failures ? `${failures} failure(s)` : 'Names: all checks passed');
process.exit(failures ? 1 : 0);
