// Demonstration of the open-ended conversation system: runs seasons on several seeds and prints
// real examples straight from the season record (Live Feeds, Diary Room, episodes), plus lines the
// dialogue registry rejected. Usage: node tools/demo-open.mjs [maxDay=45] [seeds...] > demo.md
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { allEpisodes } from '../js/narrative/episodes.js';
import { rejections, blacklistRejections, checkLine, allRegistered } from '../js/narrative/registry.js';
import { bond } from '../js/social/bonds.js';
import { getRel } from '../js/social/relationships.js';

const args = process.argv.slice(2).map(Number);
const maxDay = args[0] || 45;
const seeds = args.length > 1 ? args.slice(1) : [2100, 2137, 2174];
const out = [];
const P = (x = '') => out.push(x);
const shown = new Set();

function block(s, f, e) {
  const n = id => s.cast[id]?.nickname || id;
  P(`*Seed ${s.seed} · Week ${f.week}, Day ${f.day}, ${e.time} · ${e.where || ''}* — ${e.summary}`);
  P();
  for (const l of e.lines) P(l.sp ? `> **${n(l.sp)}:** ${l.t}  ` : `> *${l.t}*  `);
  P();
}
const all = [];
for (const seed of seeds) {
  const s = newSeasonState({ setup: { cast: defaultCast() }, config: BB21, seed });
  while (!s.finished && s.socialDay < maxDay) proceed(s);
  all.push(s);
}
const scenes = (pred) => all.flatMap(s => s.feeds.flatMap(f => f.entries.filter(e => pred(e, s)).map(e => ({ s, f, e }))));
const pick = (title, list, k = 2, explain) => {
  P(`## ${title}`); P();
  if (explain) { P(explain); P(); }
  const bySeed = {};
  let c = 0;
  for (const x of list) {
    if (c >= k) break;
    const key = x.s.seed + ':' + x.f.day + ':' + x.e.uid;
    if (shown.has(key) || (bySeed[x.s.seed] || 0) >= Math.ceil(k / 2)) continue;
    shown.add(key); bySeed[x.s.seed] = (bySeed[x.s.seed] || 0) + 1; c++;
    block(x.s, x.f, x.e);
  }
  if (!c) P('_(no example in these seeds)_\n');
};
const spoken = e => (e.lines || []).filter(l => l.sp).length;
const by = (f) => (a, b) => f(b) - f(a);

P(`# Open-ended Live Feeds — real output`); P();
P(`Seeds ${seeds.join(', ')}, each simulated to Day ${maxDay}. Everything below is copied from the season record; nothing is hand-written.`); P();

pick('1. A funny conversation that has nothing to do with the game', scenes(e => ['convo', 'invented'].includes(e.type) && spoken(e) >= 4 && !e.notes?.some(q => q.game || q.fight) && e.notes?.some(q => q.tease || q.song || q.prank || q.makeover || q.jokeback)).sort(by(x => spoken(x.e) + 3 * (x.e.notes || []).filter(q => q.tease || q.song || q.prank || q.jokeback).length)), 2);
pick('2. A personal conversation about life outside the house', scenes(e => e.type === 'convo' && e.notes?.some(q => q.teller && ['family', 'home', 'money', 'hardship', 'childhood', 'pets', 'work'].includes(q.topic)) && spoken(e) >= 4).sort(by(x => x.e.notes.filter(q => q.teller).length + spoken(x.e) / 3)), 2);
pick('3. A large group conversation', scenes(e => e.type === 'groupTalk' && e.who.length >= 5 && spoken(e) >= 5).sort(by(x => spoken(x.e) + x.e.who.length)), 2);
pick('4. An argument about something that isn\'t the game', scenes(e => e.notes?.some(q => q.fight)).sort(by(x => spoken(x.e))), 2, 'A debate that turns personal: irritation is logged, and if it runs hot enough it opens a "squabble" conflict that later scenes can apologize for (see 6 and 9).');
pick('5. A conversation that wanders somewhere unexpected', scenes(e => e.type === 'convo' && (e.notes || []).map(q => q.topic).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).length >= 2 && e.lines.some(l => !l.sp && /wanders to/.test(l.t))).sort(by(x => spoken(x.e))), 2);

// 6. Friendship developing: the pair with the most open-ended conversations, shown over time.
P(`## 6. A friendship developing over several days`); P();
{
  let best = null;
  for (const s of all) {
    const pairs = {};
    for (const f of s.feeds) for (const e of f.entries) if (['convo', 'invented'].includes(e.type) && e.who.length >= 2 && spoken(e) >= 3) { const k = e.who.slice(0, 2).sort().join('|'); (pairs[k] ||= []).push({ f, e }); }
    for (const [k, v] of Object.entries(pairs)) { const days = new Set(v.map(x => x.f.day)).size; if (!best || days > best.days) best = { s, k, v, days }; }
  }
  if (best) {
    const [a, b] = best.k.split('|');
    const n = id => best.s.cast[id].nickname;
    P(`**${n(a)} and ${n(b)}** (seed ${best.s.seed}) — ${best.days} separate days of conversations. By Day ${maxDay}: warmth ${Math.round(getRel(best.s, a, b).aff)}, fun ${Math.round(bond(best.s, a, b).fun)}, closeness ${Math.round(bond(best.s, a, b).intimacy)}${bond(best.s, a, b).jokes?.length ? `, inside jokes: ${bond(best.s, a, b).jokes.map(j => `"${j}"`).join(', ')}` : ''}.`); P();
    for (const x of best.v.slice(0, 4)) { shown.add(best.s.seed + ':' + x.f.day + ':' + x.e.uid); block(best.s, x.f, x.e); }
  }
}
pick('7. An activity invented from the participants\' interests', scenes(e => e.type === 'invented' && spoken(e) >= 3).sort(by(x => spoken(x.e) + (x.e.notes?.some(q => q.cooked || q.quiz) ? 2 : 0))), 3, 'Built from who is in it: the host\'s interest picks the activity, and its content comes from what these people actually know about each other (a quiz answered only from what each player has learned; someone\'s comfort food cooked from memory; a prank built on the target\'s real pet peeve).');
pick('8. Strategy coming out of a social moment', scenes(e => e.type === 'convo' && e.notes?.some(q => q.game) && e.notes?.some(q => q.teller || q.debate)).sort(by(x => spoken(x.e))), 2);

// 9. Continuation on a later day with a new development.
P(`## 9. A conversation picked up on a later day, with something new`); P();
{
  let c = 0;
  for (const x of scenes(e => e.notes?.some(q => q.callback || q.apology))) {
    if (c >= 2) break;
    const q = x.e.notes.find(y => y.callback || y.apology);
    const n = id => x.s.cast[id]?.nickname;
    // Find the original conversation.
    let orig = null;
    if (q.callback) for (const f of x.s.feeds) { if (f.day >= x.f.day) break; for (const e of f.entries) if (e.notes?.some(y => y.teller === q.teller && y.k === q.callback)) orig = { f, e }; }
    if (q.apology) for (const f of x.s.feeds) { if (f.day >= x.f.day) break; for (const e of f.entries) if (e.notes?.some(y => y.fight && y.fight.includes(q.apology[0]) && y.fight.includes(q.apology[1]))) orig = { f, e }; }
    if (!orig) continue;
    c++;
    P(`**First:** `); block(x.s, orig.f, orig.e);
    P(`**Then, ${x.f.day - orig.f.day} day(s) later:** `); block(x.s, x.f, x.e);
  }
  if (!c) P('_(no example in these seeds)_\n');
}

// 10. Episodes that air these scenes.
P(`## 10. An episode built from these scenes`); P();
{
  let done = 0;
  for (const s of all) {
    for (const ep of allEpisodes(s)) {
      const segs = ep.segments.filter(g => g.k === 'scene' && g.ref && ['convo', 'groupTalk', 'invented'].includes(s.feeds.find(f => f.day === g.ref.day)?.entries[g.ref.i]?.type));
      if (!segs.length || done >= 2) continue;
      done++;
      P(`**Seed ${s.seed}, Episode ${ep.number ?? ''} — "${ep.title}"** (${ep.words} words). Open-ended scenes it airs:`); P();
      for (const g of segs.slice(0, 2)) { const f = s.feeds.find(x => x.day === g.ref.day); const e = f.entries[g.ref.i]; block(s, f, e); }
      const i = ep.segments.indexOf(segs[0]);
      P(`Context in the episode (segment before and after): ${[ep.segments[i - 1], ep.segments[i + 1]].filter(Boolean).map(g => g.title || g.text || g.summary || g.k).map(t => `"${String(t).slice(0, 120)}"`).join(' → ')}`); P();
      const dr = s.diaries.filter(d => d.day === segs[0].day && d.lines.some(l => /told me|scared of|got into it|apologized|tried to make me|blanked on|Note to self/.test(l))).slice(0, 2);
      for (const d of dr) { P(`Diary Room, Day ${d.day} — **${s.cast[d.id].nickname}:** ${d.lines.join(' ')}`); P(); }
    }
  }
}

// Rejected lines.
P(`## What the dialogue registry rejected`); P();
P(`Lines generated by the simulation and stopped before they reached the feeds, Diary Room or episodes (with the earlier line each one repeated):`); P();
for (const s of all.slice(0, 1)) {
  const rej = [...blacklistRejections(s), ...rejections(s)];
  const n = id => s.cast[id]?.nickname || id;
  const want = [r => /lift a finger/i.test(r.text), r => /since Day/i.test(r.text) && r.kind === 'blacklist', r => r.kind === 'exact', r => r.kind === 'expression', r => r.kind === 'similar', r => r.kind === 'blacklist' && !/lift a finger|since Day/.test(r.text)];
  for (const w of want) for (const r of rej.filter(w).filter((r, i, a) => a.findIndex(x => x.text === r.text) === i).slice(0, 2)) P(`- **${r.kind}**${r.detail ? ` (${r.detail})` : ''} — ${r.src}, Day ${r.day}, ${n(r.speaker)}: "${r.text}"${r.match ? `\n  - already said: Day ${r.matchWhere?.day} (${r.matchWhere?.src}, ${n(r.matchWhere?.speaker)}): "${r.match}"` : ''}`);
  P(); P(`Seed ${s.seed}: ${rejections(s).length} candidate lines or sentences rejected through Day ${maxDay} (the log keeps the most recent 20,000).`);
}
// The reported expressions and their disguises, checked directly against a finished season's registry.
{
  const s = all[0];
  const nm = Object.values(s.cast).map(c => c.nickname);
  P(`### The reported lines, and disguised versions of them, checked against seed ${s.seed}'s registry`); P();
  const reg = allRegistered(s).filter(r => r.src === 'feed' && r.text.split(' ').length >= 9 && nm.some(x => r.text.includes(x)));
  const real = reg[Math.floor(reg.length / 2)];
  const swapped = real ? real.text.replace(new RegExp(`\\b(${nm.join('|')})\\b`, 'g'), (w) => nm[(nm.indexOf(w) + 3) % nm.length]) : null;
  const probes = [
    'Not one of them would lift a finger for me.',
    'None of them would raise a finger to help me.',
    `${nm[0]} and ${nm[1]} have been close since Day 1.`,
    `${nm[2]} and ${nm[3]} have been tight since the first day, and everybody knows it.`,
    `Honestly, ${nm[4]} and ${nm[5]} have been inseparable since week one.`,
    ...(swapped ? [swapped] : []),
    'Not a single person in this house would stick up for me.',
    'It is what it is, I guess.',
    `My grandmother taught me to make biscuits on Sunday mornings before church.`,
  ];
  for (const t of probes) {
    const r = checkLine(s, t, { src: 'probe', event: 'probe' });
    P(`- "${t}" → ${r ? `**rejected (${r.kind}${r.detail ? `: ${r.detail}` : ''})**${r.match ? ` — matches Day ${r.match.day} ${r.match.src}: "${r.match.text}"` : ''}` : 'accepted (new)'}`);
  }
  if (real) { P(); P(`(The name-swapped probe is a real feed line from Day ${real.day} — "${real.text}" — with its names changed. The line after it is a synonym-level rewording of the reported complaint.)`); }
}
console.log(out.join('\n'));
