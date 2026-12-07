// Finds where repetition comes from: runs a season with the registry switched off (so nothing is
// filtered) and lists the most repeated sentence shapes and six-word expressions, by the kind
// of scene that produced them. Used to find the templates to fix and stock phrases to blacklist.
// Usage: node tools/mine-repetition.mjs [seed] [maxDay] [top]
globalThis.__REGISTRY_OFF = true;
const { BB21 } = await import('../js/seasons/bb21.js');
const { defaultCast } = await import('../js/cast/defaults.js');
const { newSeasonState } = await import('../js/game/state.js');
const { proceed } = await import('../js/game/engine.js');
const { normalize, canonical, sentences } = await import('../js/narrative/registry.js');
const seed = Number(process.argv[2] || 2100), maxDay = Number(process.argv[3] || 40), TOP = Number(process.argv[4] || 40);
const s = newSeasonState({ setup: { cast: defaultCast() }, config: BB21, seed });
while (!s.finished && s.socialDay < maxDay) proceed(s);
const shape = new Map(), gram = new Map();
const add = (m, k, src, ex) => { const v = m.get(k) || m.set(k, { n: 0, src: {}, ex }).get(k); v.n++; v.src[src] = (v.src[src] || 0) + 1; };
const STOP = new Set('i me my you your we our he him his she her they them their it a an the and or but so if that this to of in on at for with is am are was were be been do did have has had not no just really very what who how when where can would will dont im its about'.split(' '));
const feedL = []; for (const f of s.feeds) for (const e of f.entries) for (const l of e.lines || []) if (l.sp) feedL.push([l.t, 'feed:' + e.type]);
for (const d of s.diaries) for (const l of d.lines) feedL.push([l, 'diary:' + d.moment]);
for (const [t, src] of feedL) for (const sent of sentences(t)) {
  const nm = normalize(s, sent); if (nm.split(' ').length < 5) continue;
  add(shape, nm, src, sent);
  const tk = canonical(s, sent).split(' ');
  const seen = new Set();
  for (let i = 0; i + 6 <= tk.length; i++) { const g = tk.slice(i, i + 6).join(' '); if (seen.has(g) || g.split(' ').filter(w => !STOP.has(w) && w !== 'xname' && w !== 'n').length < 2) continue; seen.add(g); add(gram, g, src, sent); }
}
const show = (title, m) => { console.log(`\n## ${title}`); for (const [k, v] of [...m].filter(([, v]) => v.n > 1).sort((a, b) => b[1].n - a[1].n).slice(0, TOP)) console.log(`${String(v.n).padStart(4)}  ${k}   {${Object.entries(v.src).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a, b]) => a + ':' + b).join(' ')}}\n      e.g. "${v.ex}"`); };
show('Most repeated sentence shapes (names -> xname, numbers -> n)', shape);
show('Most repeated six-word expressions (synonyms collapsed)', gram);
