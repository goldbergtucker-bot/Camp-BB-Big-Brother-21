// Competition play-by-play for episodes. Everything here is read from the stored competition
// result (ranking, times, scores, drop order, trivia rounds, deals) — the broadcast describes the
// competition that was actually simulated, it never decides a different winner.
import { listNames } from '../core/util.js';
import { getRel } from '../social/relationships.js';
import { bond } from '../social/bonds.js';
import { styleOf } from './phrases.js';

const n = (s, id) => s.cast[id]?.nickname || '?';

// Competition-specific color: what a good run and a bad run look like in this game.
const FLAVOR = {
  hit_the_road: { good: ['picks the right trail at the first fork', 'ignores the "Camp Bee Bee" sign and keeps running', 'finds the creek and follows it straight to the lights of camp'], bad: ['walks a full lap around "Camp B-Ball" before realizing it is a decoy', 'loses a shoe in the mud and has to double back', 'follows the wrong lantern for ten minutes'] },
  color_wars: { good: ['locks their legs around the log and barely moves', 'talks their partner through the first drenching'], bad: ['slips when the log starts to rock', 'loses their grip when the paint starts pouring'] },
  this_stinks: { good: ['matches the rotten-egg pair on the first sniff', 'works the cans in order and never repeats one'], bad: ['gags so hard they have to step away from the cans', 'mixes up the fish smell and the garbage smell twice'] },
  food_fight: { good: ['stacks the high-value items in the middle of the tray', 'catches a whole pie without breaking it'], bad: ['tilts the tray and loses half their haul', 'gets hit in the face with a falling ham'] },
  for_goodness_snakes: { good: ['spots the matching pattern almost immediately', 'stays calm with a snake draped over the board'], bad: ['freezes every time something moves', 'matches two patterns that turn out to be different'] },
  froggy_style: { good: ['builds a slow, steady tower', 'figures out the frogs stack better on their sides'], bad: ['watches the tower topple at the last frog', 'gets soaked by the timer bucket and loses focus'] },
  power_shot: { good: ['lands an arrow in the bullseye', 'adjusts after the first shot and starts grouping arrows'], bad: ['sends an arrow into the hay bales', 'overthinks the wind and misses the target entirely'] },
  madagascar_mayhem: { good: ['digs out every rebus piece and solves it in one go', 'ignores the cockroaches completely'], bad: ['screams and drops a piece back into the bin', 'gets the right pieces but solves the rebus wrong'] },
  haunting_kaitlyn: { good: ['finds the head piece hidden in the woodpile', 'assembles the body in one try'], bad: ['tears the campsite apart looking for the last arm', 'puts the legs on backwards'] },
  path_to_redemption: { good: ['sinks two balls in a row', 'finds the angle on the tilting platform'], bad: ['watches ball after ball roll off the edge', 'tilts too hard and misses everything'] },
  patch_perfect: { good: ['buzzes in first and knocks out a rival', 'knows exactly which day every patch is from'], bad: ['buzzes in early and guesses wrong', 'blanks on a patch they were there for'] },
  take_it_off: { good: ['strips layers with one hand and never loosens the other', 'smiles through the freezing water'], bad: ['shivers so hard their grip slips', 'gets tangled in a sweatshirt'] },
  pose_in_ivy: { good: ['wraps the rope around their wrist and settles in', 'jokes with the others to pass the time'], bad: ['feels their arms burning after the second soaking', 'swings into the vines and loses their footing'] },
  counting_sheep: { good: ['does the math in their head and herds exactly the right sheep', 'hits the target sum on the first try'], bad: ['adds wrong and has to start over', 'loses a sheep halfway across the farm'] },
  camp_expo: { good: ['memorized the details everyone else ignored', 'answers instantly every round'], bad: ['second-guesses a correct answer and flips it', 'misremembers how many items were on the shelf'] },
  tossed_in_space: { good: ['launches straight onto the prize they wanted', 'nails the Veto square'], bad: ['launches into empty space', 'hits a punishment square'] },
  time_me_a_river: { good: ['counts in their head and stops almost exactly on time', 'stays perfectly calm in the canoe'], bad: ['panics and stops way too early', 'loses count when the canoe drifts'] },
  eggscape_coop: { good: ['finds the fastest path through the chicken wire', 'gets the eggs moving in a steady rhythm'], bad: ['drops eggs at the last turn', 'gets stuck in the wire maze'] },
  otev_pigeon: { good: ['gets up the slide in one try', 'remembers the competition order perfectly'], bad: ['slides back down the slippery slide again and again', 'spells out the names in the wrong order'] },
  aug_toberfest: { good: ['lands ball after ball in the steins', 'finds the right speed on the table'], bad: ['sends the ball off the end of the table', 'spills the first stein and never recovers'] },
  coral_grief: { good: ['balances the coral with a steady hand', 'builds the structure in one clean pass'], bad: ['drops a sea creature and has to restart', 'rushes and knocks the whole structure over'] },
  prank_shot: { good: ['rolls the ball into the top zone', 'figures out the plank and stays consistent'], bad: ['watches the ball drop off the plank', 'rolls too hard and overshoots'] },
  free_the_zing: { good: ['knocks out cameras in rapid fire', 'clears the last camera first'], bad: ['wastes balls on cameras that are already down', 'can\'t hit the top-row cameras'] },
  hold_on_fright: { good: ['finds a comfortable grip and settles in', 'laughs through the slime'], bad: ['loses footing when the wind hits', 'gets startled by a scare and slips'] },
  hide_go_veto: { good: ['hides a life preserver nobody can find', 'finds everyone else\'s hiding spots fast'], bad: ['hides theirs in an obvious place', 'searches the same corner three times'] },
  on_thin_ice: { good: ['assembles the rink pieces in one go', 'scores the puck on the first shot'], bad: ['puts a puzzle piece in the wrong spot', 'misses the goal again and again'] },
  what_the_bleep: { good: ['remembers exactly who said what', 'answers every question with total confidence'], bad: ['mixes up which week something happened', 'second-guesses a correct answer'] },
  bbflix_chill: { good: ['decodes the fake movie titles in seconds', 'catches a reference to their own showmance'], bad: ['misses an obvious pun about themselves', 'overthinks a title and guesses wrong'] },
  bb_comics: { good: ['remembers every comic panel', 'answers every question with time to spare'], bad: ['loses track of the panels on the zip line', 'misreads a question'] },
  crash_and_turn: { good: ['finds a rhythm on the spinning pedestal', 'dodges every obstacle'], bad: ['gets knocked off balance by an obstacle', 'gets dizzy and wobbles'] },
  change_of_scenery: { good: ['spots the changes everyone else missed', 'notices the pictures were swapped'], bad: ['misses a changed item in their own room', 'guesses on the last item'] },
  win_and_youre_in: { good: ['matches statements to houseguests quickly', 'recognizes their own quotes immediately'], bad: ['mixes up two houseguests\' quotes', 'runs out of time'] },
  raiders_relics: { good: ['flies through the obstacle course', 'solves the 3D puzzle on the first try'], bad: ['drops coins on the course', 'gets stuck on the 3D puzzle'] },
  foggy_memory: { good: ['places the photos on the right day', 'remembers exactly when each event happened'], bad: ['mixes up the days', 'puts a photo in the wrong week'] },
  jury_is_out: { good: ['spots the false statement immediately', 'reads the jurors perfectly'], bad: ['trusts a statement that turns out to be false'] },
};
const GENERIC = { good: ['has a strong, steady run', 'makes it look easy'], bad: ['makes an early mistake and can\'t recover', 'struggles from the start'] };

// Short in-character competition reactions.
const WIN = {
  blunt: ['Let\'s go. That\'s mine.', 'Told you.'], sarcastic: ['Wow. I guess I\'m athletic now.', 'Nobody saw that coming. Including me.'], bubbly: ['OH MY GOSH! I did it!', 'No way! NO WAY!'],
  hesitant: ['Wait — did I actually win?', 'I... won? Okay. Wow.'], awkward: ['Oh. Oh no, everyone is looking at me.', 'I won? I didn\'t prepare a face for this.'], analytical: ['That went exactly to plan.', 'I studied for this. It paid off.'],
  warm: ['Thank you, Jesus! Thank you!', 'Y\'all, I needed that one.'], cocky: ['Was there ever any doubt?', 'Too easy.'], goofy: ['Champion of the WORLD!', 'Somebody get me a cape!'],
  smooth: ['Good game, everybody. Really.', 'Appreciate y\'all. Good game.'], dramatic: ['I am SCREAMING!', 'This is the best day of my LIFE!'], chill: ['Nice. Cool. Okay.', 'Not bad, not bad.'],
  passiveAggressive: ['Guess I\'m not so useless after all.', 'Funny how that works.'],
};
const LOSE = {
  blunt: ['That sucked.', 'I blew it.'], sarcastic: ['Great. Love that for me.', 'Nailed it. Not.'], bubbly: ['Ugh! I was SO close!', 'Next time!'], hesitant: ['I knew I\'d mess that up.', 'Sorry, guys.'],
  awkward: ['I don\'t want to talk about it.', 'Well. That happened.'], analytical: ['My strategy was wrong.', 'I misjudged the timing.'], warm: ['Lord, I tried.', 'Bless it. I tried.'],
  cocky: ['That comp was rigged.', 'I\'ll get the next one.'], goofy: ['In my defense, I\'m bad at things.', 'I fell like a sack of potatoes.'], smooth: ['Congrats. Seriously.', 'You earned it.'],
  dramatic: ['I want to CRY.', 'Why does this always happen to me?'], chill: ['Eh. It happens.', 'Whatever. Next one.'], passiveAggressive: ['Sure. Great. Congrats.', 'Must be nice.'],
};
const react = (s, rng, id, bank) => ({ sp: id, t: rng.pick(bank[styleOf(s.cast[id])] || bank.chill) });

function runOrder(rng, ids) { return rng.shuffle(ids.slice()); }

// What the winning means, from inside the house: who exhales, who panics.
function onlookers(s, rng, winner, players, kind) {
  const out = [];
  const others = Object.keys(s.hg).filter(x => s.hg[x].status === 'active' && x !== winner);
  const friend = others.filter(x => getRel(s, x, winner).aff > 35 || bond(s, x, winner).strategic > 30).sort((a, b) => getRel(s, b, winner).aff - getRel(s, a, winner).aff)[0];
  const worried = others.filter(x => x !== friend && (getRel(s, winner, x).aff < -15 || (s.memory[winner].grudges[x] || 0) > 25)).sort((a, b) => getRel(s, winner, a).aff - getRel(s, winner, b).aff)[0];
  if (kind === 'hoh' || kind === 'finalhoh') {
    if (friend) out.push(`${n(s, friend)} is the first one to hug ${n(s, winner)}. For ${n(s, friend)}, this week just got a lot safer.`);
    if (worried) out.push(`${n(s, worried)} claps along with everyone else, but the smile doesn't reach ${({ M: 'his', F: 'her' })[s.cast[worried].gender] || 'their'} eyes. ${n(s, worried)} knows exactly where ${({ M: 'he', F: 'she' })[s.cast[worried].gender] || 'they'} ${s.cast[worried].gender === 'NB' ? 'stand' : 'stands'} with ${n(s, winner)}.`);
  } else if (kind === 'pov') {
    if (friend) out.push(`${n(s, friend)} pumps a fist — a Veto in friendly hands means options.`);
    if (worried) out.push(`${n(s, worried)} goes quiet. A Veto in ${n(s, winner)}'s hands could put ${n(s, worried)} on the block.`);
  }
  return out;
}

// part: 'full' | 'start' | 'finish' (endurance competitions split across the live show and Sunday)
export function compScene(s, rng, page, opts = {}) {
  const d = page.data, r = d.result;
  const comp = s.config.competitions[d.comp];
  if (!comp || !r) return [];
  const part = opts.part || 'full';
  const fl = FLAVOR[d.comp] || GENERIC;
  const paras = [];
  const lines = [];
  const players = r.players || r.ranking;
  const kind = comp.kind;
  const prize = kind === 'hoh' ? 'Head of Household' : kind === 'pov' ? 'the Golden Power of Veto' : kind === 'finalhoh' ? (d.heading || 'Final Head of Household') : kind === 'whacktivity' ? `the ${comp.power ? comp.power.charAt(0).toUpperCase() + comp.power.slice(1) : ''} Power` : kind === 'luxury' ? (d.prize || 'the prize') : kind === 'comeback' ? 'a return to the game' : kind === 'banishment' ? 'a place back in the house' : 'the win';
  const title = (d.heading || comp.kind) + `: ${comp.name}`;

  if (part !== 'finish') {
    paras.push(comp.description);
    if (opts.stakes?.length) paras.push(...opts.stakes);
    if (d.ineligible?.length) paras.push(`${listNames(d.ineligible.map(x => n(s, x)))} ${d.ineligible.length > 1 ? 'are' : 'is'} not eligible to play.`);
    paras.push(`${players.length} ${players.length === 1 ? 'player' : 'players'} compete${kind === 'pov' ? '' : ''}: ${listNames(players.map(x => n(s, x)))}.`);
  }

  const fmt = r.format;
  if (fmt === 'score' || fmt === 'race') {
    const rows = Object.fromEntries(r.rows.map(x => [x.id, x.display]));
    const rank = id => r.ranking.indexOf(id);
    const order = fmt === 'race' ? r.ranking.slice() : runOrder(rng, r.ranking);
    let best = null;
    const featured = order.length <= 12 ? order : order.filter(id => rank(id) < 3 || rank(id) >= order.length - 2 || rng.chance(0.3));
    for (const id of order) {
      if (!featured.includes(id)) continue;
      const rk = rank(id), total = order.length;
      const good = rk < Math.ceil(total / 3), bad = rk >= total - Math.max(1, Math.floor(total / 3));
      let t = '';
      if (fmt === 'race') t = `${n(s, id)} ${good ? rng.pick(fl.good) : bad ? rng.pick(fl.bad) : rng.pick([...fl.good, ...fl.bad])}${rk === 0 ? ` and is the first one back — ${rows[id]}.` : rk === total - 1 ? `. ${rows[id]} — last.` : `, and makes it back in ${rows[id]}.`}`;
      else {
        const leads = best === null || rk < rank(best);
        t = `${n(s, id)} ${good ? rng.pick(fl.good) : bad ? rng.pick(fl.bad) : rng.pick([...fl.good, ...fl.bad])} — ${rows[id]}.${leads ? (best === null ? ' That sets the score to beat.' : ` That's a new leader, knocking ${n(s, best)} out of first.`) : ''}`;
        if (leads) best = id;
      }
      paras.push(t);
    }
    const unseen = order.filter(x => !featured.includes(x));
    if (unseen.length) paras.push(`${listNames(unseen.map(x => n(s, x)))} ${unseen.length > 1 ? 'post middle-of-the-pack results' : 'posts a middle-of-the-pack result'}.`);
    if (d.comp === 'hit_the_road') paras.push(`One by one, the campers stumble back through the gate. ${n(s, r.ranking[r.ranking.length - 1])} is still somewhere in the woods.`);
  } else if (fmt === 'endurance') {
    const drops = r.ranking.slice().reverse();      // first drop first
    const rows = Object.fromEntries(r.rows.map(x => [x.id, x.display]));
    const half = Math.max(1, Math.floor((drops.length - 1) / 2));
    const startIdx = part === 'finish' ? half : 0;
    const endIdx = part === 'start' ? half : drops.length - 1;
    if (part === 'finish') paras.push(`When we left the backyard on the live show, ${drops.length - half} were still hanging on.`);
    for (let i = startIdx; i < endIdx; i++) {
      const id = drops[i];
      paras.push(`${rows[id]}: ${n(s, id)} ${rng.pick(fl.bad)} and is out.${i === 0 ? ' First one down.' : ''}`);
      if (i === startIdx + 1 && rng.chance(0.6)) paras.push(rng.pick([`Big Brother turns up the elements. Everyone left is soaked and shaking.`, `The sun goes down, and the competition settles into a long, quiet grind.`, `${n(s, drops[drops.length - 1])} ${rng.pick(fl.good)}.`]));
    }
    if (part === 'start') paras.push(`${drops.length - half} campers are still hanging on as the live show goes off the air.`);
    else {
      const deal = r.notes?.find(x => x.type === 'deal');
      if (deal) {
        paras.push(`It comes down to ${n(s, deal.winner)} and ${n(s, deal.dropper)}. They start talking.`);
        lines.push({ sp: deal.dropper, t: `If I drop, am I safe? Swear on it.` }, { sp: deal.winner, t: `You're safe. You have my word.` });
        paras.push(`${n(s, deal.dropper)} lets go — and hands ${n(s, deal.winner)} ${prize}.`);
      } else if (drops.length >= 2) paras.push(`${rows[drops[drops.length - 2]]}: ${n(s, drops[drops.length - 2])} finally can't hold on any longer.`);
    }
  } else if (fmt === 'pairs-endurance') {
    paras.push(`Camp Director ${n(s, d.result.pairsChosenBy || '')} picks the pairs: ${r.pairResults.map(p => p.pair.map(x => n(s, x)).join(' & ')).join('; ')}.`);
    const order = r.pairResults.slice().reverse();
    for (const p of order.slice(0, -1)) paras.push(`${p.display}. ${p.pair.map(x => n(s, x)).join(' and ')} are out.`);
    const last = r.pairResults[0];
    paras.push(`${last.pair.map(x => n(s, x)).join(' and ')} are the last pair standing. Now they have to decide which one of them becomes Head of Household.`);
    const pd = r.pairDecision;
    if (pd) lines.push({ sp: pd.partner, t: getRel(s, pd.partner, pd.winner).aff > 25 ? `Take it. I trust you. Just keep me safe.` : `Fine. Take it. But you owe me.` }, { sp: pd.winner, t: `I won't forget this.` });
  } else if (fmt === 'trivia') {
    const scored = s.config.competitions[d.comp].scored;
    const rounds = r.rounds || [];
    if (scored) {
      rounds.slice(0, 5).forEach((rd, i) => paras.push(`Question ${i + 1}: "${rd.q.text.replace(/^Which statement is false\? /, '')}" — ${rd.q.answer}. ${rd.wrong.length ? `${listNames(rd.wrong.map(x => n(s, x)))} ${rd.wrong.length > 1 ? 'miss it' : 'misses it'}.` : 'Everyone gets it right.'}`));
      if (rounds.length > 5) paras.push(`${rounds.length - 5} more questions follow.`);
      paras.push(`Final scores: ${r.rows.map(x => `${n(s, x.id)} ${x.display}`).join('; ')}.`);
    } else {
      rounds.forEach((rd, i) => {
        if (i > 6) return;
        if (rd.everyoneWrong) paras.push(`Round ${i + 1}: "${rd.q.text}" Everybody gets it wrong, so everybody stays in.`);
        else paras.push(`Round ${i + 1}: "${rd.q.text}" The answer is ${rd.q.answer}. ${rd.wrong.length ? `${listNames(rd.wrong.map(x => n(s, x)))} ${rd.wrong.length > 1 ? 'are' : 'is'} out.` : 'Nobody is eliminated.'}`);
      });
      const tb = r.notes?.find(x => x.type === 'tiebreaker');
      if (tb) paras.push(`${listNames(tb.ids.map(x => n(s, x)))} survive every question, so it goes to a tiebreaker — closest guess wins.`);
    }
  }

  if (part !== 'start') {
    const w = r.winner;
    if (d.comeback) paras.push(`${n(s, w)} wins and re-enters the game! ${listNames(d.comeback.losers.map(x => n(s, x)))} ${d.comeback.losers.length > 1 ? 'are' : 'is'} out for good.`);
    else if (kind === 'banishment') paras.push(`${n(s, d.loser)} is the last camper out of the woods.`);
    else if (kind === 'fieldtrip') { /* outcome narrated by the caller */ }
    else paras.push(d.advance || `${n(s, w)} wins ${prize}!`);
    if (kind !== 'banishment' && kind !== 'fieldtrip') {
      lines.push(react(s, rng, w, WIN));
      const loser = r.ranking.length > 1 ? r.ranking[1] : null;
      if (loser && loser !== w) lines.push(react(s, rng, loser, LOSE));
      for (const o of onlookers(s, rng, w, players, kind)) paras.push(o);
    }
  }
  return [{ k: 'event', title, paras, lines }];
}
