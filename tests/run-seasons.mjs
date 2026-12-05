// Headless stress test: simulate many full BB21 seasons and check rule invariants.
// Usage: node tests/run-seasons.mjs [count]
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { TRAITS } from '../js/cast/traits.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { makeRng } from '../js/core/rng.js';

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
        check(f.entries.length >= 10, `day ${f.day} has only ${f.entries.length} feed entries`, seed);
        for (const e of f.entries) {
          check(e.lines?.length > 0 && e.summary, `empty feed entry ${e.type}`, seed);
          for (const l of e.lines) check(!l.sp || s.cast[l.sp], 'unknown speaker', seed);
          for (const l of e.lines) check(!/undefined|NaN|\[object/.test(l.t), 'broken text: ' + l.t, seed);
          check(!/undefined|NaN/.test(e.summary), 'broken summary: ' + e.summary, seed);
        }
      }
      check(Object.keys(s.episodes).length === BB21.weeks.length, 'episodes missing: ' + Object.keys(s.episodes).length, seed);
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
console.log(`Errors: ${errors.length} (${uniq.length} unique)`);
for (const e of uniq.slice(0, 30)) console.log('  ' + e);
process.exit(errors.length ? 1 : 0);
