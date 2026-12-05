// Weekly TV episodes, edited from what actually happened: the week's game pages, the highest-
// drama Live Feed scenes, and the Diary Room sessions recorded at the time. Nothing is invented
// for TV — the editor only selects, orders and narrates real events.
import { makeRng } from '../core/rng.js';
import { listNames } from '../core/util.js';
import { say } from './voice.js';
import { getRel } from '../social/relationships.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const N = (s, id) => s.cast[id]?.name || '?';

function topScenes(feeds, fromDay, toDay, k, used) {
  const pool = [];
  for (const f of feeds) if (f.day >= fromDay && f.day <= toDay) f.entries.forEach((e, i) => { if (!used.has(e)) pool.push({ e, day: f.day, i }); });
  pool.sort((a, b) => b.e.drama - a.e.drama);
  const picked = [];
  const seenTypes = {};
  for (const x of pool) {
    if (picked.length >= k) break;
    if ((seenTypes[x.e.type] || 0) >= 2) continue;
    seenTypes[x.e.type] = (seenTypes[x.e.type] || 0) + 1;
    picked.push(x); used.add(x.e);
  }
  picked.sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
  return picked.map(x => ({ k: 'scene', day: x.day, time: x.e.time, summary: x.e.summary, lines: x.e.lines, ref: { day: x.day, i: x.i }, key: x.day + x.e.hour / 30 }));
}

function drs(s, diaries, fromDay, toDay, used, max = 4) {
  return diaries.filter(d => d.day >= fromDay && d.day <= toDay && !used.has(d)).slice(0, max).map((d, i) => { used.add(d); return { k: 'dr', id: d.id, lines: d.lines, ref: s.diaries.indexOf(d), key: d.day + 0.41 + i * 0.001 }; });
}

function pageSegments(s, rng, pg) {
  const d = pg.data, comp = id => s.config.competitions[id];
  const segs = [];
  const say1 = (id, t, o) => say(s, rng, id, t, o || {});
  switch (pg.type) {
    case 'campDirector': segs.push({ k: 'narration', text: `Sixteen strangers move into Camp BB — and within an hour, they have to elect a Camp Director. With ${d.tally[d.director]} votes, ${N(s, d.director)} wins the job, and the safety and power that come with it.` }); break;
    case 'banishment': segs.push({ k: 'narration', text: `${n(s, d.director)}'s first act as Camp Director: banishing ${listNames(d.banished.map(x => n(s, x)))}. Dropped in a dark forest, they race to find their way back to camp. ${N(s, d.loser)} is the last one out of the woods and is sent to Camp Comeback.` }); break;
    case 'competition': {
      const c = comp(d.comp);
      const r = d.result;
      let txt = `${d.heading}: "${c.name}." ${c.description} `;
      if (r.format === 'endurance') txt += `${n(s, r.ranking[r.ranking.length - 1])} is the first to fall. `;
      if (r.notes?.some(x => x.type === 'deal')) { const dl = r.notes.find(x => x.type === 'deal'); txt += `At the end, ${n(s, dl.dropper)} makes a deal and steps down for ${n(s, dl.winner)}. `; }
      txt += d.advance || `${N(s, r.winner)} wins${d.heading === 'Head of Household' ? ' Head of Household' : d.heading === 'Power of Veto' ? ' the Golden Power of Veto' : ''}!`;
      segs.push({ k: 'event', title: d.heading, text: txt }); break;
    }
    case 'whacktivitySignup': segs.push({ k: 'narration', text: `Big Brother unleashes the Whacktivities: three weeks, three secret powers, five players each. The houseguests sign up for Nightmare, Chaos or Panic — and those who pick a later week have to survive to play.` }); break;
    case 'whacktivity': if (!d.unclaimed) segs.push({ k: 'event', title: 'Whacktivity', text: `${listNames(d.players.map(x => n(s, x)))} play "${comp(d.comp).name}" for the ${d.cat} Power. ${N(s, d.winner)} wins — and the power is awarded in secret.` }); break;
    case 'haveNots': segs.push({ k: 'narration', text: `${n(s, d.hoh)} names the Have-Nots: ${listNames(d.picks.map(x => n(s, x)))}. Slop, cold showers, and the old Camp Comeback room.` }); break;
    case 'nominations': {
      const hoh = d.hoh;
      const noms = d.nominees.filter(x => d.nominatedBy[x] === 'hoh');
      const lines = [{ sp: hoh, t: `This is the nomination ceremony. It is my responsibility as Head of Household to nominate ${noms.length === 1 ? 'one houseguest' : 'two houseguests'} for eviction.` }];
      const speeches = rng.shuffle([x => `${n(s, x)}, you and I have never really connected, and I have to play for my own game.`, x => `${n(s, x)}, I think you'd do the same thing to me. Nothing personal.`, x => `${n(s, x)}, I just don't know where I stand with you.`, x => `${n(s, x)}, you're a strong player, and I have to protect myself.`]);
      noms.forEach((x, i) => lines.push({ sp: hoh, t: say1(hoh, getRel(s, hoh, x).aff > 30 ? `${n(s, x)}, this is the hardest thing I've had to do in here. It's a game move, not a personal one.` : speeches[i](x)) }));
      if (d.prankster) lines.push({ sp: null, t: `America's Prankster has secretly nominated ${N(s, d.nominees.find(x => d.nominatedBy[x] === 'prankster'))}.` });
      lines.push({ sp: null, t: `${listNames(d.nominees.map(x => N(s, x)))} ${d.nominees.length > 1 ? 'are' : 'is'} on the block.` });
      segs.push({ k: 'event', title: 'Nomination Ceremony', lines }); break;
    }
    case 'nightmare': segs.push({ k: 'event', title: 'The Nightmare Power', text: `Alarms in the middle of the night: ${N(s, d.holder)} has used the Nightmare Power. ${listNames(d.voided.map(x => n(s, x)))} come off the block, and ${n(s, d.hoh)} is forced to nominate ${listNames(d.newNominees.map(x => n(s, x)))} on the spot.` }); break;
    case 'vetoSelections': segs.push({ k: 'narration', text: d.everyone ? 'Everyone left in the house will play for the Veto.' : `Veto players are drawn: ${d.draws.map(x => `${n(s, x.drawer)} picks ${n(s, x.drawn)}`).join(', ')}.${d.chaos ? ` Then ${N(s, d.chaos.holder)} reveals the Chaos Power and forces a redraw!` : ''}` }); break;
    case 'vetoCeremony': {
      const h = d.holder;
      const lines = [{ sp: h, t: `I have decided ${d.decision.use ? `to use the Power of Veto on ${d.decision.on === h ? 'myself' : n(s, d.decision.on)}` : 'not to use the Power of Veto'}.` }];
      if (d.panic) lines.unshift({ sp: null, t: `Before the meeting, ${n(s, d.panic.holder)} secretly activates the Panic Power. The Veto is now the Diamond Power of Veto.` });
      if (d.replacement) lines.push({ sp: d.chooser, t: d.chooserRole === 'prankster' ? `(America's Prankster names ${n(s, d.replacement)} as the replacement.)` : `${n(s, d.replacement)}, I'm naming you as the replacement nominee.` });
      if (d.noReplacement) lines.push({ sp: null, t: `As the Field Trip nominee, there is no replacement.` });
      segs.push({ k: 'event', title: 'Veto Meeting', lines }); break;
    }
    case 'fieldTrip': segs.push({ k: 'event', title: "America's Field Trip", text: `America sends ${listNames(d.chosen.map(x => n(s, x)))} on a field trip to "${comp(d.comp).name}". ${N(s, d.immune)} wins immunity, ${N(s, d.punished)} gets the chicken costume, and ${N(s, d.third)} becomes the third nominee.` }); break;
    case 'prankster': segs.push({ k: 'event', title: "America's Prankster", text: `It's Prank Week. America has secretly chosen ${N(s, d.prankster)} as America's Prankster — and the house has no idea.` }); break;
    case 'evictionVoting': {
      const lines = d.voterOrder.map(v => ({ sp: v, t: `I vote to evict ${n(s, d.votes[v])}.` }));
      if (d.tie) lines.push({ sp: d.hoh, t: `I vote to evict ${n(s, d.tieVote)}.` });
      segs.push({ k: 'event', title: 'The Live Vote', lines }); break;
    }
    case 'eviction': {
      const ev = d.evicted;
      const grudgeTarget = Object.entries(s.memory[ev].grudges).sort((a, b) => b[1] - a[1])[0];
      const exit = grudgeTarget && grudgeTarget[1] > 35 && s.hg[grudgeTarget[0]]?.status === 'active'
        ? say1(ev, `${n(s, grudgeTarget[0])}, I hope you're happy. The rest of you — I love you. Win this.`, { mood: 'angry' })
        : say1(ev, rng.pick([`I love you guys. Somebody win this for me.`, `No regrets. I played hard. Love you all.`, `Bye, Camp BB! Keep it real in there.`]));
      segs.push({ k: 'host', text: `By a vote of ${d.vote.replace(' Vote', '')}, ${N(s, ev)}, you have been evicted from the Big Brother house.${d.fate === 'comeback' ? ' But this isn\'t goodbye — head upstairs to Camp Comeback.' : d.fate === 'jury' ? ' You will be a member of the jury.' : ''}` });
      segs.push({ k: 'scene', time: 'Live', summary: `${n(s, ev)} says goodbye.`, lines: [{ sp: ev, t: exit }] });
      break;
    }
    case 'finalEviction': segs.push({ k: 'event', title: 'Final Eviction', lines: [{ sp: d.hoh, t: `This was the hardest decision I've made all summer. I vote to evict ${n(s, d.evicted)}.` }] }); break;
    case 'juryVote': segs.push({ k: 'event', title: 'The Jury Votes', lines: [...d.order.map(j => ({ sp: j, t: `I vote for ${n(s, d.votes[j])} to win Big Brother.` })), { sp: null, t: `By a vote of ${d.tally[d.winner]}-${d.tally[d.runnerUp]}, ${N(s, d.winner)} wins!` }] }); break;
    case 'afh': segs.push({ k: 'host', text: `America's Favorite Houseguest is... ${N(s, d.winner)}!` }); break;
    default: break;
  }
  return segs;
}

export function buildWeekEpisodes(s, week, force = false) {
  if (!week || (s.episodes[week] && !force)) return;
  const cfg = s.config.weeks[week - 1];
  if (!cfg) return;
  const rng = makeRng(((s.seed >>> 0) ^ Math.imul(week, 2654435761)) >>> 0);
  const pages = s.pages.filter(p => p.week === week);
  if (!pages.length) return;
  const feeds = s.feeds.filter(f => f.week === week);
  const diaries = s.diaries.filter(d => d.week === week);
  const usedScenes = new Set(), usedDr = new Set();
  const prevWeek = s.config.weeks[week - 2];
  const prevEv = s.pages.filter(p => p.week === week - 1 && p.type === 'eviction').pop();
  const prevHoh = s.pages.filter(p => p.week === week - 1 && p.title === 'HoH Competition').pop();
  const recap = prevEv ? `Previously on Big Brother: ${prevHoh ? `${n(s, prevHoh.data.result.winner)} won Head of Household` : 'the house was turned upside down'}, and by a vote of ${prevEv.data.vote.replace(' Vote', '')}, ${n(s, prevEv.data.evicted)} was evicted.` : 'Previously on Big Brother...';
  const startDay = cfg.startDay, endDay = cfg.endDay;
  const make = (title, pgs, from, to, intro, sceneCount = 4) => {
    const segs = [{ k: 'narration', text: intro }];
    const fromD = from, toD = to;
    const sc = topScenes(feeds, fromD, toD, sceneCount, usedScenes);
    const dr = drs(s, diaries, fromD, toD, usedDr, 5);
    // interleave: scenes, then game events with DRs between
    const evs = pgs.flatMap((p, pi) => pageSegments(s, rng, p).map((g, gi) => ({ ...g, key: p.day + 0.40 + pi * 0.0001 + gi * 0.00001 })));
    // Everything airs in the order it happened.
    const body = [...sc, ...evs, ...dr].sort((a, b) => a.key - b.key);
    return { week, title, segments: [...segs, ...body] };
  };
  const eps = [];
  if (cfg.finale) {
    eps.push(make('Season Finale', pages, startDay, endDay, `Tonight, one houseguest walks away with $500,000. The jury has been sequestered all summer. Now they decide.`, 2));
  } else if (cfg.finalHoh) {
    eps.push(make('The Final Head of Household', pages, startDay, endDay, `${recap} Three houseguests remain. The final Head of Household competition begins.`, 4));
  } else if (cfg.doubleEviction) {
    eps.push(make('Live Double Eviction', pages, startDay, endDay, `It's a double eviction! An entire week of Big Brother — HOH, nominations, Veto and eviction — in one live hour.`, 1));
  } else {
    const iNom = pages.findIndex(p => p.type === 'nominations');
    const iVC = pages.findIndex(p => p.type === 'vetoCeremony');
    const dNom = pages[iNom]?.day ?? startDay, dVC = pages[iVC]?.day ?? endDay;
    const nightmareIdx = pages.findIndex(p => p.type === 'nightmare');
    const aEnd = Math.max(iNom, nightmareIdx);
    const intro1 = week === 1 ? `Welcome to Camp BB! Sixteen new houseguests, one summer camp, and a twist on the very first night.` : `${recap} Tonight: a new Head of Household, and nominations.`;
    eps.push(make(week === 1 ? 'Premiere: Welcome to Camp BB' : `${cfg.label}: HoH & Nominations`, pages.slice(0, aEnd + 1), startDay, dNom, intro1, 4));
    eps.push(make(`${cfg.label}: Power of Veto`, pages.slice(aEnd + 1, iVC + 1), dNom + 1, dVC, `The Power of Veto is up for grabs, and the house is scrambling.`, 4));
    eps.push(make(`${cfg.label}: Live Eviction`, pages.slice(iVC + 1), dVC + 1, endDay, `Welcome back to a live eviction night. The nominees have spent the week campaigning — and tonight, someone leaves.`, 4));
  }
  s.episodes[week] = eps;
}
