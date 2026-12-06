// BB21 twist modules: Camp Director, Hit the Road, Whacktivities (Nightmare / Chaos / Panic),
// Have-Nots, Camp Comeback, America's Field Trip, America's Prankster.
// Steps are referenced by name from the season config; power hooks are called by the engine.
import * as M from '../game/minds.js';
import { addPage, fact } from '../game/state.js';
import { adjust, addGrudge, getRel } from '../social/relationships.js';
import { moodHit } from '../social/drift.js';
import { bump, americaPick } from '../analytics/popularity.js';
import { clamp } from '../core/util.js';
import { addFact, learn } from '../social/knowledge.js';

const WAIT = Symbol.for('campbb.wait');
const active = M.activeIds;
const nick = (s, id) => s.cast[id].nickname;

const POWER_TEXT = {
  nightmare: 'After a nomination ceremony, the holder may wake the house and force a new nomination ceremony, where the Head of Household must immediately name two new nominees. Valid through the first six nomination ceremonies.',
  chaos: 'After the Veto players are drawn, the holder may force a complete redraw. One use; valid until six houseguests remain.',
  panic: 'Before a Veto ceremony, the holder may secretly upgrade the Golden Power of Veto to a Diamond Power of Veto — the Veto holder, not the HOH, names the replacement nominee. Valid for the next four Veto ceremonies.',
  prankster: "America's Prankster secretly nominates one houseguest this week. If that nominee is vetoed, the Prankster names the replacement.",
  campDirector: 'Elected by the house. Safe from the first eviction, ineligible for the first HOH, banishes four campers into Hit the Road, and chooses the pairs for the first HOH competition.',
};
export { POWER_TEXT };

function grantPower(s, type, holder, extra = {}) {
  const p = { id: type + '_' + s.powers.length, type, holder, acquiredWeek: s.weekIndex, acquiredCeremony: s.nomCeremonies, used: false, expired: false, usedWeek: null, knownBy: [holder], ceremoniesSeen: 0, ...extra };
  s.powers.push(p);
  return p;
}
const livePower = (s, type) => s.powers.find(p => p.type === type && !p.used && !p.expired && s.hg[p.holder]?.status === 'active');

// Holders may confide in their closest ally, depending on how guarded they are.
function maybeConfide(s, rng, p) {
  const h = p.holder;
  const ally = active(s).filter(x => x !== h).sort((a, b) => getRel(s, h, b).trust - getRel(s, h, a).trust)[0];
  if (!ally) return;
  const guard = s.cast[h].social.deception / 100;
  if (getRel(s, h, ally).trust > 60 && rng.chance(0.55 - guard * 0.35)) p.knownBy.push(ally);
}

function americaVote(s, rng, input, eligible, count, title) {
  if (s.settings.americaVotes === 'manual') {
    if (!input || !Array.isArray(input.ids) || input.ids.length !== count || !input.ids.every(i => eligible.includes(i))) {
      s.pending = { kind: 'america', title, eligible, count };
      return WAIT;
    }
    return { ids: input.ids.slice(), manual: true };
  }
  return { ids: americaPick(s, rng, eligible, count), manual: false };
}

export const TWIST_STEPS = {
  campDirectorVote(s, rng) {
    const ids = active(s);
    let volunteers = ids.filter(id => M.wantsCampDirector(s, rng, id));
    if (volunteers.length < 2) {
      const extra = ids.filter(id => !volunteers.includes(id)).sort((a, b) => (s.cast[b].traits.includes('confident') - s.cast[a].traits.includes('confident')) || rng.float(-1, 1));
      volunteers = volunteers.concat(extra.slice(0, 2 - volunteers.length));
    }
    const votes = {};
    for (const v of ids) votes[v] = M.voteCampDirector(s, rng, v, volunteers);
    const tally = Object.fromEntries(volunteers.map(c => [c, 0]));
    for (const v of ids) tally[votes[v]]++;
    const max = Math.max(...Object.values(tally));
    const top = volunteers.filter(c => tally[c] === max);
    const director = rng.pick(top);
    grantPower(s, 'campDirector', director, { used: true, public: true, knownBy: ids.slice() });
    s.weekState.immune.push(director);
    s.hg[director].record.other.push({ week: 1, what: 'Camp Director' });
    fact(s, 'campDirector', director, { label: 'The Camp Director vote', day: 1 });
    bump(s, director, 1, 'Elected Camp Director');
    addPage(s, 'campDirector', 'Camp Director', { volunteers, votes, tally, director, tiebreak: top.length > 1, rules: POWER_TEXT.campDirector });
  },

  // Premiere Part 1 ends here: the Camp Director picks four campers to banish.
  banishSelect(s, rng) {
    const director = s.powers.find(p => p.type === 'campDirector').holder;
    const eligible = active(s).filter(id => id !== director);
    const vols = s.pages.find(p => p.type === 'campDirector')?.data.volunteers || [];
    const banished = M.chooseBanished(s, rng, director, eligible, s.config.powers.campDirector.banishCount, vols.filter(v => v !== director));
    for (const b of banished) { addGrudge(s, b, director, 40, 'banished them on Day 1', 1); adjust(s, b, director, -25, -30); moodHit(s, b, -40); }
    s.banished = banished.slice();
    const reasons = Object.fromEntries(banished.map(b => [b, vols.includes(b) ? 'ran against them for Camp Director' : M.reasonFor(s, director, b)]));
    addPage(s, 'banishSelect', 'Banishment', { director, banished, reasons, comp: s.config.weeks[0].comps.banishment });
  },

  // Premiere Part 2: the four banished campers race back; the last one out of the woods leaves the house.
  hitTheRoad(s, rng, arg, input, h) {
    const director = s.powers.find(p => p.type === 'campDirector').holder;
    const banished = s.banished || [];
    const res = h.runComp(s, rng, s.config.weeks[0].comps.banishment, banished);
    const loser = res.ranking[res.ranking.length - 1];
    s.hg[loser].status = 'comeback';
    s.hg[loser].evictedWeek = 1; s.hg[loser].evictedDay = 2; s.hg[loser].evictionVote = 'Lost Hit the Road';
    s.departures.push(loser);
    s.comeback.members.push(loser);
    for (const b of banished) if (b !== loser) moodHit(s, b, 45);
    fact(s, 'banished', loser, { label: 'Hit the Road', day: 2 });
    bump(s, loser, 2, 'Lost Hit the Road on the first night');
    addPage(s, 'banishment', 'Hit the Road', { director, banished, result: res, comp: s.config.weeks[0].comps.banishment, loser });
  },

  whacktivitySignup(s, rng) {
    const cats = s.config.whacktivity.categories;
    const ids = active(s);
    const per = Math.max(s.config.whacktivity.perCategory, Math.ceil(ids.length / cats.length));
    const signups = Object.fromEntries(cats.map(c => [c, []]));
    const reasons = {};
    // Outgoing and confident campers rush the sign-up sheet first.
    const order = rng.sample(ids, ids.length, id => 1 + (s.cast[id].traits.includes('outgoing') ? 1.5 : 0) + (s.cast[id].traits.includes('confident') ? 1 : 0) + s.cast[id].social.social / 100);
    for (const id of order) {
      const pref = M.whacktivityPreference(s, rng, id, signups);
      const cat = pref.order.find(c => signups[c].length < per);
      signups[cat].push(id);
      reasons[id] = cat === pref.order[0] ? pref.reason(cat) : `wanted ${pref.order[0]}, but that list was full`;
    }
    s.whacktivity = { signups, reasons, order };
    addPage(s, 'whacktivitySignup', 'Whacktivity Sign-Ups', { signups, reasons, order });
  },

  whacktivity(s, rng, cat, input, h) {
    const signed = s.whacktivity.signups[cat];
    const players = signed.filter(id => s.hg[id].status === 'active');
    const gone = signed.filter(id => s.hg[id].status !== 'active');
    const compId = s.config.whacktivity.comps[cat];
    if (players.length === 0) {
      addPage(s, 'whacktivity', 'Whacktivity', { cat, comp: compId, players, gone, unclaimed: true, rules: POWER_TEXT[cat] });
      return;
    }
    const res = h.runComp(s, rng, compId, players);
    const p = grantPower(s, cat, res.winner);
    maybeConfide(s, rng, p);
    if (s.facts) { const f = addFact(s, { kind: 'power', holder: res.winner, power: cat }); for (const k of p.knownBy) learn(s, f, k, k === res.winner ? 'self' : res.winner); }
    s.hg[res.winner].record.whack.push({ week: s.weekIndex, power: cat });
    moodHit(s, res.winner, 20);
    addPage(s, 'whacktivity', 'Whacktivity', { cat, comp: compId, result: res, players, gone, winner: res.winner, knownBy: p.knownBy.slice(), rules: POWER_TEXT[cat] });
  },

  haveNots(s, rng) {
    const ws = s.weekState, cfg = s.config.haveNots;
    if (!cfg.weeks.includes(s.weekIndex) || s.comeback.members.some(id => s.hg[id].status === 'comeback')) return;
    const eligible = active(s).filter(id => id !== ws.hoh);
    const { picks, volunteers } = M.chooseHaveNots(s, rng, ws.hoh, eligible, cfg.min, cfg.max);
    ws.haveNots = picks;
    for (const id of picks) {
      s.hg[id].record.haveNot.push(s.weekIndex);
      moodHit(s, id, -10);
      if (!volunteers.includes(id)) { adjust(s, id, ws.hoh, -5, -3); addGrudge(s, id, ws.hoh, 6, 'made them a Have-Not', ws.day); }
      else adjust(s, ws.hoh, id, 6, 4);
      fact(s, 'haveNot', id);
    }
    addPage(s, 'haveNots', 'Have-Nots', { hoh: ws.hoh, picks, volunteers });
  },

  campComeback(s, rng, arg, input, h) {
    const members = s.comeback.members.filter(id => s.hg[id].status === 'comeback');
    const res = h.runComp(s, rng, s.config.comeback.comp, members);
    const winner = res.winner;
    s.hg[winner].status = 'active'; s.hg[winner].placement = null; s.hg[winner].evictedWeek = null; s.hg[winner].evictionVote = null;
    s.hg[winner].returned = s.weekIndex;
    s.hg[winner].record.other.push({ week: s.weekIndex, what: 'Camp Comeback' });
    s.departures = s.departures.filter(d => d !== winner);
    // Losers are permanently out; placements follow the order they left the house.
    const losers = members.filter(m => m !== winner).sort((a, b) => s.departures.indexOf(a) - s.departures.indexOf(b));
    const total = s.order.length;
    losers.forEach((id, i) => { s.hg[id].status = 'evicted'; s.hg[id].placement = total - i; s.hg[id].comebackLoss = true; });
    s.comeback.done = true; s.comeback.open = false; s.comeback.winner = winner;
    moodHit(s, winner, 60);
    bump(s, winner, 4, 'Won their way back from Camp Comeback');
    fact(s, 'comeback', winner, { label: 'Path to Redemption', day: s.weekState.day });
    addPage(s, 'competition', 'Camp Comeback', { comp: s.config.comeback.comp, result: res, heading: 'Camp Comeback', comeback: { winner, losers }, advance: `${nick(s, winner)} re-enters the game! The Camp Comeback room becomes the Have-Not room.` });
  },

  fieldTrip(s, rng, arg, input, h) {
    const ws = s.weekState;
    const eligible = active(s).filter(id => id !== ws.hoh); // the HOH cannot compete
    const vote = americaVote(s, rng, input, eligible, 3, "America's Field Trip — choose three houseguests");
    if (vote === WAIT) return WAIT;
    const res = h.runComp(s, rng, s.config.weeks[s.weekIndex - 1].comps.fieldTrip, vote.ids);
    const [first, second, third] = res.ranking;
    ws.immune.push(first);
    ws.thirdNominee = third;
    ws.nominees.push(third); ws.nominatedBy[third] = 'america';
    s.hg[third].record.nominations++; s.hg[third].record.nomWeeks.push(s.weekIndex);
    s.hg[first].record.other.push({ week: s.weekIndex, what: "America's Field Trip immunity" });
    moodHit(s, third, -30); moodHit(s, second, -10);
    bump(s, second, 1, "Wore the Field Trip punishment with good humor");
    fact(s, 'fieldTripWin', first);
    addPage(s, 'fieldTrip', "America's Field Trip", { chosen: vote.ids, manual: vote.manual, comp: s.config.weeks[s.weekIndex - 1].comps.fieldTrip, result: res, immune: first, punished: second, third, hoh: ws.hoh });
  },

  prankster(s, rng, arg, input) {
    const ws = s.weekState;
    const eligible = active(s).filter(id => id !== ws.hoh); // the HOH cannot be the Prankster
    const vote = americaVote(s, rng, input, eligible, 1, "America's Prankster — choose one houseguest");
    if (vote === WAIT) return WAIT;
    const prankster = vote.ids[0];
    grantPower(s, 'prankster', prankster, { secret: true });
    ws.pranksterId = prankster;
    const nomEligible = active(s).filter(id => id !== ws.hoh && id !== prankster && !ws.immune.includes(id));
    ws.pranksterNom = M.pranksterNomination(s, rng, prankster, nomEligible);
    // Smaller pranks the Prankster pulls on the house during the week.
    const victims = M.rankTargets(s, rng, prankster, active(s).filter(id => id !== prankster)).slice(0, 3).map(x => x.id);
    const pranks = [
      { what: 'Pie punishment', victims },
      { what: 'Fake "camp audio tour" of bird calls played at 3 a.m.', victims: [] },
      { what: 'Slimed Veto-draw chips', victims: [] },
    ];
    for (const v of victims) moodHit(s, v, -8);
    s.powers.find(p => p.type === 'prankster' && p.holder === prankster).used = true;
    addPage(s, 'prankster', "America's Prankster", { prankster, nominee: ws.pranksterNom, manual: vote.manual, pranks, rules: POWER_TEXT.prankster });
  },
};

// --- Power hooks ------------------------------------------------------------
export function weekStartPowers(s) {
  const chaos = livePower(s, 'chaos');
  if (chaos && active(s).length <= s.config.powers.chaos.expiresAtActive) { chaos.expired = true; chaos.expiredWhy = 'Six houseguests remain'; }
}

export function expirePowersFor(s, id) {
  if (!s.settings.powersExpireOnEviction) return;
  for (const p of s.powers) if (p.holder === id && !p.used && !p.expired) { p.expired = true; p.expiredWhy = 'Holder left the house'; }
}

export function afterNominations(s, rng) {
  const p = livePower(s, 'nightmare');
  if (!p) return null;
  const ws = s.weekState;
  let result = null;
  if (s.nomCeremonies > p.acquiredCeremony && s.nomCeremonies <= s.config.powers.nightmare.lastNominationCeremony) {
    const d = M.nightmareDecision(s, rng, p.holder, ws);
    if (d.use) {
      p.used = true; p.usedWeek = s.weekIndex; p.knownBy = active(s).slice();
      adjust(s, ws.hoh, p.holder, -10, -15);
      bump(s, p.holder, 2, 'Unleashed the Nightmare Power');
      result = { used: true, holder: p.holder, reason: d.reason };
    }
  }
  if (!p.used && s.nomCeremonies >= s.config.powers.nightmare.lastNominationCeremony) { p.expired = true; p.expiredWhy = 'Six nomination ceremonies passed'; }
  return result;
}

export function afterVetoDraw(s, rng, drawn) {
  const p = livePower(s, 'chaos');
  if (!p) return null;
  const d = M.chaosDecision(s, rng, p.holder, s.weekState, drawn);
  if (!d.use) return null;
  p.used = true; p.usedWeek = s.weekIndex; p.knownBy = active(s).slice();
  bump(s, p.holder, 1, 'Used the Chaos Power');
  return { used: true, holder: p.holder, reason: d.reason };
}

export function beforeVetoCeremony(s, rng, normalDecision) {
  const p = livePower(s, 'panic');
  if (!p) return null;
  const ws = s.weekState;
  p.ceremoniesSeen++;
  let out = null;
  const diamondDecision = M.vetoDecision(s, rng, ws.vetoHolder, ws, true);
  const d = M.panicDecision(s, rng, p.holder, ws, normalDecision, diamondDecision);
  if (d.use && diamondDecision.use) {
    p.used = true; p.usedWeek = s.weekIndex; p.knownBy = active(s).slice();
    bump(s, p.holder, 1.5, 'Activated the Panic Power');
    out = { used: true, holder: p.holder, reason: d.reason, decision: diamondDecision };
  }
  if (!p.used && p.ceremoniesSeen >= s.config.powers.panic.ceremonies) { p.expired = true; p.expiredWhy = 'Four Veto ceremonies passed'; }
  return out;
}

export { WAIT as TWIST_WAIT };
