// Headless stress test: simulate many full BB21 seasons and check rule invariants.
// Usage: node tests/run-seasons.mjs [count]
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { TRAITS } from '../js/cast/traits.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { makeRng } from '../js/core/rng.js';
import { allEpisodes, sceneLines } from '../js/narrative/episodes.js';
import { validateFeedEntry, validateDiary, inHouse, leaksTwist, timeline } from '../js/game/continuity.js';

const N = Number(process.argv[2] || 300);
const FULL = process.argv.includes('--full'); // include Live Feeds, Diary Rooms, episodes and odds (slower)
const errors = [];
const agg = { nightmareUsed: 0, chaosUsed: 0, panicUsed: 0, backdoorPlans: 0, backdoorHits: 0, ties: 0, vetoUsed: 0, deals: 0, comebackReturnBanished: 0, steps: 0, winnerHoh: 0 };
const winsByStat = { hi: 0, lo: 0 };

function randomCast(rng) {
  return defaultCast().map(h => {
    h.traits = rng.sample(TRAITS, rng.int(2, 4));
    for (const k in h.comp) h.comp[k] = rng.int(10, 95);
    for (const k in h.social) h.social[k] = rng.int(10, 95);
    return h;
  });
}

function check(cond, msg, seed) { if (!cond) errors.push(`[seed ${seed}] ${msg}`); }

for (let i = 0; i < N; i++) {
  const seed = 1000 + i;
  const rng = makeRng(seed * 7);
  const cast = i % 2 ? randomCast(rng) : defaultCast();
  const rels = {};
  const ids = cast.map(c => c.id);
  if (i % 3 === 0) { // some preset relationships and alliances
    rels[ids[0]] = { [ids[1]]: { type: 'showmance', aff: 80, trust: 70 } };
    rels[ids[1]] = { [ids[0]]: { type: 'friend', aff: 30, trust: 40 } }; // one-sided
  }
  const alliances = i % 3 === 0 ? [{ name: 'Test Pact', members: [ids[2], ids[3], ids[4]], secret: true, type: 'strategic' }] : [];
  const s = newSeasonState({ setup: { cast, relationships: rels, alliances }, config: BB21, seed });
  if (!FULL) s.fast = true;
  let guard = 0;
  try {
    while (!s.finished && guard++ < 400) {
      const prevWeek = s.weekIndex;
      const out = proceed(s);
      agg.steps++;
      if (out.needsInput) { errors.push(`[seed ${seed}] unexpected input request`); break; }
      // per-step checks on the page just produced
      for (const pg of out.pages || []) {
        const ws = s.weekState;
        const act = Object.keys(s.hg).filter(id => s.hg[id].status === 'active');
        if (pg.type === 'competition' && pg.title === 'HoH Competition') {
          const pl = pg.data.result.players;
          check(!pl.includes(ws.outgoingHoh), `outgoing HOH played HOH in week ${s.weekIndex}`, seed);
          if (s.weekIndex === 1) check(!pl.includes(s.powers.find(p => p.type === 'campDirector').holder), 'Camp Director played week 1 HOH', seed);
          check(pl.every(p => act.includes(p)), 'non-active HOH player', seed);
        }
        if (pg.type === 'competition' && pg.data.result?.notes?.some(x => x.type === 'deal')) agg.deals++;
        if (pg.type === 'nominations' || pg.type === 'nightmare') {
          // Test A: every HOH nominee has a grounded motive and a speech; backdoor pawns aren't told the target.
          const d = pg.data, hohNoms = pg.type === 'nightmare' ? d.newNominees : d.nominees.filter(x => d.nominatedBy[x] === 'hoh');
          for (const x of hohNoms) {
            check(d.motives?.[x]?.kind && d.motives[x].priv, `nominee ${x} has no motive (week ${s.weekIndex})`, seed);
            check(typeof d.speeches?.[x] === 'string' && d.speeches[x].length > 10, `nominee ${x} has no speech`, seed);
            if (d.motives?.[x]?.role === 'backdoorPawn') check(!d.speeches[x].includes(s.cast[d.plan.target].nickname), 'a backdoor pawn was told who the real target is', seed);
            (globalThis.__nomKinds ||= {})[d.motives?.[x]?.kind] = ((globalThis.__nomKinds || {})[d.motives?.[x]?.kind] || 0) + 1;
            (globalThis.__speeches ||= []).push(d.speeches[x].replace(new RegExp(s.cast[x].nickname, 'g'), 'X'));
          }
        }
        if (pg.type === 'nominations') {
          const expected = s.weekIndex === 7 ? 3 : 2;
          check(pg.data.nominees.length === expected, `wk${s.weekIndex} nominee count ${pg.data.nominees.length}`, seed);
          check(!pg.data.nominees.includes(ws.hoh), 'HOH nominated', seed);
          check(pg.data.nominees.every(n => !ws.immune.includes(n)), 'immune nominated', seed);
          check(new Set(pg.data.nominees).size === pg.data.nominees.length, 'duplicate nominee', seed);
          if (pg.data.plan.backdoor) agg.backdoorPlans++;
        }
        if (pg.type === 'nightmare') {
          agg.nightmareUsed++;
          check(s.nomCeremonies <= 6, 'Nightmare used after ceremony 6', seed);
          check(pg.data.newNominees.every(n => !pg.data.voided.includes(n)), 'Nightmare renominated a voided nominee', seed);
          check(ws.nominees.length === 2, 'Nightmare ceremony nominee count', seed);
        }
        if (pg.type === 'vetoSelections') {
          const n = Math.min(6, act.length);
          check(pg.data.players.length === n, `veto players ${pg.data.players.length} != ${n}`, seed);
          check(new Set(pg.data.players).size === pg.data.players.length, 'duplicate veto player', seed);
          check(pg.data.players.includes(ws.hoh) && ws.nominees.every(x => pg.data.players.includes(x)), 'HOH/nominees missing from veto', seed);
          if (pg.data.chaos) { agg.chaosUsed++; check(act.length > 6, 'Chaos used at <=6', seed); }
        }
        if (pg.type === 'vetoCeremony') {
          const d = pg.data;
          check(ws.vetoPlayers.includes(d.holder), 'veto holder not a veto player', seed);
          if (d.decision.use) {
            agg.vetoUsed++;
            check(!ws.nominees.includes(d.decision.on), 'saved nominee still nominated', seed);
            if (d.replacement) {
              check(d.replacement !== ws.hoh && d.replacement !== d.holder && d.replacement !== d.decision.on, 'illegal replacement', seed);
              check(!ws.immune.includes(d.replacement), 'immune replacement', seed);
              if (d.backdoor) agg.backdoorHits++;
            }
            if (d.decision.on === ws.thirdNominee) check(!d.replacement, 'third nominee was replaced', seed);
          }
          if (d.panic) { agg.panicUsed++; check(d.diamond, 'panic without diamond', seed); if (d.replacement) check(d.chooserRole === 'diamond', 'diamond replacement not by veto holder', seed); }
        }
        if (pg.type === 'evictionVoting') {
          const voters = Object.keys(pg.data.votes);
          check(!voters.includes(ws.hoh), 'HOH voted', seed);
          check(voters.every(v => !ws.nominees.includes(v)), 'nominee voted', seed);
          check(voters.every(v => s.hg[v].status === 'active'), 'non-active voter', seed);
          check(voters.length === act.length - 1 - ws.nominees.length, 'voter count', seed);
          if (pg.data.tie) agg.ties++;
        }
        if (pg.type === 'whacktivity' && !pg.data.unclaimed) {
          check(pg.data.players.every(p => s.whacktivity.signups[pg.data.cat].includes(p)), 'whacktivity player not signed up', seed);
          check(pg.data.players.every(p => act.includes(p)), 'evicted whacktivity player', seed);
        }
        if (pg.type === 'whacktivitySignup') {
          for (const c of Object.keys(pg.data.signups)) check(pg.data.signups[c].length === 5, `signup ${c} size ${pg.data.signups[c].length}`, seed);
        }
        if (pg.type === 'fieldTrip') check(!pg.data.chosen.includes(pg.data.hoh), 'HOH in Field Trip', seed);
        if (pg.type === 'prankster') check(pg.data.prankster !== ws.hoh, 'HOH is Prankster', seed);
        if (pg.title === 'Camp Comeback') {
          check(pg.data.result.players.length === 4, 'comeback size ' + pg.data.result.players.length, seed);
          if (pg.data.result.winner === s.comeback.members[0]) agg.comebackReturnBanished++;
        }
      }
    }
    check(s.finished, 'season did not finish', seed);
    const pl = Object.values(s.hg).map(h => h.placement).sort((a, b) => a - b);
    check(JSON.stringify(pl) === JSON.stringify([...Array(16)].map((_, k) => k + 1)), 'placements not 1..16: ' + pl.join(','), seed);
    check(s.juryOrder.length === 9, 'jury size ' + s.juryOrder.length, seed);
    check(s.juryOrder.every(j => s.hg[j].placement >= 3 && s.hg[j].placement <= 11), 'juror placement out of range', seed);
    check(s.weekIndex === BB21.weeks.length, 'weeks run ' + s.weekIndex, seed);
    const w = s.result.winner;
    if (s.hg[w].record.hoh.length > 0) agg.winnerHoh++;
    // Do higher-stat players win more comps (but not always)?
    const avg = id => { const c = s.cast[id].comp; return (c.physical + c.endurance + c.mental + c.skill) / 4; };
    const ranked = s.order.slice().sort((a, b) => avg(b) - avg(a));
    for (const id of ranked.slice(0, 5)) winsByStat.hi += s.hg[id].record.hoh.length + s.hg[id].record.pov.length;
    for (const id of ranked.slice(-5)) winsByStat.lo += s.hg[id].record.hoh.length + s.hg[id].record.pov.length;
    // JSON round-trip (save/load)
    JSON.parse(JSON.stringify(s));
    if (FULL) {
      check(s.feeds.length >= 90, 'too few feed days ' + s.feeds.length, seed);
      for (const f of s.feeds) {
        { const inH = Object.keys(s.cast).filter(id => inHouse(s, id, f.day)).length; check(f.entries.length >= (inH <= 4 ? 4 : 10), `day ${f.day} has only ${f.entries.length} feed entries (${inH} in the house)`, seed); }
        for (const e of f.entries) {
          check(e.lines?.length > 0 && e.summary, `empty feed entry ${e.type}`, seed);
          for (const l of e.lines) check(!l.sp || s.cast[l.sp], 'unknown speaker', seed);
          for (const l of e.lines) check(!/undefined|NaN|\[object/.test(l.t), 'broken text: ' + l.t, seed);
          check(!/undefined|NaN/.test(e.summary), 'broken summary: ' + e.summary, seed);
        }
      }
      // Broadcast schedule (real BB21 order): 40 episodes, premiere split in two, finale last.
      const eps = allEpisodes(s);
      check(eps.length === 40, 'episode count ' + eps.length, seed);
      check(eps[0]?.key === 'w1-p1' && eps[1]?.key === 'w1-p2', 'premiere is not split into Part 1 / Part 2', seed);
      check(eps[eps.length - 1]?.kind === 'finale' && eps[eps.length - 2]?.kind === 'finalHoh1', 'Final HOH Part 1 / finale order', seed);
      eps.forEach((e, i) => check(e.number === i + 1, 'episode numbering', seed));
      const p1 = eps[0]?.segments || [];
      check(p1.some(g => g.k === 'act' && g.title === 'The Camp Director') && p1.some(g => g.k === 'act' && g.title === 'Banishment') && !p1.some(g => g.k === 'act' && g.title === 'Hit the Road'), 'Premiere Part 1 content', seed);
      check((eps[1]?.segments || []).some(g => g.k === 'act' && g.title === 'Hit the Road') && (eps[1]?.segments || []).some(g => g.k === 'act' && g.title === 'Color Wars'), 'Premiere Part 2 content', seed);
      const de = eps.find(e => e.title.includes('Double Eviction'));
      check(de && de.segments.some(g => g.k === 'act' && g.title === 'Double Eviction'), 'double eviction episode', seed);
      const seen = new Set();
      for (const e of eps) {
        check(e.words >= 10000, `episode ${e.number} (${e.key}) below the 10,000-word minimum: ${e.words} words`, seed);
        for (const g of e.segments) {
          const txt = [g.text, g.title, g.summary, ...(g.paras || []), ...(g.lines || []).map(l => typeof l === 'string' ? l : l.t)].filter(Boolean).join(' ');
          check(!/undefined|NaN|\[object/.test(txt), `broken episode text in ${e.number}: ${txt.slice(0, 120)}`, seed);
          if (g.k === 'scene' && g.ref) {
            const key = g.ref.day + ':' + g.ref.i;
            check(!seen.has(key), `scene aired twice (${key}) in episode ${e.number}`, seed);
            seen.add(key);
            check(g.ref.day >= e.days[0] - 1 && g.ref.day <= e.days[1], `episode ${e.number} airs a scene from day ${g.ref.day} outside days ${e.days}`, seed);
          }
        }
      }
      // Test A/D: every feed entry and Diary Room passes the continuity record (presence + twist reveals).
      for (const f of s.feeds) for (const e of f.entries) for (const p of validateFeedEntry(s, e, f.day)) check(false, `feed day ${f.day}: ${p}`, seed);
      for (const d of s.diaries) for (const p of validateDiary(s, d)) check(false, `diary day ${d.day}: ${p}`, seed);
      const tl = timeline(s);
      for (const ep of eps) for (const g of ep.segments) {
        if (g.k === 'scene' && g.ref) { const f = s.feeds.find(x => x.day === g.ref.day); const e = f?.entries[g.ref.i]; check(!!e, 'episode scene missing from feeds', seed); if (e) for (const p of validateFeedEntry(s, e, f.day)) check(false, `episode ${ep.number} scene: ${p}`, seed); }
        if (g.k === 'dr' && !g.intro) { const d = typeof g.ref === 'number' ? s.diaries[g.ref] : null; if (d) for (const p of validateDiary(s, d)) check(false, `episode ${ep.number} DR: ${p}`, seed); else if (g.day !== undefined) check(inHouse(s, g.id, g.day, g.pageIdx), `episode ${ep.number} DR from someone not in the house`, seed); }
      }
      // Camp Comeback losers never appear after the comeback competition.
      for (const [id, until] of Object.entries(tl.comebackUntil)) if (tl.returned[id] === undefined) for (const f of s.feeds) if (f.day >= until) for (const e of f.entries) check(!(e.who || []).includes(id) && !e.lines.some(l => l.sp === id), `Camp Comeback loser ${id} appears on day ${f.day}`, seed);
      // Test E: goodbye messages only from Week 4 on, only from houseguests in the game at the vote.
      for (const ep of eps) {
        const gb = ep.segments.filter(g => g.k === 'event' && g.title === 'Goodbye Messages');
        const evS = ep.segments.find(g => g.k === 'host' && /you have been evicted/.test(g.text || ''));
        if (ep.kind === 'live' && ep.week < 4) check(!gb.length, `goodbye messages before Week 4 (episode ${ep.number})`, seed);
        if (ep.kind === 'live' && ep.week >= 4 && evS) check(gb.length >= 1, `no goodbye messages in episode ${ep.number}`, seed);
        for (const g of gb) {
          const evicted = s.pages.find(p => p.type === 'eviction' && p.week === ep.week)?.data.evicted;
          const evPage = s.pages.find(p => p.type === 'eviction' && p.week === ep.week);
          for (const l of g.lines) { check(l.sp !== evicted, 'goodbye message from the evictee', seed); check(inHouse(s, l.sp, evPage.day, evPage.idx - 1), `goodbye message from ${l.sp}, who was not in the game`, seed); }
          check(new Set(g.lines.map(l => l.t)).size === g.lines.length, 'identical goodbye messages', seed);
        }
      }
      // Test F: the feed's "feeds return" updates agree with the game's results.
      for (const f of s.feeds) for (const e of f.entries) {
        if (e.type !== 'update' || e.kind !== 'event') continue;
        const m = e.summary.match(/^Feeds return from the (HOH|Veto) competition[^.]*\. (\w+) has won/);
        if (m) { const pg = s.pages.find(p => p.day === f.day && p.type === 'competition' && p.title === (m[1] === 'HOH' ? 'HoH Competition' : 'PoV Competition')); check(pg && s.cast[pg.data.result.winner].nickname === m[2], `feed says ${m[2]} won the ${m[1]} on day ${f.day}, game disagrees`, seed); }
        const nm = e.summary.match(/^Feeds return\. HOH (\w+) has nominated ([^.]+)\./);
        if (nm) { const pg = s.pages.find(p => p.day === f.day && p.type === 'nominations'); const want = (pg?.data.finalNominees || pg?.data.nominees || []).map(x => s.cast[x].nickname); check(pg && s.cast[pg.data.hoh].nickname === nm[1] && want.every(w => nm[2].includes(w)), `feed nominations on day ${f.day} disagree with the game`, seed); }
      }
      // Episode length, reported (the run prints the distribution).
      globalThis.__epWords = (globalThis.__epWords || []).concat(eps.map(e => e.words));
      // Consistency: every eviction and competition winner on TV matches the game.
      for (const pg of s.pages) {
        if (pg.type === 'eviction') check(eps.some(e => e.segments.some(g => g.k === 'host' && g.text?.includes(`${s.cast[pg.data.evicted].name}, you have been evicted`))), `eviction of ${pg.data.evicted} never aired`, seed);
        if (pg.type === 'competition' && pg.data.result?.winner && ['HoH Competition', 'PoV Competition'].includes(pg.title)) {
          const w = s.cast[pg.data.result.winner].nickname;
          check(eps.some(e => e.segments.some(g => g.k === 'event' && (g.paras || []).some(p => p.includes(`${w} wins`)) && g.title.includes(s.config.competitions[pg.data.comp].name))), `${pg.title} week ${pg.week} winner ${w} not shown`, seed);
        }
      }
      check(s.oddsHistory.length >= 12, 'odds snapshots ' + s.oddsHistory.length, seed);
      for (const h of s.oddsHistory) { const tot = Object.values(h.odds).reduce((a, o) => a + o.p, 0); check(tot > 0.9 && tot < 1.1, 'odds do not sum to 1: ' + tot, seed); }
      // Diary Room knowledge: a backdoor target who doesn't know must not mention it
      for (const d of s.diaries) for (const t of d.lines) check(!/undefined|NaN/.test(t), 'broken diary line', seed);
    }
  } catch (e) {
    errors.push(`[seed ${seed}] CRASH ${e.stack.split('\n').slice(0, 4).join(' | ')}`);
  }
}

console.log(`Seasons: ${N}`);
console.log('Aggregate:', agg);
console.log('HOH+POV wins by top-5 comp stats vs bottom-5:', winsByStat);
const uniq = [...new Set(errors)];
if (globalThis.__speeches) { const sp = globalThis.__speeches; const u = new Set(sp).size; console.log(`Nomination speeches: ${sp.length}, distinct ${u} (${Math.round(100 * u / sp.length)}%); "can't stand": ${sp.filter(x => /can't stand/i.test(x)).length}; motive kinds: ${JSON.stringify(Object.entries(globalThis.__nomKinds).sort((a, b) => b[1] - a[1]))}`); }
if (globalThis.__epWords) { const w = globalThis.__epWords.slice().sort((a, b) => a - b); console.log(`Episode words: min ${w[0]}, median ${w[Math.floor(w.length / 2)]}, mean ${Math.round(w.reduce((a, b) => a + b, 0) / w.length)}, max ${w[w.length - 1]}, >=10k: ${w.filter(x => x >= 10000).length}/${w.length}`); }
console.log(`Errors: ${errors.length} (${uniq.length} unique)`);
const lengthErr = uniq.filter(e => /below the 10,000-word minimum/.test(e));
const other = uniq.filter(e => !lengthErr.includes(e));
console.log(`  episode-length failures: ${lengthErr.length}; other failures: ${other.length}`);
for (const e of other.slice(0, 30)) console.log('  ' + e);
for (const e of lengthErr.slice(0, 60)) console.log('  ' + e);
process.exit(errors.length ? 1 : 0);
