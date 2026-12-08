// Gameplay engine: walks the season configuration one step at a time.
// Each step mutates the structured game state and appends a page for the UI.
import { makeRng } from '../core/rng.js';
import { listNames, clamp } from '../core/util.js';
import { addPage, fact, houseSnapshot, weekCfg } from './state.js';
import * as M from './minds.js';
import { planCeremony, chooseMotive, ceremonyStyle, publicReason } from './motives.js';
import { deliberate } from './deliberation.js';
import { runCompetition } from '../comps/engine.js';
import { seasonQuestions, memoryQuestions, juryQuestions } from './questions.js';
import { adjust, addGrudge, addDebt, getRel } from '../social/relationships.js';
import { alliancesOf, removeMember, shakeLoyalty } from '../social/alliances.js';
import { weeklyDrift, formAlliances, moodHit, initialBonds } from '../social/drift.js';
import { bump, snapshotPopularity } from '../analytics/popularity.js';
import { simulateThrough, allianceUpkeep } from '../social/scenes.js';
import { raiseConflict, noteInfluence, conflictBetween } from '../social/conflicts.js';
import { bondUpkeep, bondEvent, bond } from '../social/bonds.js';
import { addFact, learn } from '../social/knowledge.js';
import { computeOdds } from '../analytics/odds.js';
import { recordDiary } from '../narrative/diary.js';
import { believesTargeted } from '../social/knowledge.js';
import { refreshEpisodes } from '../narrative/episodes.js';
import { claimFirst } from '../narrative/registry.js';
import { TWIST_STEPS, afterNominations, afterVetoDraw, beforeVetoCeremony, expirePowersFor, weekStartPowers } from '../twists/bb21.js';

const nick = (s, id) => s.cast[id].nickname;
const active = M.activeIds;

export const WAIT = Symbol.for('campbb.wait');

// ---------------------------------------------------------------------------
export function proceed(s, input) {
  if (s.finished) return { done: true };
  const rng = makeRng(s.rngState);
  try {
    if (!s.queue.length) {
      if (s.weekIndex >= s.config.weeks.length) { s.finished = true; return { done: true }; }
      startWeek(s, rng);
    }
    const step = s.queue[0];
    const [name, arg] = step.split(':');
    const handler = HANDLERS[name] || TWIST_STEPS[name];
    if (!handler) throw new Error('Unknown step ' + step);
    const cfg = weekCfg(s);
    const stepIdx = cfg.steps.length - s.queue.length;
    s.weekState.day = Math.round(cfg.startDay + (cfg.endDay - cfg.startDay) * (stepIdx / Math.max(1, cfg.steps.length - 1)));
    // The house lives through every day before today's game event (Live Feeds).
    if (!s.fast) simulateThrough(s, rng, s.weekState.day - 1);
    const before = s.pages.length;
    const out = handler(s, rng, arg, input, helpers);
    if (out === WAIT) return { needsInput: s.pending };
    s.pending = null;
    s.queue.shift();
    if (!s.queue.length && s.weekIndex >= s.config.weeks.length) s.finished = true;
    if (!s.fast) refreshEpisodes(s);
    return { pages: s.pages.slice(before) };
  } finally {
    s.rngState = rng.state;
  }
}

// After a big moment, the rest of the house records Diary Rooms about the person at its center —
// each from their own relationship with that person and their own knowledge, recorded right then.
// An HOH who promised someone safety and nominates them anyway has broken that promise — and the
// nominee knows it the moment their key isn't in the box.
function breakSafetyPromises(s, hoh, noms) {
  for (const f of s.facts) if (!f.retired && f.kind === 'promise' && f.holder === hoh && noms.includes(f.target) && f.what === 'safety' && !f.broken) {
    f.broken = { day: s.weekState?.day, how: 'nominated them' };
    addGrudge(s, f.target, hoh, 25, 'broke a promise of safety', s.weekState?.day);
  }
}

// Every player records a Diary Room right after a competition: how they did, what went wrong,
// and what the winner's victory means for them.
function compDiaries(s, rng, res, title) {
  if (s.fast || !res?.ranking) return;
  const idx = s.pages.length - 1;
  res.ranking.forEach((id, i) => { if (s.hg[id]?.status === 'active') recordDiary(s, rng, id, 'comp', { rank: i + 1, total: res.ranking.length, winner: res.winner, title, compPage: idx }); });
}

function houseReacts(s, rng, subject, skip = []) {
  if (s.fast || !subject) return;
  for (const id of active(s)) if (!skip.includes(id) && id !== subject) recordDiary(s, rng, id, 'storyline', { about: subject });
}

function startWeek(s, rng) {
  const prev = s.weekState;
  s.weekIndex++;
  const cfg = weekCfg(s);
  if (prev) s.weeks.push(prev);
  s.weekState = {
    week: s.weekIndex, label: cfg.label, day: cfg.startDay, outgoingHoh: prev?.hoh || null,
    hoh: null, nominees: [], nominatedBy: {}, immune: [], haveNots: [], vetoPlayers: [], vetoHolder: null,
    vetoUsed: false, saved: null, replacement: null, diamond: false, thirdNominee: null, plan: null,
    votes: {}, evicted: null, tally: null, tie: false,
  };
  s.queue = cfg.steps.slice();
  if (s.weekIndex === 1) initialBonds(s, rng);
  for (const id of Object.keys(s.memory)) {
    const m = s.memory[id];
    m.campaign = {};
    for (const k of Object.keys(m.pitches || {})) m.pitches[k] = Math.round(m.pitches[k] * 0.4);
  }
  if (!cfg.finale) {
    if (s.fast) {
      // Headless forecasts (odds) skip the Live Feeds and use the lightweight social model.
      if (s.weekIndex > 1) weeklyDrift(s, rng);
      formAlliances(s, rng, cfg.startDay);
    } else if (s.weekIndex > 1) { weeklyDrift(s, rng, { decayOnly: true }); allianceUpkeep(s, cfg.startDay); bondUpkeep(s); }
  }
  weekStartPowers(s);
}

// ---------------------------------------------------------------------------
function record(s, id, key, value) { s.hg[id].record[key].push(value); }
function compPlayed(s, res) {
  for (const id of res.players) {
    s.hg[id].record.appearances++;
    if (id !== res.winner) s.hg[id].record.losses++;
  }
}
function questionsFor(s, rng, comp) {
  if (comp.format !== 'trivia') return undefined;
  if (comp.questionSource === 'memory') return memoryQuestions(rng, 16);
  if (comp.questionSource === 'jury') return juryQuestions(s, rng, 10);
  return seasonQuestions(s, rng, 16);
}
function runComp(s, rng, compId, players, extra = {}) {
  const comp = s.config.competitions[compId];
  const res = runCompetition(s, rng, compId, players, {
    questions: questionsFor(s, rng, comp),
    dealFn: comp.format === 'endurance' ? (a, b) => M.enduranceDeal(s, rng, a, b, comp.kind, s.weekState) : undefined,
    ...extra,
  });
  compPlayed(s, res);
  const deal = res.notes.find(n => n.type === 'deal');
  if (deal) {
    addDebt(s, deal.winner, deal.dropper, 30, 'dropped in a competition for them', s.weekState.day);
    bump(s, deal.dropper, 1.5, 'Selflessly dropped for an ally');
  }
  return res;
}

export const helpers = { record, runComp, nick, compPlayed };

// ---------------------------------------------------------------------------
const HANDLERS = {
  houseStatus(s, rng) {
    if (!s.fast && s.weekState.week === s.weekIndex && !s.pages.some(p => p.week === s.weekIndex && p.type === 'houseStatus')) {
      for (const id of rng.sample(active(s), Math.min(2, active(s).length))) recordDiary(s, rng, id, 'general');
    }
    addPage(s, 'houseStatus', 'House Status', {
      snapshot: houseSnapshot(s),
      alliances: s.alliances.filter(a => a.active).map(a => ({ id: a.id, name: a.name, members: a.members.slice(), secret: a.secret, type: a.type })),
      newAlliances: s.weekState.newAlliances || [],
      powers: s.powers.filter(p => !p.used && !p.expired && s.hg[p.holder]?.status === 'active').map(p => ({ type: p.type, holder: p.holder, knownBy: p.knownBy.slice() })),
      comeback: s.comeback.members.slice(),
    });
  },

  hoh(s, rng) {
    const ws = s.weekState, cfg = weekCfg(s);
    const ineligible = new Set([ws.outgoingHoh].filter(Boolean));
    const director = s.powers.find(p => p.type === 'campDirector');
    if (s.weekIndex === 1 && director) ineligible.add(director.holder);
    const players = active(s).filter(id => !ineligible.has(id));
    const compId = cfg.comps.hoh;
    const comp = s.config.competitions[compId];
    let res;
    if (comp.format === 'pairs-endurance') {
      const pairs = M.colorWarsPairs(s, rng, director?.holder || players[0], players);
      if (players.length % 2 === 1) { const lone = players.find(p => !pairs.flat().includes(p)); if (lone) pairs[pairs.length - 1].push(lone); }
      res = runComp(s, rng, compId, players, { pairs, pairWinner: (a, b) => M.pairWinner(s, rng, a, b) });
      res.pairsChosenBy = director?.holder;
    } else {
      res = runComp(s, rng, compId, players);
    }
    ws.hoh = res.winner;
    record(s, res.winner, 'hoh', { week: s.weekIndex, comp: compId });
    fact(s, 'hoh', res.winner);
    bump(s, res.winner, 1.5, 'Won Head of Household');
    moodHit(s, res.winner, 25);
    recordDiary(s, rng, res.winner, 'hoh');
    houseReacts(s, rng, res.winner, [res.winner]);
    addPage(s, 'competition', 'HoH Competition', { comp: compId, result: res, ineligible: [...ineligible], heading: 'Head of Household' });
    compDiaries(s, rng, res, 'HoH Competition');
    // The new HOH starts thinking about nominations that night (shown on the Live Feeds).
    if (s.queue.some(q => q.startsWith('nominations'))) {
      const el = active(s).filter(id => id !== ws.hoh && !ws.immune.includes(id));
      if (el.length >= 2) deliberate(s, rng, ws.hoh, el, cfg.prankWeek ? 1 : 2);
    }
  },

  nominations(s, rng) {
    const ws = s.weekState, cfg = weekCfg(s);
    const prank = cfg.prankWeek;
    const count = prank ? 1 : 2;
    const eligible = () => active(s).filter(id => id !== ws.hoh && !ws.immune.includes(id) && !ws.nominees.includes(id) && !(prank && id === ws.pranksterNom));
    const considered = s.fast ? [] : M.rankTargets(s, rng, ws.hoh, eligible()).slice(0, 5);
    const { noms, plan } = M.chooseNominees(s, rng, ws.hoh, eligible(), count);
    ws.plan = plan;
    for (const n of noms) { ws.nominees.push(n); ws.nominatedBy[n] = 'hoh'; }
    if (prank && ws.pranksterNom) {
      ws.nominees.push(ws.pranksterNom); ws.nominatedBy[ws.pranksterNom] = 'prankster';
      const r = s.hg[ws.pranksterNom].record; r.nominations++; r.nomWeeks.push(s.weekIndex);
      moodHit(s, ws.pranksterNom, -35);
    }
    s.nomCeremonies++;
    const ceremony = s.nomCeremonies;
    // Why each nominee is up there (grounded in the game state), and what the HOH says out loud.
    const roles = Object.fromEntries(noms.map(x => [x, plan.backdoor ? 'backdoorPawn' : x === plan.target ? 'target' : x === plan.pawn ? 'pawn' : 'second']));
    const cer = planCeremony(s, rng, ws.hoh, noms, plan, roles, { considered });
    planFact(s, ws.hoh, plan);
    breakSafetyPromises(s, ws.hoh, noms);
    const page = addPage(s, 'nominations', 'Nomination Ceremony', {
      hoh: ws.hoh, nominees: ws.nominees.slice(), nominatedBy: { ...ws.nominatedBy }, plan: { ...plan }, ceremony,
      third: ws.thirdNominee, prankster: ws.pranksterId || null, ceremonyStyle: cer.style, opening: cer.opening, motives: cer.motives, speeches: cer.speeches, considered: cer.considered,
    });
    applyNominationConsequences(s, rng, ws.nominees.filter(n => ws.nominatedBy[n] === 'hoh'), ws.hoh, 'nominated them');
    for (const n of ws.nominees) fact(s, 'nominated', n);
    // Nightmare Power hook — may void the ceremony.
    const nm = afterNominations(s, rng, helpers);
    if (nm?.used) {
      const voided = ws.nominees.filter(n => ws.nominatedBy[n] === 'hoh');
      ws.nominees = ws.nominees.filter(n => !voided.includes(n));
      for (const v of voided) delete ws.nominatedBy[v];
      const el = active(s).filter(id => id !== ws.hoh && !ws.immune.includes(id) && !ws.nominees.includes(id) && !voided.includes(id));
      const second = M.chooseNominees(s, rng, ws.hoh, el, voided.length);
      const roles2 = Object.fromEntries(second.noms.map(x => [x, second.plan.backdoor ? 'backdoorPawn' : x === second.plan.target ? 'target' : x === second.plan.pawn ? 'pawn' : 'second']));
      const cer2 = planCeremony(s, rng, ws.hoh, second.noms, second.plan, roles2);
      breakSafetyPromises(s, ws.hoh, second.noms);
      ws.plan = second.plan;
      planFact(s, ws.hoh, second.plan);
      for (const n of second.noms) { ws.nominees.push(n); ws.nominatedBy[n] = 'hoh'; }
      applyNominationConsequences(s, rng, second.noms, ws.hoh, 'nominated them');
      for (const n of second.noms) fact(s, 'nominated', n);
      addPage(s, 'nightmare', 'Nightmare Power', { holder: nm.holder, reason: nm.reason, voided, hoh: ws.hoh, newNominees: second.noms.slice(), plan: { ...second.plan }, motives: cer2.motives, speeches: cer2.speeches, ceremonyStyle: cer2.style });
    }
    page.data.finalNominees = ws.nominees.slice();
    recordDiary(s, rng, ws.hoh, 'nominator', { plan: ws.plan, nominees: ws.nominees, motives: (s.pages[s.pages.length - 1].type === 'nightmare' ? s.pages[s.pages.length - 1] : page).data.motives });
    houseReacts(s, rng, ws.hoh, [ws.hoh, ...ws.nominees]);
    for (const nm of ws.nominees) recordDiary(s, rng, nm, 'nominated', { hoh: ws.hoh, nominees: ws.nominees });
    if (ws.plan?.backdoor && s.hg[ws.plan.target]?.status === 'active') {
      const t = ws.plan.target;
      recordDiary(s, rng, t, believesTargeted(s, t, ws.hoh) > 0.5 ? 'awareTarget' : 'unawareTarget', { by: ws.hoh });
    }
  },

  vetoSelections(s, rng) {
    const ws = s.weekState;
    const act = active(s);
    let players, draws = [];
    const fixed = [ws.hoh, ...ws.nominees];
    if (act.length <= s.config.vetoPlayers) {
      players = act.slice();
    } else {
      ({ players, draws } = drawVetoPlayers(s, rng, fixed));
      const chaos = afterVetoDraw(s, rng, draws.map(d => d.drawn));
      if (chaos?.used) {
        const first = draws;
        ({ players, draws } = drawVetoPlayers(s, rng, fixed));
        ws.chaos = { holder: chaos.holder, reason: chaos.reason, firstDraw: first };
      }
    }
    ws.vetoPlayers = players;
    addPage(s, 'vetoSelections', 'Veto Selections', { fixed, draws, players: players.slice(), everyone: act.length <= s.config.vetoPlayers, chaos: ws.chaos || null });
  },

  pov(s, rng) {
    const ws = s.weekState, cfg = weekCfg(s);
    const res = runComp(s, rng, cfg.comps.pov, ws.vetoPlayers);
    ws.vetoHolder = res.winner;
    record(s, res.winner, 'pov', { week: s.weekIndex, comp: cfg.comps.pov });
    fact(s, 'pov', res.winner);
    bump(s, res.winner, ws.nominees.includes(res.winner) ? 2.5 : 1.5, 'Won the Power of Veto');
    moodHit(s, res.winner, 20);
    recordDiary(s, rng, res.winner, 'vetoWin', { onBlock: ws.nominees.includes(res.winner) });
    houseReacts(s, rng, res.winner, [res.winner]);
    addPage(s, 'competition', 'PoV Competition', { comp: cfg.comps.pov, result: res, heading: 'Power of Veto' });
    compDiaries(s, rng, res, 'PoV Competition');
  },

  vetoCeremony(s, rng) {
    const ws = s.weekState;
    const holder = ws.vetoHolder;
    let decision = M.vetoDecision(s, rng, holder, ws, false);
    const panic = beforeVetoCeremony(s, rng, decision);
    if (panic?.used) { ws.diamond = true; decision = panic.decision; }
    // Rule check: the Veto cannot be used if no one could replace the saved nominee.
    if (decision.use && decision.on !== ws.thirdNominee) {
      const el = M.replacementEligible(s, ws, decision.on);
      if (!el.length) decision = { use: false, reason: 'cannot use it — there is no one left to name as a replacement' };
    }
    const data = { holder, hoh: ws.hoh, nominees: ws.nominees.slice(), decision: { ...decision }, diamond: ws.diamond, panic: panic?.used ? { holder: panic.holder, reason: panic.reason } : null };
    if (decision.use) {
      const saved = decision.on;
      ws.vetoUsed = true; ws.saved = saved;
      const savedBy = ws.nominatedBy[saved];
      ws.nominees = ws.nominees.filter(n => n !== saved);
      delete ws.nominatedBy[saved];
      s.hg[saved].record.survivedBlock++;
      if (saved !== holder) {
        adjust(s, saved, holder, 22, 18);
        addDebt(s, saved, holder, 35, 'used the Veto on them', ws.day);
        bump(s, holder, 1.5, 'Used the Veto to save someone');
      }
      if (ws.plan?.target === saved && holder !== ws.hoh) { adjust(s, ws.hoh, holder, -12, -10); addGrudge(s, ws.hoh, holder, 15, 'ruined their nominations', ws.day); }
      moodHit(s, saved, 30);
      // Replacement
      if (saved === ws.thirdNominee) {
        data.noReplacement = "America's Field Trip nominee is not replaced";
      } else {
        let chooser = ws.hoh, chooserRole = 'hoh';
        if (ws.diamond) { chooser = holder; chooserRole = 'diamond'; }
        else if (savedBy === 'prankster' && ws.pranksterId && s.hg[ws.pranksterId].status === 'active') { chooser = ws.pranksterId; chooserRole = 'prankster'; }
        const el = M.replacementEligible(s, ws, saved);
        const repl = M.chooseReplacement(s, rng, chooser, el, chooserRole === 'hoh' ? ws.plan : null);
        // Why this replacement — decided before anything about the naming itself changes feelings.
        if (chooserRole !== 'prankster') {
          const bd = !!(ws.plan?.backdoor && ws.plan.target === repl);
          const m = chooseMotive(s, chooser, repl, bd ? 'backdoorTarget' : 'target');
          const style = ceremonyStyle(s, chooser);
          data.replacementMotive = { kind: m.kind, cat: m.cat, priv: m.priv, evidence: m.evidence || [] };
          const rTries = [];
          for (let k = 0; k < (s.fast ? 1 : 5); k++) {
            const why = publicReason(s, rng, chooser, repl, m, style).replace(new RegExp('^' + nick(s, repl) + ',\\s*'), '').replace(/^./, c => c.toUpperCase());
            rTries.push(bd && style !== 'blunt' && style !== 'confrontational' && k === 0 ? `${nick(s, repl)}, I'm naming you as the replacement nominee. This was always the plan, and I'm sorry you had to find out like this.` : `${nick(s, repl)}, you're the replacement nominee. ${why}`);
          }
          data.replacementSpeech = s.fast ? rTries[0] : (claimFirst(s, rTries, { src: 'ceremony', event: `cer:${s.weekIndex}:repl`, speaker: chooser, day: s.weekState?.day, week: s.weekIndex }) || `${nick(s, repl)}, I'm naming you as the replacement nominee.`);
          data.replacementHidden = !!publicReason.lastHidden;
        }
        ws.replacement = repl;
        ws.nominees.push(repl);
        ws.nominatedBy[repl] = chooserRole === 'prankster' ? 'prankster' : chooserRole === 'diamond' ? 'diamond' : 'hoh';
        s.hg[repl].record.nominations++; s.hg[repl].record.nomWeeks.push(s.weekIndex);
        fact(s, 'nominated', repl);
        if (chooserRole !== 'prankster') {
          addGrudge(s, repl, chooser, 45, 'named them as the replacement nominee', ws.day);
          adjust(s, repl, chooser, -12, -15);
          if (!s.fast) {
            if (conflictBetween(s, chooser, repl)) noteInfluence(s, chooser, repl, s.weekIndex, `${nick(s, chooser)} named ${nick(s, repl)} as the replacement`);
            raiseConflict(s, repl, chooser, 'replacement', ws.day, { severity: 35 });
            if (getRel(s, chooser, repl).aff > 35) s.guiltQueue.push({ who: chooser, victim: repl, what: 'replacement', day: ws.day });
          }
        }
        moodHit(s, repl, -40);
        bump(s, repl, 1.5, 'Blindsided as the replacement nominee');
        data.replacement = repl; data.chooser = chooser; data.chooserRole = chooserRole;
        data.backdoor = !!(ws.plan?.backdoor && ws.plan.target === repl);
        recordDiary(s, rng, repl, 'replacement', { by: chooser });
      }
    }
    data.finalNominees = ws.nominees.slice();
    addPage(s, 'vetoCeremony', 'Veto Ceremony', data);
    houseReacts(s, rng, data.replacement || data.holder, [data.replacement, data.holder].filter(Boolean));
  },

  evictionVoting(s, rng) {
    const ws = s.weekState;
    const noms = ws.nominees.slice();
    const voters = active(s).filter(id => id !== ws.hoh && !noms.includes(id));
    // The nominees' last Diary Room sessions, recorded before the vote.
    for (const nm of noms) recordDiary(s, rng, nm, 'campaign');
    // First pass: private leanings. Second pass: house-consensus pressure.
    const lean = {};
    for (const v of voters) { const c = M.chooseEvictionVote(s, rng, v, noms, ws, null); lean[c] = (lean[c] || 0) + 1; }
    const shares = Object.fromEntries(noms.map(n => [n, (lean[n] || 0) / Math.max(1, voters.length)]));
    const votes = {};
    for (const v of voters) votes[v] = M.chooseEvictionVote(s, rng, v, noms, ws, shares);
    const tally = Object.fromEntries(noms.map(n => [n, 0]));
    for (const v of voters) tally[votes[v]]++;
    const max = Math.max(...Object.values(tally));
    const top = noms.filter(n => tally[n] === max);
    let evicted, tie = false, tieVote = null;
    if (top.length > 1) { tie = true; evicted = M.tieBreak(s, rng, ws.hoh, top); tieVote = evicted; }
    else evicted = top[0];
    ws.votes = votes; ws.tally = tally; ws.evicted = evicted; ws.tie = tie; ws.tieVote = tieVote;
    for (const v of voters) s.hg[v].record.votes.push({ week: s.weekIndex, label: ws.label, votedFor: votes[v], evicted });
    for (const n of noms) s.hg[n].record.votesReceived += tally[n];
    // Each voter's Diary Room on vote day, about the nominee they've decided to evict.
    if (!s.fast) for (const v of voters) recordDiary(s, rng, v, 'storyline', { about: votes[v], voteDay: true });
    addPage(s, 'evictionVoting', 'Eviction Voting', { hoh: ws.hoh, nominees: noms, votes, voterOrder: rng.shuffle(voters), tally, tie, tieVote });
  },

  eviction(s, rng) {
    evict(s, rng, s.weekState.evicted, 'eviction');
  },

  luxury(s, rng) {
    const cfg = weekCfg(s);
    const res = runComp(s, rng, cfg.comps.luxury, active(s));
    record(s, res.winner, 'other', { week: s.weekIndex, what: 'Luxury competition ($10,000)' });
    addPage(s, 'competition', 'Luxury Competition', { comp: cfg.comps.luxury, result: res, heading: 'Luxury Competition', prize: '$10,000' });
    compDiaries(s, rng, res, 'Luxury Competition');
  },

  // --- Final HOH & finale -------------------------------------------------
  finalHoh1(s, rng) {
    const cfg = weekCfg(s), ws = s.weekState;
    const res = runComp(s, rng, cfg.comps.part1, active(s));
    ws.fh = { p1: res.winner, losers: res.ranking.slice(1) };
    addPage(s, 'competition', 'Final HoH Part 1', { comp: cfg.comps.part1, result: res, heading: 'Final Head of Household — Part 1', advance: `${nick(s, res.winner)} advances directly to Part 3.` });
    compDiaries(s, rng, res, 'Final HoH Part 1');
  },
  finalHoh2(s, rng) {
    const cfg = weekCfg(s), ws = s.weekState;
    const res = runComp(s, rng, cfg.comps.part2, ws.fh.losers);
    ws.fh.p2 = res.winner;
    addPage(s, 'competition', 'Final HoH Part 2', { comp: cfg.comps.part2, result: res, heading: 'Final Head of Household — Part 2', advance: `${nick(s, res.winner)} advances to Part 3.` });
    compDiaries(s, rng, res, 'Final HoH Part 2');
  },
  finalHoh3(s, rng) {
    const cfg = weekCfg(s), ws = s.weekState;
    const res = runComp(s, rng, cfg.comps.part3, [ws.fh.p1, ws.fh.p2]);
    ws.hoh = res.winner;
    record(s, res.winner, 'hoh', { week: s.weekIndex, comp: cfg.comps.part3, final: true });
    fact(s, 'hoh', res.winner);
    bump(s, res.winner, 2, 'Won the Final Head of Household');
    addPage(s, 'competition', 'Final HoH Part 3', { comp: cfg.comps.part3, result: res, heading: 'Final Head of Household — Part 3', advance: `${nick(s, res.winner)} is the Final Head of Household!` });
    compDiaries(s, rng, res, 'Final HoH Part 3');
  },
  finalEviction(s, rng) {
    const ws = s.weekState;
    const others = active(s).filter(id => id !== ws.hoh);
    const choice = M.finalHohChoice(s, rng, ws.hoh, others);
    ws.nominees = others.slice();
    ws.votes = { [ws.hoh]: choice.evict }; ws.tally = { [choice.evict]: 1, [choice.take]: 0 }; ws.evicted = choice.evict;
    s.hg[ws.hoh].record.votes.push({ week: s.weekIndex, label: ws.label, votedFor: choice.evict, evicted: choice.evict });
    s.hg[choice.evict].record.votesReceived += 1;
    addPage(s, 'finalEviction', 'Final Eviction', { hoh: ws.hoh, evicted: choice.evict, taken: choice.take, predicted: choice.predicted });
    evict(s, rng, choice.evict, 'final', { silentPage: false });
  },
  juryVote(s, rng) {
    const finalists = active(s);
    const votes = {};
    for (const j of s.juryOrder) votes[j] = M.juryVote(s, rng, j, finalists);
    const tally = Object.fromEntries(finalists.map(f => [f, 0]));
    for (const j of s.juryOrder) tally[votes[j]]++;
    const [winner, runner] = finalists.slice().sort((a, b) => tally[b] - tally[a]);
    s.hg[winner].placement = 1; s.hg[runner].placement = 2;
    s.hg[winner].status = 'winner'; s.hg[runner].status = 'runnerup';
    s.result = { winner, runnerUp: runner, juryVotes: votes, tally, finalists };
    for (const f of finalists) recordDiary(s, rng, f, 'finalist');
    addPage(s, 'juryVote', 'Jury Vote', { finalists, votes, order: s.juryOrder.slice(), tally, winner, runnerUp: runner });
  },
  afh(s, rng) {
    snapshotPopularity(s, rng, 'Finale');
    if (!s.settings.afhEnabled) return;
    const ranked = Object.keys(s.cast).sort((a, b) => s.popularity[b] - s.popularity[a]);
    s.result.afh = ranked[0];
    addPage(s, 'afh', "America's Favorite", { winner: ranked[0], top: ranked.slice(0, 5).map(id => ({ id, score: Math.round(s.popularity[id]) })) });
  },
  placements(s) {
    const rows = s.order.slice().sort((a, b) => s.hg[a].placement - s.hg[b].placement).map(id => ({
      id, placement: s.hg[id].placement, note: s.hg[id].evictionVote, juryVotes: s.result?.tally?.[id],
    }));
    addPage(s, 'placements', 'Final Placements', { rows, result: s.result });
  },
};

function planFact(s, hoh, plan) {
  for (const f of s.facts) if (f.kind === 'hohPlan' && f.holder === hoh && f.week === s.weekIndex) f.retired = true;
  const f = addFact(s, { kind: 'hohPlan', holder: hoh, target: plan.target, backdoor: !!plan.backdoor });
  learn(s, f, hoh, 'self');
}

function drawVetoPlayers(s, rng, fixed) {
  const players = fixed.slice();
  let pool = active(s).filter(id => !players.includes(id));
  const draws = [];
  let i = 0;
  while (players.length < s.config.vetoPlayers && pool.length) {
    const drawer = fixed[i % fixed.length];
    const drawn = rng.pick(pool);
    pool = pool.filter(p => p !== drawn);
    players.push(drawn);
    draws.push({ drawer, drawn });
    i++;
  }
  return { players, draws };
}

function applyNominationConsequences(s, rng, noms, by, why) {
  for (const n of noms) {
    const so = s.cast[n].social;
    s.hg[n].record.nominations++; s.hg[n].record.nomWeeks.push(s.weekIndex);
    addGrudge(s, n, by, 25 + (100 - so.temperament) / 5, why, s.weekState.day);
    adjust(s, n, by, -15, -20);
    moodHit(s, n, -35);
    bump(s, n, so.likability > 55 ? 1.5 : 0.4, 'Nominated for eviction');
    for (const al of alliancesOf(s, n)) if (al.members.includes(by)) {
      // Loyalty is stored per alliance member. The HOH is the member who chose to betray
      // the alliance, so reduce the HOH's commitment (not the nominee's).
      shakeLoyalty(s, al, by, -25, s.weekState.day, `${nick(s, by)} nominated alliance member ${nick(s, n)}`);
    }
    if (!s.fast) {
      const close = getRel(s, n, by).aff > 20 || bond(s, n, by).strategic > 25 || alliancesOf(s, n).some(al => al.members.includes(by));
      if (conflictBetween(s, by, n)) noteInfluence(s, by, n, s.weekIndex, `${nick(s, by)} nominated ${nick(s, n)}`);
      if (close) raiseConflict(s, n, by, why === 'nominated them' ? 'nomination' : 'replacement', s.weekState.day, { severity: 30 });
      else bondEvent(s, n, by, { betrayal: 6 }, s.weekState.day, `${nick(s, by)} nominated ${nick(s, n)}`, false);
      if (getRel(s, by, n).aff > 35 || bond(s, by, n).intimacy > 30) s.guiltQueue.push({ who: by, victim: n, what: 'nominated', day: s.weekState.day });
    }
  }
}

// Shared eviction logic (regular, final, and comeback bookkeeping).
export function evict(s, rng, id, mode) {
  const ws = s.weekState;
  const act = active(s);
  const placement = act.length;
  const h = s.hg[id];
  const tallyVals = ws.tally ? Object.entries(ws.tally) : [];
  const against = ws.tally ? ws.tally[id] : 0;
  const other = tallyVals.filter(([k]) => k !== id).reduce((a, [, v]) => a + v, 0);
  h.evictionVote = ws.tie ? `${against + 1}*-${other} Vote` : `${against}-${other} Vote`;
  h.evictedWeek = s.weekIndex; h.evictedDay = ws.day;
  s.departures.push(id);
  let fate;
  const jurorCut = s.config.finalists + s.config.jurySize;
  if (mode !== 'final' && s.comeback.open && !s.comeback.done && s.comeback.members.length < s.config.comeback.size) {
    h.status = 'comeback'; s.comeback.members.push(id); fate = 'comeback';
    if (s.comeback.members.length >= s.config.comeback.size) s.comeback.open = false;
  } else if (placement <= jurorCut) {
    h.status = 'jury'; h.placement = placement; s.juryOrder.push(id); fate = 'jury';
  } else {
    h.status = 'evicted'; h.placement = placement; fate = 'evicted';
  }
  // Consequences: the evictee resents those who voted them out — especially allies.
  for (const [v, target] of Object.entries(ws.votes || {})) {
    if (target !== id) continue;
    const betrayal = M.protectOf(s, id, v) > 0.25 || alliancesOf(s, id).some(al => al.members.includes(v));
    addGrudge(s, id, v, betrayal ? 40 : 12, betrayal ? 'betrayed them with an eviction vote' : 'voted to evict them', ws.day);
    adjust(s, id, v, betrayal ? -30 : -8, betrayal ? -35 : -10);
    if (betrayal) bump(s, v, -1.2, 'Voted out a close ally');
  }
  if (!s.fast) for (const [v, target] of Object.entries(ws.votes || {})) {
    if (target === id && (getRel(s, v, id).aff > 40 || bond(s, v, id).intimacy > 35)) s.guiltQueue.push({ who: v, victim: id, what: 'voted to evict', day: ws.day });
    if (target === id && conflictBetween(s, v, id)) noteInfluence(s, v, id, s.weekIndex, `${nick(s, v)} voted to evict ${nick(s, id)}`);
  }
  // Secret ballots: each voter knows their own vote. Broken vote promises hurt (the evictee learns on jury).
  for (const [v, target] of Object.entries(ws.votes || {})) {
    const vf = addFact(s, { kind: 'vote', holder: v, target, week: s.weekIndex }); learn(s, vf, v, 'self');
    if (target === id && s.facts.some(f => !f.retired && f.kind === 'promise' && f.holder === v && f.target === id && f.what === 'their vote')) {
      addGrudge(s, id, v, 30, 'broke a vote promise to them', ws.day); adjust(s, id, v, -15, -30);
      bump(s, v, -0.8, 'Broke a vote promise');
    }
  }
  // Survivors on the block piece together some of the votes against them.
  for (const n of ws.nominees || []) {
    if (n === id) continue;
    s.hg[n].record.survivedBlock++;
    for (const [v, target] of Object.entries(ws.votes || {})) {
      if (target === n && rng.chance(0.35 + s.cast[n].social.strategic / 250)) {
        addGrudge(s, n, v, 18, 'voted to evict them', ws.day); adjust(s, n, v, -8, -10);
        for (const f of s.facts) if (!f.retired && f.kind === 'promise' && f.holder === v && f.target === n && f.what === 'their vote' && !f.broken) f.broken = { day: ws.day, how: 'voted to evict them' };
        if (!s.fast && (getRel(s, n, v).aff > 20 || bond(s, n, v).strategic > 25)) raiseConflict(s, n, v, 'vote', ws.day, { severity: 28 });
      }
    }
    moodHit(s, n, 25);
  }
  const mourner = act.filter(x => x !== id && getRel(s, x, id).aff > 45).sort((a, b) => getRel(s, b, id).aff - getRel(s, a, id).aff)[0];
  if (mourner && s.hg[mourner].status === 'active') recordDiary(s, rng, mourner, 'evictedAlly', { evicted: id });
  houseReacts(s, rng, id, [mourner]);
  for (const al of alliancesOf(s, id)) removeMember(s, al, id, ws.day, 'Evicted');
  expirePowersFor(s, id);
  fact(s, 'evicted', id, { label: `${nick(s, id)}'s eviction`, day: ws.day });
  if (ws.tally && mode !== 'final') fact(s, 'votes', id, { votes: `${against}-${other}`, a: against, b: other });
  snapshotPopularity(s, rng, ws.label);
  if (!s.fast && mode !== 'final' && active(s).length > 2) computeOdds(s, ws.label);
  if (mode !== 'final') {
    addPage(s, 'eviction', 'Eviction', { evicted: id, vote: h.evictionVote, tally: ws.tally, tie: ws.tie, placement, fate, hoh: ws.hoh });
  } else {
    s.pages[s.pages.length - 1].data.fate = fate;
    s.pages[s.pages.length - 1].data.placement = placement;
  }
}
