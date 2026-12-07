// Season-wide dialogue uniqueness test.
//
// Runs complete seasons (Live Feeds, Diary Rooms, episodes) on several seeds and audits every
// houseguest line that reached the season record — independently of the registry that was
// supposed to stop repeats, by re-reading the finished season from scratch. It fails if any
// accepted line is:
//   - an exact duplicate (normalized: case, punctuation, quotes, spacing, names, numbers) of a
//     line from a different event;
//   - a repeated expression (a six-word stretch with two or more content words, after synonym
//     families are collapsed) from a different event;
//   - a near-copy (60%+ word-triple overlap, either sentence eight words or longer) of a line
//     from a different event;
//   - a blacklisted stock expression, in any variant.
// Documented exceptions (not counted): sentences under five words ("Okay, fair."), official
// ceremony formulas ("I vote to evict X.", "This is the nomination ceremony."), and an episode
// replaying a Live Feed scene, Diary Room session or ceremony speech (same event, shown again),
// and a Diary Room session quoting a line from the feed scene it is about (same event, quoted).
//
// Usage: node tests/dialogue-uniqueness.mjs [seeds=3] [--report=path.md] [--maxDay=N]
import { writeFileSync } from 'node:fs';
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { TRAITS } from '../js/cast/traits.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { makeRng } from '../js/core/rng.js';
import { allEpisodes } from '../js/narrative/episodes.js';
import { normalize, canonical, sentences, rejections, registryStats } from '../js/narrative/registry.js';
import { blacklistHit, isFormat } from '../js/narrative/blacklist.js';

// Control run: REGISTRY_OFF=1 switches the registry off to confirm the audit catches repetition.
if (process.env.REGISTRY_OFF) globalThis.__REGISTRY_OFF = true;
const args = process.argv.slice(2);
const SEEDS = Number(args.find(a => /^\d+$/.test(a)) || 3);
const REPORT = (args.find(a => a.startsWith('--report=')) || '').slice(9) || null;
const MAXDAY = Number((args.find(a => a.startsWith('--maxDay=')) || '').slice(9)) || 999;
const STOP = new Set('i me my mine you your yours we us our he him his she her they them their it its a an the and or but so if then that this these those to of in on at for with from by as is am are was were be been being do does did done have has had having not no yes just really very too also there here what who why how when where which can could would should will wont dont cant im ive id ill youre theyre thats its isnt wasnt arent werent ok okay yeah oh well like know think get got go going gonna want say said tell told one all any some about up out over into now still even'.split(' '));
const words = t => t.split(' ').filter(Boolean);
const grams = (t, k) => { const o = []; for (let i = 0; i + k <= t.length; i++) o.push(t.slice(i, i + k).join(' ')); return o; };
const meaningful = g => g.split(' ').filter(w => !STOP.has(w) && w !== 'xname' && w !== 'n').length >= 2;

function randomCast(rng) {
  return defaultCast().map(h => { h.traits = rng.sample(TRAITS, rng.int(2, 4)); for (const k in h.comp) h.comp[k] = rng.int(10, 95); for (const k in h.social) h.social[k] = rng.int(10, 95); return h; });
}

// Every houseguest line in the finished season, with where it aired and which event it belongs to.
function collect(s) {
  const n = id => s.cast[id]?.nickname || id;
  const out = [];
  for (const f of s.feeds) f.entries.forEach((e, i) => (e.lines || []).forEach((l, j) => { if (l.sp) out.push({ t: l.t, ev: `feed:${e.uid || f.day + '.' + i}#${j}`, where: `Week ${f.week}, Day ${f.day}, Live Feeds ${e.time || ''} (${e.type}${e.kind ? '/' + e.kind : ''})`, sp: n(l.sp), src: 'feed' }); }));
  s.diaries.forEach((d, i) => (d.lines || []).forEach((l, j) => out.push({ t: l, refs: d.refs, ev: `dr:${d.uid || i}#${j}`, where: `Week ${d.week}, Day ${d.day}, Diary Room (${d.moment})`, sp: n(d.id), src: 'diary' })));
  for (const p of s.pages) {
    for (const t of Object.values(p.data?.speeches || {})) out.push({ t, ev: `page:${p.idx}:${t}`, where: `Week ${p.week}, Day ${p.day}, ${p.title}`, sp: n(p.data.hoh), src: 'ceremony' });
    if (p.data?.replacementSpeech) out.push({ t: p.data.replacementSpeech, ev: `page:${p.idx}:r`, where: `Week ${p.week}, Day ${p.day}, Veto Meeting`, sp: n(p.data.chooser), src: 'ceremony' });
    if (p.data?.opening) out.push({ t: p.data.opening, ev: `page:${p.idx}:o`, where: `Week ${p.week}, Day ${p.day}, ${p.title} (opening)`, sp: n(p.data.hoh), src: 'ceremony' });
  }
  let adapted = 0;
  for (const ep of allEpisodes(s)) ep.segments.forEach((g, i) => {
    if (!g.lines) return;
    if (g.ref !== undefined) { adapted += g.lines.length; return; }   // replays a feed scene / diary (same event)
    g.lines.forEach((l, j) => {
      const str = typeof l === 'string', t = str ? l : l?.t, sp = str ? g.id : l?.sp;
      if (!t || !sp) return;
      if (!str && l.q) { adapted++; return; }                          // quotes a ceremony speech
      out.push({ t, ev: `ep:${ep.key}:${i}#${j}`, where: `Episode ${ep.number ?? ''} "${ep.title || ep.key}", ${g.title || g.k}`, sp: n(sp), src: 'episode' });
    });
  });
  return { lines: out, adapted };
}

function audit(s, lines) {
  const exact = new Map(), gram = new Map(), tri = new Map(), recs = [];
  const res = { sentences: 0, checked: 0, exempt: { short: 0, format: 0 }, exact: [], expression: [], similar: [], blacklist: [] };
  for (const L of lines) for (const sent of sentences(L.t)) {
    res.sentences++;
    const norm = normalize(s, sent);
    if (isFormat(norm)) { res.exempt.format++; continue; }
    const bl = blacklistHit(norm, canonical(s, sent));
    if (bl) res.blacklist.push({ ...L, sent, id: bl });
    if (words(norm).length < 5) { res.exempt.short++; continue; }
    res.checked++;
    const toks = words(canonical(s, sent));
    const other = (ids) => (ids || []).map(i => recs[i]).find(r => r.ev !== L.ev && !(L.refs || []).includes(r.ev));
    const ex = other(exact.get(norm));
    if (ex) res.exact.push({ ...L, sent, first: ex });
    else {
      let hit = null;
      for (const g of grams(toks, 6)) if (meaningful(g)) { const o = other(gram.get(g)); if (o) { hit = { g, o }; break; } }
      if (hit) res.expression.push({ ...L, sent, first: hit.o, g: hit.g });
      else if (toks.length >= 4) {
        const T = new Set(grams(toks, 3)), cand = new Map();
        for (const g of T) for (const i of tri.get(g) || []) cand.set(i, (cand.get(i) || 0) + 1);
        for (const [i, c] of cand) { const r = recs[i]; if (r.ev === L.ev || (L.refs || []).includes(r.ev) || Math.max(toks.length, r.len) < 8) continue; const j = c / (T.size + r.tri - c); if (j >= 0.6) { res.similar.push({ ...L, sent, first: r, j }); break; } }
      }
    }
    const i = recs.length, T = [...new Set(grams(toks, 3))];
    recs.push({ ...L, sent, tri: T.length, len: toks.length });
    (exact.get(norm) || exact.set(norm, []).get(norm)).push(i);
    for (const g of grams(toks, 6)) if (meaningful(g)) (gram.get(g) || gram.set(g, []).get(g)).push(i);
    for (const g of T) (tri.get(g) || tri.set(g, []).get(g)).push(i);
  }
  return res;
}

const md = [];
let failed = 0;
const totals = { lines: 0, sentences: 0, checked: 0, exact: 0, expression: 0, similar: 0, blacklist: 0, rejected: 0 };
md.push(`# Dialogue uniqueness report`, '', `${SEEDS} full season(s)${MAXDAY < 999 ? ` (to Day ${MAXDAY})` : ''}. Every houseguest line in the season record is audited from scratch.`, '');
for (let k = 0; k < SEEDS; k++) {
  const seed = 2100 + k * 37;
  const rng = makeRng(seed * 7);
  const s = newSeasonState({ setup: { cast: k % 2 ? randomCast(rng) : defaultCast() }, config: BB21, seed });
  const t0 = Date.now();
  let guard = 0;
  while (!s.finished && guard++ < 400 && s.socialDay < MAXDAY) proceed(s);
  const { lines, adapted } = collect(s);
  const r = audit(s, lines);
  const rej = rejections(s);
  const rejTotal = registryStats(s).rejected;
  const bad = r.exact.length + r.expression.length + r.similar.length + r.blacklist.length;
  failed += bad;
  Object.assign(totals, { lines: totals.lines + lines.length, sentences: totals.sentences + r.sentences, checked: totals.checked + r.checked, exact: totals.exact + r.exact.length, expression: totals.expression + r.expression.length, similar: totals.similar + r.similar.length, blacklist: totals.blacklist + r.blacklist.length, rejected: totals.rejected + rejTotal });
  const bySrc = lines.reduce((a, l) => (a[l.src] = (a[l.src] || 0) + 1, a), {});
  const eps = allEpisodes(s).map(e => e.words).sort((a, b) => a - b);
  const epLine = `episodes: ${eps.length}, words min ${eps[0]}, median ${eps[Math.floor(eps.length / 2)]}, max ${eps[eps.length - 1]}; ${eps.filter(w => w < 10000).length} under 10,000 (shortest is ${10000 - eps[0]} words short)`;
  totals.eps = (totals.eps || []).concat(eps);
  const line = `seed ${seed}: ${lines.length} lines (${Object.entries(bySrc).map(([a, b]) => `${a} ${b}`).join(', ')}), ${r.sentences} sentences, ${r.checked} checked | exact ${r.exact.length}, expressions ${r.expression.length}, similar ${r.similar.length}, blacklist ${r.blacklist.length} | registry rejected ${rejTotal} candidate lines/sentences during generation | exempt: ${r.exempt.short} short, ${r.exempt.format} ceremony formulas, ${adapted} replayed in episodes | ${((Date.now() - t0) / 1000).toFixed(0)}s`;
  console.log(line); console.log('  ' + epLine);
  md.push(`## Seed ${seed}${k % 2 ? ' (randomized cast)' : ''}`, '', line, '', epLine, '');
  const show = (title, arr, f) => { if (!arr.length) return; md.push(`### ${title}`); for (const x of arr.slice(0, 25)) md.push(f(x)); md.push(''); };
  show('Exact duplicates (FAIL)', r.exact, x => `- ${x.where} — ${x.sp}: "${x.sent}"\n  - first: ${x.first.where} — ${x.first.sp}: "${x.first.sent}"`);
  show('Repeated expressions (FAIL)', r.expression, x => `- ${x.where} — ${x.sp}: "${x.sent}" [\`${x.g}\`]\n  - first: ${x.first.where} — ${x.first.sp}: "${x.first.sent}"`);
  show('Near-copies (FAIL)', r.similar, x => `- ${x.where} — ${x.sp}: "${x.sent}" (${x.j.toFixed(2)})\n  - first: ${x.first.where} — ${x.first.sp}: "${x.first.sent}"`);
  show('Blacklisted expressions (FAIL)', r.blacklist, x => `- ${x.where} — ${x.sp}: "${x.sent}" [${x.id}]`);
  // What the registry stopped during generation (it never reached the season).
  const kinds = rej.reduce((a, x) => (a[x.kind] = (a[x.kind] || 0) + 1, a), {});
  md.push(`### Stopped by the registry before acceptance: ${rejTotal} in all (the most recent ${rej.length} by kind: ${Object.entries(kinds).map(([a, b]) => `${a} ${b}`).join(', ')})`);
  const pickKinds = ['blacklist', 'exact', 'expression', 'similar'];
  for (const kind of pickKinds) for (const x of rej.filter(y => y.kind === kind).slice(0, kind === 'blacklist' ? 8 : 5)) md.push(`- **${kind}** (${x.src}, Day ${x.day ?? '?'}, ${s.cast[x.speaker]?.nickname || x.speaker}): "${x.text}"${x.detail ? ` [${x.detail}]` : ''}${x.match ? `\n  - already used: Day ${x.matchWhere?.day ?? '?'} ${x.matchWhere?.src || ''} — "${x.match}"` : ''}`);
  md.push('');
  globalThis.__lastSeason = s;
}
md.unshift();
md.splice(3, 0, `**Totals:** ${totals.lines} lines, ${totals.sentences} sentences (${totals.checked} long enough to check). Exact duplicates: ${totals.exact}. Repeated expressions: ${totals.expression}. Near-copies: ${totals.similar}. Blacklisted: ${totals.blacklist}. Candidates the registry rejected during generation: ${totals.rejected}.`, '');
if (REPORT) writeFileSync(REPORT, md.join('\n'));
console.log(`TOTAL: ${totals.lines} lines; exact ${totals.exact}, expressions ${totals.expression}, similar ${totals.similar}, blacklist ${totals.blacklist}; registry rejected ${totals.rejected}`);
if (failed) { console.log(`FAIL: ${failed} repeated or prohibited line(s) reached the season.`); process.exit(1); }
console.log('PASS: no repeated or prohibited dialogue reached the season.');
