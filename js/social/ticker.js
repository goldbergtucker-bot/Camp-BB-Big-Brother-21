// Live Feed "highlights" — the short, timestamped updates a feed watcher would write down:
// feeds cutting for competitions and returning with results, who is scrambling, who is counting
// votes, who promised what, who is worried, who is gossiping about whom. Every update is read from
// the real game state (the HOH's actual targets, the votes people are actually leaning toward,
// real promises, real alliances and conflicts), so the highlights are a running log of the game
// building week by week. Each one also carries a few lines of dialogue that can be expanded.
import { activeIds, rankTargets, protectOf, targetScore, threatOf, replacementEligible } from '../game/minds.js';
import { getRel } from './relationships.js';
import { bond, classify, bondEvent } from './bonds.js';
import { openConflicts } from './conflicts.js';
import { believesTargeted, knows } from './knowledge.js';
import { say } from '../narrative/voice.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const PR = { M: ['he', 'him', 'his', 'himself'], F: ['she', 'her', 'her', 'herself'], NB: ['they', 'them', 'their', 'themselves'] };
const pr = (s, id, i) => (PR[s.cast[id]?.gender] || PR.NB)[i];
const list = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const L = (s, rng, id, t, o = {}) => ({ sp: id, t: say(s, rng, id, t, { game: true, ...o }) });
const A = (t) => ({ sp: null, t });
const Z = { normal: () => 0 };   // no noise: read the houseguest's actual leaning
const lean = (s, v, a, b) => targetScore(s, Z, v, a, { noNoise: true }) - targetScore(s, Z, v, b, { noNoise: true });

function upd(kind, who, summary, lines, hour, extra = {}) {
  return { type: 'update', kind, who: who.filter(Boolean), where: extra.where || 'house', summary, lines: lines.length ? lines : [A(summary)], drama: extra.drama ?? 1, hour, tags: ['update', kind], ...extra };
}

// ------------------------------------------------------------------------------------------
// Feed cuts and returns around the day's game events. Returns entries plus the hour each event
// ends, so game talk can be kept after the thing it talks about.
function eventMarkers(s, rng, ctx) {
  const out = [];
  const cuts = [];
  let eventEnd = null;
  const mark = (h) => { eventEnd = eventEnd === null ? h : Math.min(eventEnd, h); };
  // Events on the same day happen in order: each one starts after the previous one ends.
  let floor = 9.5;
  const after = (h) => Math.max(h, floor + 0.3 + rng.float(0, 0.5));
  for (const pg of ctx.todaysAll) {
    const d = pg.data;
    if (pg.type === 'competition' && d.result) {
      const comp = s.config.competitions[d.comp];
      const r = d.result, w = r.winner;
      const endur = ['endurance', 'pairs-endurance'].includes(comp?.format);
      const down = after(endur ? rng.float(16, 18.5) : rng.float(11, 14.5));
      const hrs = endur ? rng.float(2.5, 5) : rng.float(2, 6.5);
      const back = down + hrs; floor = back;
      const label = pg.title === 'HoH Competition' ? 'HOH competition' : pg.title === 'PoV Competition' ? 'Veto competition' : pg.title;
      out.push(upd('event', [], `Feeds cut to the fish as the ${label} gets underway${comp ? ` ("${comp.name}")` : ''}.`, [A(`Big Brother: "Houseguests, please make your way to the ${endur ? 'backyard' : 'living room'}."`)], down, { drama: 0.5 }));
      const last = r.ranking[r.ranking.length - 1], second = r.ranking[1];
      const hrsTxt = hrs >= 5 ? 'after nearly ' + Math.round(hrs) + ' hours' : hrs >= 3 ? 'after about ' + Math.round(hrs) + ' hours' : '';
      let txt = `Feeds return from the ${label}${hrsTxt ? ' ' + hrsTxt : ''}. ${n(s, w)} has won ${pg.title === 'HoH Competition' ? 'HOH' : pg.title === 'PoV Competition' ? 'the Veto' : d.comeback ? 'Camp Comeback and is back in the game' : 'it'}.`;
      if (second && second !== w && r.ranking.length > 2) txt += ` ${n(s, second)} came in second${r.format === 'endurance' ? ` and was the last to drop` : ''}.`;
      if (last && r.ranking.length > 3) txt += ` ${n(s, last)} ${r.format === 'endurance' ? 'dropped first' : 'finished last'} and ${rng.pick(['is beating ' + pr(s, last, 3) + ' up about it', 'is laughing it off', 'is quiet in the bedroom'])}.`;
      const deal = r.notes?.find(x => x.type === 'deal');
      if (deal) txt += ` ${n(s, deal.dropper)} dropped for ${n(s, deal.winner)} after making a deal.`;
      out.push(upd('event', [w, second], txt, [L(s, rng, w, pg.title === 'PoV Competition' ? 'I needed that so bad.' : `I can't believe that just happened.`), ...(second && second !== w ? [L(s, rng, second, `I was SO close.`)] : [])], back, { drama: 2 }));
      mark(back); cuts.push([down, back]);
    } else if (pg.type === 'nominations' || pg.type === 'nightmare') {
      const h = pg.type === 'nightmare' ? Math.max(rng.float(1.5, 3) + 24, floor + 1) : after(rng.float(13.5, 16)) + (pg.type === 'nominations' ? 0.8 : 0); if (pg.type !== 'nightmare') floor = h;
      if (pg.type === 'nightmare') {
        out.push(upd('event', [d.holder], `Alarms go off in the middle of the night. ${n(s, d.holder)} has used the Nightmare Power — ${list(d.voided.map(x => n(s, x)))} come off the block and ${n(s, d.hoh)} has to nominate ${list(d.newNominees.map(x => n(s, x)))} on the spot.`, [A('Alarms. Lights on. Everyone is called to the living room.'), L(s, rng, d.hoh, `Are you KIDDING me right now?`, { mood: 'angry' })], h, { drama: 3 }));
      } else {
        const noms = d.finalNominees || d.nominees;
        const dn = h - rng.float(0.6, 1.2); cuts.push([dn, h]);
        out.push(upd('event', [d.hoh], `Feeds cut for the nomination ceremony.`, [A('Feeds go to the fish.')], dn, { drama: 0.5 }));
        const angry = noms.filter(x => s.cast[x].social.temperament < 45);
        out.push(upd('event', [d.hoh, ...noms], `Feeds return. HOH ${n(s, d.hoh)} has nominated ${list(noms.map(x => n(s, x)))}.${d.plan?.target ? ` ${n(s, d.hoh)}'s real target is ${n(s, d.plan.target)}${d.plan.backdoor ? ' — this is a backdoor plan' : ''}.` : ''}${angry.length ? ` ${list(angry.map(x => n(s, x)))} ${angry.length > 1 ? 'are' : 'is'} visibly angry.` : ` Both nominees are keeping calm in front of the house.`}`, [L(s, rng, noms[0], `It is what it is. I'm going to fight.`), ...(noms[1] ? [L(s, rng, noms[1], getRel(s, noms[1], d.hoh).aff > 30 ? `I just didn't think it would be me.` : `Called it.`)] : [])], h, { drama: 2.4 }));
      }
      mark(h);
    } else if (pg.type === 'vetoSelections') {
      const h = after(rng.float(10.5, 12.5)); floor = h;
      out.push(upd('event', d.players, `Veto players are picked: ${list(d.players.map(x => n(s, x)))}.${d.draws?.length ? ` ${d.draws.map(x => `${n(s, x.drawer)} drew ${n(s, x.drawn)}`).join('; ')}.` : ''}${d.chaos ? ` Then ${n(s, d.chaos.holder)} plays the Chaos Power and the whole draw is redone — the house is stunned.` : ''}`, [A('The house gathers in the living room for the Veto draw.')], h, { drama: d.chaos ? 2.5 : 1 }));
      mark(h);
    } else if (pg.type === 'vetoCeremony') {
      const h = after(rng.float(11.5, 13.5)) + 0.7; floor = h;
      cuts.push([h - 0.7, h]);
      out.push(upd('event', [d.holder], `Feeds cut for the Veto meeting.`, [A('Feeds go to the fish.')], h - 0.7, { drama: 0.5 }));
      out.push(upd('event', [d.holder, d.replacement, d.decision.on].filter(Boolean), `Feeds return. ${n(s, d.holder)} ${d.decision.use ? `used the Veto on ${d.decision.on === d.holder ? pr(s, d.holder, 3) : n(s, d.decision.on)}` : 'did not use the Veto'}.${d.replacement ? ` ${n(s, d.chooser)} named ${n(s, d.replacement)} as the replacement nominee${d.backdoor ? ' — the backdoor worked' : ''}.` : ''}${d.panic ? ` ${n(s, d.panic.holder)} secretly turned it into the Diamond Veto first.` : ''} Final nominees: ${list((d.finalNominees || d.nominees).map(x => n(s, x)))}.`, d.replacement ? [L(s, rng, d.replacement, `I'm fine. I'm FINE.`, { mood: 'angry' })] : [L(s, rng, d.holder, `Nothing changes. That's the meeting.`)], h, { drama: d.replacement ? 3 : 1.5 }));
      mark(h);
    } else if (pg.type === 'eviction') {
      const ev = d.evicted;
      out.push(upd('event', [], `Feeds go down for the live eviction show.`, [A('Big Brother: "Houseguests, please make your way to the living room."')], 19.5, { drama: 0.5 }));
      const minority = Object.values(d.tally || {}).sort((a, b) => a - b)[0];
      out.push(upd('event', [ev], `Feeds return after the live show. ${n(s, ev)} was evicted by a ${d.vote.replace(' Vote', '')} vote${d.fate === 'jury' ? ' and is the newest juror' : d.fate === 'comeback' ? ' and went upstairs to Camp Comeback' : ''}.${minority ? ` The house is already trying to figure out who cast the ${minority} vote${minority > 1 ? 's' : ''} to keep ${n(s, ev)}.` : ' It was unanimous.'}`, [A('Everyone is in the kitchen, talking over each other.')], rng.float(21.3, 22), { drama: 2 }));
      mark(21.3); cuts.push([19.5, 21.3]);
    } else if (pg.type === 'whacktivity' && !d.unclaimed) {
      const h = rng.float(14, 17);
      out.push(upd('event', d.players, `Feeds return from a Whacktivity. ${list(d.players.map(x => n(s, x)))} played for the ${d.cat} Power, and nobody is saying who won. ${rng.pick(['The rest of the house is grilling them.', 'Speculation starts immediately.', 'Everyone is acting a little too calm.'])}`, [L(s, rng, d.players[0], `I'm not telling you. That's the whole point.`)], h, { drama: 1.5 }));
    } else if (pg.type === 'haveNots') {
      out.push(upd('event', d.picks, `${n(s, d.hoh)} names the Have-Nots: ${list(d.picks.map(x => n(s, x)))}.${d.volunteers?.length ? ` ${list(d.volunteers.map(x => n(s, x)))} volunteered.` : ''} Slop and cold showers for a week.`, [A('Slop is delivered to the kitchen.')], rng.float(17, 19), { drama: 1 }));
    } else if (pg.type === 'fieldTrip') {
      const h = rng.float(15, 18);
      out.push(upd('event', d.chosen, `Feeds return from America's Field Trip. ${n(s, d.immune)} won immunity, ${n(s, d.punished)} is in the chicken costume and ${n(s, d.third)} is the third nominee.`, [L(s, rng, d.third, `America hates me. America actually hates me.`, { mood: 'sad' })], h, { drama: 2 }));
      mark(h);
    } else if (pg.type === 'prankster') {
      out.push(upd('event', [], `The house learns it's prank week. Everyone is trying to figure out who America picked as the Prankster.`, [A('Big Brother announces America\'s Prankster.')], rng.float(13, 15), { drama: 1.4 }));
    } else if (pg.type === 'luxury') {
      // handled by the competition branch
    }
  }
  return { out, eventEnd, cuts };
}

// Little bits of the routine that make the day feel lived-in.
function routine(s, rng, ctx) {
  const out = [];
  const act = ctx.active;
  if (!act.length) return out;
  const sleeper = rng.pick(act);
  out.push(upd('routine', [sleeper], rng.pick([`Wake-up call. ${n(s, sleeper)} pulls the blanket over ${pr(s, sleeper, 2)} head and refuses to move.`, `Big Brother plays the wake-up music. Most HGs are slowly getting up; ${n(s, sleeper)} is first in the kitchen making coffee.`, `Wake-up call. ${n(s, sleeper)} is already up and working out in the backyard.`]), [A('Big Brother: "Good morning, houseguests!"')], rng.float(9.5, 10.5), { drama: 0.3 }));
  const dr = rng.pick(act);
  if (rng.chance(0.6)) out.push(upd('routine', [dr], `Big Brother calls ${n(s, dr)} to the Diary Room. ${rng.pick(['The conversation in the kitchen stops until the door closes.', 'Everyone else goes back to what they were doing.', `${n(s, rng.pick(act.filter(x => x !== dr)) || dr)} jokes that ${n(s, dr)} is getting a pep talk.`])}`, [A(`Big Brother: "${n(s, dr)}, please come to the Diary Room."`)], rng.float(13, 19), { drama: 0.3 }));
  if (ctx.haveNots?.length && rng.chance(0.6)) { const h = rng.pick(ctx.haveNots.filter(x => act.includes(x))); if (h) out.push(upd('routine', [h], `${n(s, h)} complains about the slop — ${rng.pick(['says it tastes like wet cardboard', 'is counting the days until the Have-Not week ends', 'tries to make slop pancakes and gives up'])}.`, [L(s, rng, h, `I would do anything for a cheeseburger right now.`)], rng.float(12, 18), { drama: 0.4 })); }
  const late = act.filter(x => s.cast[x].social.strategic > 55);
  if (late.length >= 2) { const [a, b] = rng.sample(late, 2); out.push(upd('routine', [a, b], `Most HGs are asleep. ${n(s, a)} and ${n(s, b)} are still up whispering in ${rng.pick(['the kitchen', 'the hammock', 'the backyard'])}.`, [A('Lights are out in most of the house.')], rng.float(26.5, 28.4), { drama: 0.5 })); }
  return out;
}

// ------------------------------------------------------------------------------------------
// Game talk read off the real state. Each returns one update or null.
const T = {};

// After an eviction, before the next HOH: blame, vote math, "I have to win HOH".
T.voteMath = (s, rng, ctx) => {
  const ev = s.pages.filter(p => p.type === 'eviction').pop(), vp = s.pages.filter(p => p.type === 'evictionVoting').pop();
  if (!ev || !vp || ctx.day - ev.day > 2) return null;
  const evicted = ev.data.evicted;
  const minority = Object.keys(vp.data.votes).filter(v => vp.data.votes[v] !== evicted && ctx.active.includes(v));
  const [a, b] = rng.sample(ctx.active, 2);
  if (!b) return null;
  const sus = ctx.active.filter(x => x !== a && x !== b).sort((x, y) => getRel(s, a, x).trust - getRel(s, a, y).trust)[0];
  if (!sus) return null;
  const right = minority.includes(sus);
  return upd('speculation', [a, b], `${n(s, a)} and ${n(s, b)} go over last night's vote. ${minority.length ? `They think ${n(s, sus)} was one of the ${minority.length} vote${minority.length > 1 ? 's' : ''} to keep ${n(s, evicted)}. (${right ? `${pr(s, sus, 0)} was.` : `${pr(s, sus, 0)} wasn't — that was ${list(minority.map(x => n(s, x)))}.`})` : `It was unanimous, but ${n(s, a)} still thinks ${n(s, sus)} was ready to flip.`}`.replace(/\(([a-z])/, (m, c) => '(' + c.toUpperCase()), [L(s, rng, a, minority.length ? `Somebody's lying about that vote. I'd bet on ${n(s, sus)}.` : `${n(s, sus)} was way too quiet yesterday.`), L(s, rng, b, right ? `Yeah... that tracks.` : `Maybe. I don't know.`)], null, { drama: 1.2 });
};

T.mustWin = (s, rng, ctx) => {
  if (ctx.phase !== 'preHoh' && ctx.phase !== 'campaign') return null;
  const scared = ctx.active.filter(x => ctx.active.some(y => y !== x && believesTargeted(s, x, y) > 0.5) || s.hg[x].record.nominations >= 2);
  const a = rng.pick(scared.length ? scared : ctx.active); if (!a) return null;
  const b = ctx.active.filter(x => x !== a).sort((x, y) => getRel(s, a, y).aff - getRel(s, a, x).aff)[0]; if (!b) return null;
  const t = rankTargets(s, rng, a, ctx.active.filter(x => x !== a && x !== b))[0]?.id; if (!t) return null;
  return upd('plan', [a, b], `${n(s, a)} tells ${n(s, b)} ${pr(s, a, 0)} has to win the next HOH. If ${pr(s, a, 0)} does, ${n(s, t)} is going up — ${n(s, a)} says ${n(s, t)} ${rng.pick(['is running the house', 'is coming after ' + pr(s, a, 1), 'can\'t be beaten at the end', 'has been playing both sides'])}.`, [L(s, rng, a, `I need this HOH. If I win, ${n(s, t)} is going up. Period.`), L(s, rng, b, getRel(s, b, t).aff > 35 ? `Okay, but... can we talk about that first?` : `I'd be fine with that.`)], null, { drama: 1.3 });
};

// HOH week, before nominations.
T.hohLeaning = (s, rng, ctx) => {
  if (ctx.phase !== 'preNoms' || !ctx.hoh) return null;
  const H = ctx.hoh;
  const conf = ctx.active.filter(x => x !== H).sort((a, b) => getRel(s, H, b).trust - getRel(s, H, a).trust)[0];
  if (!conf) return null;
  const pool = ctx.active.filter(x => x !== H && x !== conf && !(s.weekState.immune || []).includes(x));
  const ranked = rankTargets(s, rng, H, pool).map(x => x.id);
  if (ranked.length < 2) return null;
  const [t1, t2] = ranked;
  return upd('plan', [H, conf], `In the HOH room, ${n(s, H)} tells ${n(s, conf)} ${pr(s, H, 0)}'s leaning toward nominating ${n(s, t1)} and ${n(s, t2)}, with ${n(s, t1)} as the real target. ${n(s, conf)} ${getRel(s, conf, t1).aff > 35 ? `pushes back — ${pr(s, conf, 0)}'s close with ${n(s, t1)}` : 'agrees'}.`, [L(s, rng, H, `Right now? ${n(s, t1)} and ${n(s, t2)}. ${n(s, t1)} is the one I want gone.`, { mood: 'whisper' }), L(s, rng, conf, getRel(s, conf, t1).aff > 35 ? `Can we at least talk about ${n(s, t1)}?` : `I'm with you.`)], null, { drama: 1.6, where: 'the HOH room' });
};

T.amIGoingUp = (s, rng, ctx) => {
  if (ctx.phase !== 'preNoms' || !ctx.hoh) return null;
  const worried = ctx.active.filter(x => x !== ctx.hoh && (getRel(s, ctx.hoh, x).aff < 10 || believesTargeted(s, x, ctx.hoh) > 0.4));
  const a = rng.pick(worried); if (!a) return null;
  const b = ctx.active.filter(x => x !== a && x !== ctx.hoh).sort((x, y) => getRel(s, a, y).aff - getRel(s, a, x).aff)[0]; if (!b) return null;
  const heard = rankTargets(s, rng, ctx.hoh, ctx.active.filter(x => x !== ctx.hoh && x !== b))[0]?.id;
  const safe = heard !== a;
  return upd('worry', [a, b], `${n(s, a)} is convinced ${pr(s, a, 0)}'s going up and asks ${n(s, b)} what ${pr(s, b, 0)}'s heard. ${n(s, b)} says ${safe ? `${n(s, ctx.hoh)} has been talking about ${n(s, heard)}, not ${n(s, a)}` : `${pr(s, b, 0)} doesn't know — but privately ${n(s, b)} thinks ${n(s, a)} is right to worry`}.`, [L(s, rng, a, `Just tell me. Am I going up?`), L(s, rng, b, safe ? `Everything I've heard is ${n(s, heard)}. Breathe.` : `I honestly don't know.`)], null, { drama: 1.2 });
};

// Nominations made, Veto not yet played.
T.pawnTalk = (s, rng, ctx) => {
  if (ctx.phase !== 'preVeto' || ctx.vetoHolder || !ctx.noms.length) return null;
  const nom = rng.pick(ctx.noms.filter(x => ctx.active.includes(x))); if (!nom) return null;
  const H = ctx.hoh, isTarget = ctx.plan?.target === nom;
  const thinksPawn = getRel(s, nom, H).aff > 20 && believesTargeted(s, nom, H) < 0.5;
  return upd('worry', [nom, H], `${n(s, nom)} talks to ${n(s, H)} in the HOH room. ${n(s, H)} ${isTarget ? `says ${n(s, nom)} is "just a pawn" — ${pr(s, nom, 0)} isn't` : `tells ${n(s, nom)} ${pr(s, nom, 0)}'s a pawn${ctx.plan?.target ? ` and ${n(s, ctx.plan.target)} is the target` : ''}`}. ${n(s, nom)} ${thinksPawn ? 'leaves feeling better' : `doesn't buy it and tells ${n(s, ctx.active.find(x => x !== nom && x !== H && getRel(s, nom, x).aff > 30) || H)} later that ${pr(s, nom, 0)} has to win the Veto`}.`, [L(s, rng, nom, `Be honest with me. Am I the target?`), L(s, rng, H, `You're the pawn. I promise.`), L(s, rng, nom, thinksPawn ? `Okay. I trust you.` : `...Okay.`)], null, { drama: isTarget ? 2 : 1.3, where: 'the HOH room' });
};

T.vetoPlayers = (s, rng, ctx) => {
  if (ctx.phase !== 'preVeto' || ctx.vetoHolder || !ctx.noms.length) return null;
  const vp = s.pages.filter(p => p.type === 'vetoSelections' && p.week === s.weekIndex).pop();
  if (!vp) return null;
  const p = rng.pick(vp.data.players.filter(x => ctx.active.includes(x) && !ctx.noms.includes(x) && x !== ctx.hoh)); if (!p) return null;
  const save = ctx.noms.find(x => getRel(s, p, x).aff > 35);
  return upd('plan', [p], `${n(s, p)} says if ${pr(s, p, 0)} wins the Veto ${save ? `${pr(s, p, 0)}'ll use it on ${n(s, save)}` : `${pr(s, p, 0)}'s keeping the nominations the same — ${pr(s, p, 0)} doesn't want to be the replacement`}.`, [L(s, rng, p, save ? `If I win, ${n(s, save)} comes off. No question.` : `If I win, I'm not touching it.`)], null, { drama: 1 });
};

// Veto won, meeting not yet held — the screenshot-style scramble.
T.vetoScramble = (s, rng, ctx) => {
  if (ctx.phase !== 'preVeto' || !ctx.vetoHolder) return null;
  const V = ctx.vetoHolder, H = ctx.hoh, ws = s.weekState;
  if (ctx.noms.includes(V)) return upd('speculation', [V], `${n(s, V)} won the Veto off the block and will use it on ${pr(s, V, 3)}. Everyone not on the block is now nervous about being the replacement.`, [L(s, rng, V, `I'm coming off. Somebody else is going up.`)], null, { drama: 1.5 });
  const fav = ctx.noms.slice().sort((a, b) => protectOf(s, V, b) - protectOf(s, V, a))[0];
  const elig = replacementEligible(s, ws, fav).filter(x => ctx.active.includes(x));
  const repl = H && elig.length ? rankTargets(s, rng, H, elig)[0]?.id : null;
  const wants = fav && protectOf(s, V, fav) > 0.25;
  const listeners = ctx.active.filter(x => x !== V && getRel(s, V, x).aff > 25).slice(0, 2);
  const pick = rng.int(0, 2);
  if (pick === 0 && repl) {
    const reass = ctx.active.find(x => x !== repl && x !== V && getRel(s, repl, x).aff > 30);
    return upd('worry', [repl, reass], `${n(s, repl)} is upset and fears ${pr(s, repl, 0)}'s about to be blindsided as the replacement nominee.${reass ? ` ${n(s, reass)} promises ${n(s, repl)} that ${wants ? `${n(s, V)} will use the Veto on ${n(s, fav)}` : `${n(s, V)} isn't using the Veto`} and ${n(s, repl)} will still be safe.` : ''}`, [L(s, rng, repl, `If that Veto gets used, it's me. I can feel it.`, { mood: 'sad' }), ...(reass ? [L(s, rng, reass, `You're safe. I'd tell you if you weren't.`)] : [])], null, { drama: 1.8 });
  }
  if (pick === 1 && listeners.length) return upd('plan', [V, ...listeners], `${n(s, V)} tells ${list(listeners.map(x => n(s, x)))} that ${pr(s, V, 0)}'ll use the Veto however ${n(s, H)} wishes${wants ? ` but ${pr(s, V, 0)}'d rather save ${n(s, fav)}` : ` — ${pr(s, V, 0)}'s leaning toward not using it`}.`, [L(s, rng, V, wants ? `Honestly? I want to pull ${n(s, fav)} down. But it's ${n(s, H)}'s week.` : `I'm probably not using it. Not worth the blood on my hands.`)], null, { drama: 1.3 });
  if (H && H !== V) {
    const target = ctx.plan?.target;
    return upd('plan', [H, V], `${n(s, H)} meets with ${n(s, V)} in the HOH room about the Veto. ${ctx.plan?.backdoor && target ? `${n(s, H)} reveals the real plan: use the Veto and ${n(s, target)} goes up.` : `${n(s, H)} wants the nominations to stay the same.`} ${n(s, V)} ${getRel(s, V, H).aff > 30 ? 'says that works' : 'is noncommittal'}.`, [L(s, rng, H, ctx.plan?.backdoor ? `If you use it, ${n(s, target)} goes up. That's the whole plan.` : `I'd love for you to leave it alone.`, { mood: 'whisper' }), L(s, rng, V, getRel(s, V, H).aff > 30 ? `I can do that.` : `Let me think about it.`)], null, { drama: 1.6, where: 'the HOH room' });
  }
  return null;
};

// After the Veto meeting: vote counting, flips and promises.
T.voteCount = (s, rng, ctx) => {
  if (ctx.phase !== 'campaign' || ctx.noms.length < 2) return null;
  const [a, b] = ctx.noms;
  if (!ctx.active.includes(a) || !ctx.active.includes(b)) return null;
  const nom = rng.pick([a, b]), other = nom === a ? b : a;
  const voters = ctx.active.filter(x => !ctx.noms.includes(x) && x !== ctx.hoh);
  if (!voters.length) return null;
  const forMe = voters.filter(v => getRel(s, v, nom).aff > 15);
  const reallyKeep = voters.filter(v => lean(s, v, other, nom) > 0);
  const wrong = forMe.filter(v => !reallyKeep.includes(v));
  const need = Math.floor(voters.length / 2) + 1;
  return upd('votes', [nom], `${n(s, nom)} counts votes and thinks ${pr(s, nom, 0)} has ${forMe.length ? list(forMe.map(x => n(s, x))) : 'nobody locked'} — ${forMe.length >= need ? 'enough to stay' : `${need - forMe.length} short of what ${pr(s, nom, 0)} needs`}.${wrong.length ? ` (${list(wrong.map(x => n(s, x)))} ${wrong.length > 1 ? 'are' : 'is'} actually leaning toward evicting ${pr(s, nom, 1)}.)` : ''}`, [L(s, rng, nom, `Okay. If I have ${forMe.slice(0, 3).map(x => n(s, x)).join(', ') || 'anyone'}... I need ${need}.`), A(`${n(s, nom)} counts on ${pr(s, nom, 2)} fingers again.`)], null, { drama: 1.4 });
};

T.swing = (s, rng, ctx) => {
  if (ctx.phase !== 'campaign' || ctx.noms.length < 2) return null;
  const [a, b] = ctx.noms;
  const voters = ctx.active.filter(x => !ctx.noms.includes(x) && x !== ctx.hoh);
  const torn = voters.sort((x, y) => Math.abs(lean(s, x, a, b)) - Math.abs(lean(s, y, a, b)))[0];
  if (!torn) return null;
  const conf = ctx.active.filter(x => x !== torn && !ctx.noms.includes(x)).sort((x, y) => getRel(s, torn, y).trust - getRel(s, torn, x).trust)[0];
  if (!conf) return null;
  const goes = lean(s, torn, a, b) > 0 ? a : b;
  return upd('votes', [torn, conf], `${n(s, torn)} tells ${n(s, conf)} ${pr(s, torn, 0)}'s torn between evicting ${n(s, a)} and ${n(s, b)}. ${n(s, conf)} pushes for ${n(s, lean(s, conf, a, b) > 0 ? a : b)}. Right now ${n(s, torn)} is leaning ${n(s, goes)}.`, [L(s, rng, torn, `I genuinely don't know. Both of them have been good to me.`), L(s, rng, conf, `Then vote with your head, not your heart. ${n(s, lean(s, conf, a, b) > 0 ? a : b)} has to go.`)], null, { drama: 1.4 });
};

T.hohWants = (s, rng, ctx) => {
  if (ctx.phase !== 'campaign' || !ctx.hoh || ctx.noms.length < 2) return null;
  const H = ctx.hoh;
  const want = ctx.noms.slice().sort((a, b) => targetScore(s, Z, H, b, { noNoise: true }) - targetScore(s, Z, H, a, { noNoise: true }))[0];
  const allies = ctx.active.filter(x => x !== H && !ctx.noms.includes(x) && getRel(s, x, H).aff > 25).slice(0, 3);
  if (!allies.length) return null;
  return upd('votes', [H, ...allies], `${n(s, H)} tells ${list(allies.map(x => n(s, x)))} ${pr(s, H, 0)} wants ${n(s, want)} out this week and asks them to vote that way.`, [L(s, rng, H, `I need ${n(s, want)} gone. Can I count on you?`), L(s, rng, allies[0], `You've got my vote.`)], null, { drama: 1.2 });
};

// Any time: reads on the house, showmances, threats, people playing both sides.
T.threatRead = (s, rng, ctx) => {
  if (ctx._threatDone) return null; ctx._threatDone = true;
  if (s.weekIndex < 2 && rng.chance(0.6)) return null;
  const [a, b] = rng.sample(ctx.active, 2); if (!b) return null;
  const big = ctx.active.filter(x => x !== a && x !== b).sort((x, y) => threatOf(s, y).total - threatOf(s, x).total)[0]; if (!big) return null;
  const why = threatOf(s, big).comp > threatOf(s, big).social ? `${pr(s, big, 0)}'s won ${s.hg[big].record.hoh.length + s.hg[big].record.pov.length} comps` : `${pr(s, big, 0)}'s close with everybody`;
  return upd('speculation', [a, b], `${n(s, a)} tells ${n(s, b)} that ${n(s, big)} is the biggest threat in the house — ${why}. ${getRel(s, b, big).aff > 35 ? `${n(s, b)} doesn't say much; ${pr(s, b, 0)}'s close with ${n(s, big)}.` : `${n(s, b)} agrees ${n(s, big)} needs to go soon.`}`, [L(s, rng, a, `If we don't take a shot at ${n(s, big)} soon, ${n(s, big)} wins this whole thing.`), L(s, rng, b, getRel(s, b, big).aff > 35 ? `Mm.` : `I've been saying that for a week.`)], null, { drama: 1.2 });
};

T.showmanceTalk = (s, rng, ctx) => {
  const pairs = [];
  // A showmance is each person's strongest romance, both ways.
  const top = (a) => ctx.active.filter(b => b !== a).sort((p, q) => bond(s, a, q).romance - bond(s, a, p).romance)[0];
  for (const a of ctx.active) for (const b of ctx.active) if (a < b && top(a) === b && top(b) === a && classify(s, a, b).kind === 'romantic' && classify(s, b, a).kind === 'romantic') pairs.push([a, b]);
  if (!pairs.length) return null;
  const [x, y] = rng.pick(pairs);
  const [a, b] = rng.sample(ctx.active.filter(z => z !== x && z !== y), 2); if (!b) return null;
  return upd('gossip', [a, b], `${n(s, a)} and ${n(s, b)} talk about the ${n(s, x)}/${n(s, y)} showmance. ${n(s, a)} says they're a "built-in pair" and one of them has to go before jury.`, [L(s, rng, a, `They're a duo. Duos win this game. We can't let them get there together.`), L(s, rng, b, `Which one first, though?`)], null, { drama: 1.4 });
};

T.bothSides = (s, rng, ctx) => {
  const multi = ctx.active.filter(x => s.alliances.filter(al => al.active && al.members.includes(x)).length >= 2);
  const x = rng.pick(multi); if (!x) return null;
  const als = s.alliances.filter(al => al.active && al.members.includes(x));
  const a = als[0].members.find(m => m !== x && ctx.active.includes(m)); if (!a) return null;
  const b = ctx.active.find(m => m !== x && m !== a && getRel(s, a, m).trust > 50); if (!b) return null;
  return upd('gossip', [a, b], `${n(s, a)} tells ${n(s, b)} that ${pr(s, a, 0)} thinks ${n(s, x)} is playing both sides — ${n(s, x)} keeps disappearing to talk with ${list(als.find(al => !al.members.includes(a))?.members.filter(m => m !== x && m !== a && m !== b && ctx.active.includes(m)).slice(0, 2).map(m => n(s, m)) || []) || 'other people'}. (${pr(s, a, 0)}'s right: ${n(s, x)} is in ${als.length} alliances.)`.replace(/\(([a-z])/, (m, c) => '(' + c.toUpperCase()), [L(s, rng, a, `Every time I look up, ${n(s, x)} is in a different room with different people.`), L(s, rng, b, `I noticed that too.`)], null, { drama: 1.6 });
};

T.feudTalk = (s, rng, ctx) => {
  const c = rng.pick(openConflicts(s).filter(c0 => ctx.active.includes(c0.a) && ctx.active.includes(c0.b)));
  if (!c) return null;
  const by = ctx.active.find(x => x !== c.a && x !== c.b && c.knownBy.includes(x)); if (!by) return null;
  const to = ctx.active.find(x => x !== c.a && x !== c.b && x !== by && getRel(s, by, x).aff > 20); if (!to) return null;
  return upd('gossip', [by, to], `${n(s, by)} and ${n(s, to)} talk about the ${n(s, c.a)}–${n(s, c.b)} situation. ${n(s, by)} says ${n(s, c.a)} still hasn't gotten over how ${n(s, c.b)} ${c.cause.text}, and ${pr(s, by, 0)} thinks ${c.intensity > 60 ? "it's going to blow up again" : 'they need to just squash it'}.`, [L(s, rng, by, `${n(s, c.a)} is not letting that go. Like, at all.`), L(s, rng, to, `I'd stay out of it if I were you.`)], null, { drama: 1.1 });
};

T.finalTwo = (s, rng, ctx) => {
  if (s.weekIndex < 3) return null;
  const pairs = [];
  for (const a of ctx.active) for (const b of ctx.active) if (a < b && bond(s, a, b).strategic > 40 && bond(s, b, a).strategic > 40) pairs.push([a, b]);
  if (!pairs.length) return null;
  const [a, b] = rng.pick(pairs);
  const nxt = rankTargets(s, rng, a, ctx.active.filter(x => x !== a && x !== b))[0]?.id; if (!nxt) return null;
  bondEvent(s, a, b, { strategic: 1 }, ctx.day, null);
  return upd('plan', [a, b], `${n(s, a)} and ${n(s, b)} reaffirm their final two and go through the house name by name. They agree ${n(s, nxt)} is next on their list.`, [L(s, rng, a, `You and me at the end. Nobody else.`, { mood: 'whisper' }), L(s, rng, b, `Then ${n(s, nxt)} goes next. Agreed?`), L(s, rng, a, `Agreed.`)], null, { drama: 1.3 });
};

// How much game talk each phase produces, and how cutthroat it gets as the season goes on.
const PHASE = {
  preHoh: { voteMath: 2, mustWin: 2, threatRead: 1, showmanceTalk: 0.6, bothSides: 0.5, feudTalk: 0.8, finalTwo: 0.6 },
  preNoms: { hohLeaning: 2, amIGoingUp: 2.4, threatRead: 0.8, showmanceTalk: 0.6, bothSides: 0.6, feudTalk: 0.8, finalTwo: 0.5 },
  preVeto: { pawnTalk: 1.5, vetoPlayers: 1.2, vetoScramble: 3, threatRead: 0.6, feudTalk: 0.8, bothSides: 0.5, finalTwo: 0.5 },
  campaign: { voteCount: 2.4, swing: 2, hohWants: 1.4, mustWin: 0.8, threatRead: 0.6, showmanceTalk: 0.6, feudTalk: 0.8, finalTwo: 0.6, bothSides: 0.5 },
};

export function tickerDay(s, rng, ctx) {
  const { out, eventEnd, cuts } = eventMarkers(s, rng, ctx);
  out.push(...routine(s, rng, ctx));
  const weights = PHASE[ctx.phase] || PHASE.preHoh;
  // The game builds: a handful of game updates in Week 1, many more by jury.
  const count = Math.round(4 + Math.min(10, s.weekIndex * 1.1) + (ctx.active.length <= 8 ? 2 : 0));
  const usedKinds = {};
  const seen = new Set();
  let guard = 0, made = 0;
  while (made < count && guard++ < count * 6) {
    const keys = Object.keys(weights).filter(k => (usedKinds[k] || 0) < (k === 'vetoScramble' || k === 'voteCount' ? 3 : 2));
    if (!keys.length) break;
    const k = rng.weighted(keys, x => weights[x]);
    // The same kind of talk doesn't recur every day unless the game keeps it moving.
    const last = (s.tickerLast ||= {})[k];
    const cooldown = { finalTwo: 4, bothSides: 4, showmanceTalk: 4, threatRead: 3, feudTalk: 3, mustWin: 2 }[k] || 0;
    if (last !== undefined && ctx.day - last < cooldown) { usedKinds[k] = 99; continue; }
    const e = T[k](s, rng, ctx);
    usedKinds[k] = (usedKinds[k] || 0) + 1;
    if (e) s.tickerLast[k] = ctx.day;
    if (!e) continue;
    const sig = k + ':' + e.who.slice().sort().join(',');
    if (seen.has(sig) || seen.has(e.summary)) continue;
    seen.add(sig); seen.add(e.summary);
    e.hour = eventEnd !== null ? rng.float(eventEnd + 0.15, 28.3) : rng.float(10.5, 28.3);
    out.push(e); made++;
  }
  return { entries: out, eventEnd, cuts };
}
