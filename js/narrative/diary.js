// Diary Room sessions. Recorded at the moment they happen, from the houseguest's OWN state:
// their mood, read of the house, who they trust (and what KIND of bond it is), who they distrust
// and why, what worries them, their strategy and next move — using only facts they actually know.
// A houseguest being secretly backdoored doesn't know it, and their session shows that.
import { activeIds, rankTargets, protectOf, reasonFor } from '../game/minds.js';
import { getRel } from '../social/relationships.js';
import { believesTargeted, knows, factFor } from '../social/knowledge.js';
import { alliancesOf } from '../social/alliances.js';
import { bond, classify } from '../social/bonds.js';
import { openConflicts } from '../social/conflicts.js';
import { styleOf } from './phrases.js';

const n = (s, id) => s.cast[id].nickname;
const listNames = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const INTEREST_WORD = { chess: 'chess', cards: 'card games', boardGames: 'board games', pool: 'pool', wordGames: 'word games', trivia: 'trivia', cooking: 'cooking', baking: 'baking', workout: 'working out', yoga: 'yoga', swimming: 'swimming', sunbathing: 'laying out', singing: 'singing', dancing: 'dancing', crafts: 'crafts', storytelling: 'telling stories', pranks: 'pranks', basketball: 'basketball', makeovers: 'makeovers', napping: 'naps' };
const firstPersonGoal = (w) => w;
const ws = (s) => s.weekState || {};
// Pick a line this houseguest hasn't used in their recent Diary Room sessions.
function fresh(s, rng, id, arr) {
  const key = 'dr:' + id;
  const recent = ((s.recentLines ||= {})[key] ||= []);
  // Compare templates, not names: "Kayla and I check in" and "Tessa and I check in" are the same line.
  const names = Object.values(s.cast).map(c => c.nickname).filter(Boolean).sort((a, b) => b.length - a.length);
  const tpl = (x) => names.reduce((acc, nm) => acc.split(nm).join('X'), x);
  const session = (s._drSession ||= new Set());
  const avail = arr.filter(x => !session.has(tpl(x)));
  if (!avail.length) return null;                       // never repeat a template inside one session
  const unused = avail.filter(x => !recent.includes(tpl(x)));
  const pick = unused.length ? rng.pick(unused) : avail.slice().sort((a, b) => recent.lastIndexOf(tpl(a)) - recent.lastIndexOf(tpl(b)))[0];
  session.add(tpl(pick));
  recent.push(tpl(pick)); if (recent.length > 30) recent.shift();
  return pick;
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const firstPerson = (r) => r.replace(/^sees /, 'I see ').replace(/^holds /, 'I hold ').replace(/^can't /, "I can't ").replace(/^doesn't /, "I don't ").replace(/^has /, 'I have ');

// Small style-specific color, so two people with the same situation still sound different.
const COLOR = {
  blunt: ["That's the truth.", "I'm not going to sugarcoat it.", 'Simple as that.'], sarcastic: ['Fantastic. Love that for me.', 'Truly a great week to be me.', 'Cool. Cool cool cool.'],
  bubbly: ['Like, I am obsessed.', 'Okay, I need to calm down.', 'Ahh!'], hesitant: ["I don't know if that makes sense.", "Maybe I'm wrong.", "I'm trying."],
  awkward: ['Is that a normal thing to say in here? Probably not.', 'I said that out loud. Okay.', 'Sorry. I ramble.'], analytical: ['That changes the math.', 'The numbers say I have to move now.', "It's all about positioning."],
  warm: ['Lord help me.', "I'm praying on it.", 'Bless them.'], cocky: ['Nobody in that house can beat me.', "They're all playing checkers.", "I'm built for this."],
  goofy: ['Big brain moves only.', 'Somebody give me a snack, I deserve it.', "That's my TED talk."], smooth: ["You stay calm and let people come to you.", "It's about relationships.", 'Everything is negotiable.'],
  dramatic: ['I am going to LOSE it.', 'This is the worst day of my LIFE. Okay, top five.', 'I am a mess.'], chill: ["Whatever happens, happens.", "I'm just vibing.", "It'll work out."],
  passiveAggressive: ["But sure, I'm the problem.", "Not that anyone asked me.", "It's fine. Everything's fine."],
};

function bondSentence(s, rng, id, x) {
  const k = classify(s, id, x).kind, X = n(s, x);
  const jokes = bond(s, id, x).jokes;
  switch (k) {
    case 'fun': return fresh(s, rng, id, [`${X} is my favorite person to just hang out with. We laugh all day${jokes.length ? ` — ${jokes[0]} is going to be in my head forever` : ''}. Honestly, half of it isn't even about the game.`, `${X} keeps me sane. We make fun of everybody, and I forget I'm on a game show.`, `I don't even talk game with ${X}. We just laugh. Which, honestly, might be a mistake.`]);
    case 'confidant': return fresh(s, rng, id, [`${X} is the person I tell everything to. Real stuff, not game stuff. ${X} knows things about my life nobody else in there knows.`, `When I'm falling apart, it's ${X} who finds me. I trust ${X} with my heart, not just my game.`, `${X} knows about my family, my fears, all of it. Telling ${X} things doesn't feel like a risk. That scares me a little.`]);
    case 'strategic': return fresh(s, rng, id, [`${X} and I have a deal, and so far ${X} has kept every single promise. That's rare in there.`, `I don't know if ${X} and I would be friends outside, but in this game? ${X} is my number one.`, `${X} and I don't hang out much. We don't have to. When it's time to vote, we vote together.`, `${X} has my back in the game, and I have ${X}'s. It's business, and it's the best business I have in here.`]);
    case 'romantic': return fresh(s, rng, id, [`${X}... I didn't come in here looking for this. But it's real. I know it paints a target on us, and I don't care.`, `I'm falling for ${X}, which is the dumbest thing I could do in this game. I'm doing it anyway.`]);
    case 'unrequited': return fresh(s, rng, id, [`I think I have feelings for ${X}. I can't tell if ${X} feels the same, and that's eating at me.`, `Every time ${X} laughs at something I say, I lose a whole night of sleep. It's embarrassing.`]);
    case 'wounded': return fresh(s, rng, id, [`I love ${X}. I do. But after what happened, I can't fully trust ${X} anymore, and that breaks my heart.`, `${X} and I made up — emotionally. Strategically? I'm watching ${X}.`]);
    default: return fresh(s, rng, id, [`${X} is probably the closest thing I have to an ally right now.`, `If I had to trust one person tonight, it would be ${X}. That's not saying much in this house.`, `${X} and I check in every day. It's not a deal yet, but it's something.`]);
  }
}

function distrustSentence(s, rng, id, x) {
  const X = n(s, x);
  const c = openConflicts(s).find(c0 => (c0.a === id && c0.b === x) || (c0.b === id && c0.a === x));
  if (c) {
    if (c.a === id) return fresh(s, rng, id, [`And ${X}? ${X} ${c.aSays.replace(/\bme\b/g, 'me').replace(/\bmy\b/g, 'my')}. I haven't forgotten. I won't.`, `${X} ${c.aSays}. You don't come back from that with me.`]);
    return fresh(s, rng, id, [`${X} is still mad at me about what happened on Day ${c.cause.day}. My side? ${cap(c.bSays)}. I'm not going to keep apologizing forever.`, `${X} hasn't let go of Day ${c.cause.day}. I get why. But ${c.bSays}.`]);
  }
  if (believesTargeted(s, id, x) > 0.5) return `I know ${X} wants me out. I heard it from someone I trust, and it lines up with everything I've seen.`;
  const g = s.memory[id].grudges[x] || 0;
  if (g > 30) return `${X}? I'm still angry about how ${X} ${(s.memory[id].log.filter(l => l.other === x && l.type === 'grudge').pop()?.reason || 'treated me').replace(/\bthem\b/g, 'me').replace(/\btheir\b/g, 'my')}.`;
  if ((ws(s).day || 99) < 10) return fresh(s, rng, id, [`I can't read ${X} yet, and that makes me nervous.`, `${X} is hard to figure out. Very friendly, very vague.`]);
  return fresh(s, rng, id, [`I don't trust ${X}. Every time I talk to ${X}, I walk away knowing less than I did before.`, `${X} tells everybody what they want to hear. I've noticed.`]);
}

// moment: 'hoh' | 'nominator' | 'nominated' | 'unawareTarget' | 'awareTarget' | 'vetoWin' | 'replacement' | 'evictedAlly' | 'finalist' | 'general'
export function diarySession(s, rng, id, moment, extra = {}) {
  const act = activeIds(s).filter(x => x !== id);
  const about = extra.about;
  const ws = s.weekState || {};
  const mood = s.memory[id].mood;
  const style = styleOf(s.cast[id]);
  const out = [];
  s._drSession = new Set();
  const add = (t) => { if (t && !/\bnull\b/.test(t)) out.push(t); };

  // 1) The moment itself
  switch (moment) {
    case 'hoh': add(fresh(s, rng, id, [`I am the Head of Household! This is my camp now.`, `HOH. I needed this so badly. My whole body is shaking.`, `Winning HOH feels unreal. And now I actually have to make decisions.`])); break;
    case 'nominator': {
      const plan = extra.plan;
      if (plan?.backdoor) add(`Here's the secret: neither of my nominees is my target. If the Veto gets used, ${n(s, plan.target)} goes up. It's a backdoor, and nobody can know.`);
      else if (plan) add(`${n(s, plan.target)} is my target this week. I ${firstPerson(reasonFor(s, id, plan.target)).replace(/^I /, '')}.`);
      const friend = (extra.nominees || []).find(x => getRel(s, id, x).aff > 30);
      if (friend) add(`Putting ${n(s, friend)} up hurt. ${bond(s, id, friend).intimacy > 30 ? `${n(s, friend)} has told me things I'll never repeat to anyone. And I just put ${n(s, friend)} on the block.` : `I hope ${n(s, friend)} understands it's a pawn move.`}`);
      break;
    }
    case 'nominated': {
      const hoh = extra.hoh;
      const betrayed = bond(s, id, hoh).strategic > 25 || getRel(s, id, hoh).aff > 30;
      add(betrayed ? `${n(s, hoh)} put me on the block. ${n(s, hoh)}, who I thought was with me. That's the part that hurts.` : s.cast[id].social.temperament < 45 ? `${n(s, hoh)} nominated me. Okay. Remember that, ${n(s, hoh)}. I will.` : `Getting nominated is a punch in the gut. I'm not giving up — I'm going to fight for this Veto.`);
      const partner = (extra.nominees || []).find(x => x !== id);
      if (partner) add(getRel(s, id, partner).aff > 40 ? `Sitting next to ${n(s, partner)} is the worst part. One of us is going home, and I care about that person.` : `If it comes down to me and ${n(s, partner)}, I have to make sure the house sees ${n(s, partner)} as the bigger problem.`);
      break;
    }
    case 'unawareTarget': add(fresh(s, rng, id, [`Honestly? I feel safe this week. I'm not on the block, and ${n(s, extra.by)} and I are good.`, `I'm not nominated, so I'm going to lay low and let this week play out.`, `This is a chill week for me. Nobody's thinking about me.`])); break;
    case 'awareTarget': add(`I know ${n(s, extra.by)} is planning to backdoor me. I heard it, and I'm not stupid. If I don't win this Veto, I'm in serious trouble.`); break;
    case 'vetoWin': add(extra.onBlock ? `I was on the block, and now I'm coming off. Watch me.` : fresh(s, rng, id, [`I won the Power of Veto, and suddenly everybody wants to be my best friend.`, `The Veto is around my neck, and nobody can take it off.`])); break;
    case 'replacement': add(fresh(s, rng, id, [`I did NOT see that coming. I thought I was safe.`, `I'm on the block, and I am so angry I can barely talk.`, `${n(s, extra.by)} looked me in the face and lied.`])); add(`Now I have to campaign like my life depends on it, because it does.`); break;
    case 'evictedAlly': add(`Losing ${n(s, extra.evicted)} broke my heart. ${bond(s, id, extra.evicted).intimacy > 30 ? `${n(s, extra.evicted)} was the person I told everything to.` : `${n(s, extra.evicted)} was my person in this house.`}`); break;
    case 'finalist': add(`I made it to the Final Two. Whatever happens tonight, I played this game my way.`); break;
    case 'firstImpressions': {
      const prof = s.profiles?.[id];
      const fav = act.slice().sort((a, b) => getRel(s, id, b).aff - getRel(s, id, a).aff)[0];
      const meh = act.slice().sort((a, b) => getRel(s, id, a).aff - getRel(s, id, b).aff)[0];
      const shared = fav && prof && s.profiles[fav] ? prof.interests.find(i => s.profiles[fav].interests.includes(i)) : null;
      add(fresh(s, rng, id, [`Walking through those doors was the craziest moment of my life.`, `I have watched this show since I was a kid, and I'm actually here.`, `Camp BB is so much better in person. I want to live in the hammock.`]));
      if (prof?.whyWin) add(`I'm here ${firstPersonGoal(prof.whyWin)}. That's what I'm playing for.`);
      if (fav) add(shared ? `${n(s, fav)} and I clicked right away — we're both obsessed with ${INTEREST_WORD[shared] || shared}. I think I found my first friend.` : `${n(s, fav)} is my favorite so far. Easy to talk to, no weird energy.`);
      if (meh && meh !== fav && getRel(s, id, meh).aff < 5) add(fresh(s, rng, id, [`${n(s, meh)}, on the other hand... we'll see. I can't get a read.`, `I already know ${n(s, meh)} and I are not going to be braiding each other's hair.`]));
      break;
    }
    case 'director': add(fresh(s, rng, id, [`I'm the Camp Director! Day one and I already have power. That's terrifying, honestly.`, `They voted me Camp Director. Which means everybody's going to remember what I do next.`])); add(`Now I have to send four people into the woods, and one of them isn't coming back. Whoever I pick is going to hate me.`); break;
    case 'banished': add(fresh(s, rng, id, [`${n(s, extra.by)} banished me. Day one. I haven't even unpacked.`, `So ${n(s, extra.by)} picked me. Fine. Now I have to run for my life in the woods.`])); add(extra.reason ? `${n(s, extra.by)} says it's because ${extra.reason}. Sure.` : `I don't know why ${n(s, extra.by)} picked me.`); break;
    case 'campaign': {
      const other = (ws.nominees || []).find(x => x !== id);
      add(extra.when === 'week' ? fresh(s, rng, id, [`The Veto meeting is over, and I'm still sitting in that chair.`, `So I'm stuck on the block. Now I have three days to save myself.`]) : fresh(s, rng, id, [`It's eviction day, and I've talked to everyone who would listen.`, `I've done everything I can. Now it's up to the house.`]));
      const friends = act.filter(x => !(ws.nominees || []).includes(x) && x !== ws.hoh && (getRel(s, x, id).aff > 25 || bond(s, id, x).strategic > 25));
      add(friends.length ? `I'm counting on ${listNames(friends.slice(0, 3).map(x => n(s, x)))}. If they're with me, I'm staying.` : `I honestly don't know if I have a single vote locked.`);
      if (other) add(getRel(s, id, other).aff > 30 ? `And if I go, I hope ${n(s, other)} wins this whole thing. I mean that.` : `If the house keeps ${n(s, other)} over me, they're making a huge mistake.`);
      break;
    }
    case 'journey': {
      const r = s.hg[id].record;
      const wins = r.hoh.length + r.pov.length;
      add(wins >= 3 ? fresh(s, rng, id, [`I won ${wins} competitions this summer. Every single one of them came when I needed it.`, `When my back was against the wall, I won. That's my game.`]) : fresh(s, rng, id, [`I didn't win a lot of competitions. I won people. That's harder.`, `My game was never about the comps. It was about knowing who to trust and when.`]));
      if (r.nominations) add(`I sat on the block ${r.nominations} time${r.nominations > 1 ? 's' : ''}. Each time I thought it was over. Each time I'm still here.`);
      const best = Object.keys(s.cast).filter(x => x !== id).sort((a, b) => (getRel(s, id, b).aff + bond(s, id, b).intimacy) - (getRel(s, id, a).aff + bond(s, id, a).intimacy))[0];
      if (best) add(`And ${n(s, best)}... I'm taking that friendship home with me, whatever happens.`);
      return { id, week: s.weekIndex, day: ws.day, moment, lines: out };
    }
    case 'power': {
      const P = cap(extra.power || 'secret');
      add(fresh(s, rng, id, [`I won the ${P} Power, and nobody can know. Nobody.`, `So I have the ${P} Power now. My hands are literally shaking.`, `The ${P} Power is mine. In this house, a secret is worth more than a competition win.`]));
      const ally = act.slice().sort((a, b) => getRel(s, id, b).trust - getRel(s, id, a).trust)[0];
      if (ally) add(getRel(s, id, ally).trust > 60 ? `Maybe I tell ${n(s, ally)}. Maybe. ${n(s, ally)} is the only one I'd trust with it.` : `I'm not telling anyone. Not even ${n(s, ally)}.`);
      break;
    }
    case 'storyline': {
      const x = extra.about;
      if (x && s.cast[x]) {
        const c = openConflicts(s).find(c0 => (c0.a === id && c0.b === x) || (c0.b === id && c0.a === x));
        const k = classify(s, id, x).kind;
        add(c || ['rival', 'wounded'].includes(k) || getRel(s, id, x).aff < -10 ? distrustSentence(s, rng, id, x) : bondSentence(s, rng, id, x));
      }
      break;
    }
    default:
      if (mood < -30) add(fresh(s, rng, id, [`This week has been brutal. I'm exhausted and I miss home.`, `I'm hanging on by a thread in here.`, `I cried in the storage room today. Twice.`]));
      else if (mood > 30) add(fresh(s, rng, id, [`I'm feeling really good about where I'm sitting right now.`, `Things are going my way, and I'm not going to jinx it.`]));
      else add(fresh(s, rng, id, [`It's a weird week. Quiet on the outside, chaos underneath.`, `Everybody's smiling at each other, and nobody means it.`, `Days in here feel like weeks.`]));
  }

  // 2) Their read of the house — only from what they know.
  const knownPlan = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.week === s.weekIndex && knows(f, id) && f.holder !== id && f.target !== id);
  const knownAlliance = s.facts.find(f => !f.retired && f.kind === 'alliance' && knows(f, id) && !s.alliances.find(a => a.id === f.allianceId)?.members.includes(id) && s.alliances.find(a => a.id === f.allianceId)?.active);
  if (knownPlan && rng.chance(0.8)) add(`What ${n(s, knownPlan.target)} doesn't know is that ${n(s, knownPlan.target)} is the real target this week. ${n(s, knownPlan.holder)} told me.`);
  else if (knownAlliance && rng.chance(0.6)) { const al = s.alliances.find(a => a.id === knownAlliance.allianceId); add(`I know ${al.members.filter(m => s.hg[m]?.status === 'active').map(m => n(s, m)).join(' and ')} are working together. They think nobody knows. I know.`); }
  else if (ws.hoh && ws.hoh !== id && moment === 'general') add(getRel(s, ws.hoh, id).aff > 30 ? `I think I'm safe with ${n(s, ws.hoh)} this week. I think.` : `I have no idea where I stand with ${n(s, ws.hoh)}, and that scares me.`);

  // 3) Trust — with the kind of bond
  const ally = act.filter(x => x !== about).sort((a, b) => (protectOf(s, id, b) + getRel(s, id, b).aff / 100) - (protectOf(s, id, a) + getRel(s, id, a).aff / 100))[0];
  if (ally && rng.chance(0.75)) add(bondSentence(s, rng, id, ally));

  // 4) Distrust
  const enemy = act.filter(x => x !== about).sort((a, b) => ((s.memory[id].grudges[b] || 0) - getRel(s, id, b).aff + bond(s, id, b).betrayal) - ((s.memory[id].grudges[a] || 0) - getRel(s, id, a).aff + bond(s, id, a).betrayal))[0];
  if (enemy && enemy !== ally && rng.chance(0.7)) add(distrustSentence(s, rng, id, enemy));

  // 5) Worry
  const show = act.find(x => classify(s, id, x).kind === 'romantic');
  const threat = act.find(x => believesTargeted(s, id, x) > 0.5);
  if (ws.nominees?.includes(id) && moment !== 'nominated' && act.length >= 2 && moment !== 'finalist') add(`I'm on the block. I need votes, and I don't know if I have them.`);
  else if (show && rng.chance(0.5)) add(`My biggest worry is that ${n(s, show)} and I are seen as a pair. Pairs go home.`);
  else if (threat && !['awareTarget'].includes(moment) && rng.chance(0.6)) add(`What keeps me up at night is ${n(s, threat)}. I know my name has come out of ${n(s, threat)}'s mouth.`);
  else if (act.length <= 8 && rng.chance(0.5)) add(`Jury is here, and now every move I make, I have to think about who's sitting in those chairs judging me.`);

  // 6) Strategy and next move
  const pool = act.filter(x => x !== ws.hoh);
  const target = pool.length ? rankTargets(s, rng, id, pool)[0]?.id : null;
  const secretPower = s.powers.find(p => p.holder === id && !p.used && !p.expired && !['campDirector', 'prankster'].includes(p.type));
  if (secretPower && rng.chance(0.6)) add(`Nobody knows I'm sitting on the ${cap(secretPower.type)} Power. I just have to pick the right moment.`);
  if (target && moment !== 'nominator' && !(ws.nominees || []).length && s.weekIndex === 1) add(fresh(s, rng, id, [`It's way too early to have a target. Right now I just need people to like me.`, `My plan for now: be everyone's friend, find two people I can actually trust, and stay off the radar.`, `I'm watching who's pairing off. Pairs are dangerous, even on day one.`]));
  else if (target && moment !== 'nominator' && moment !== 'storyline' || (target && moment === 'storyline' && rng.chance(0.4))) {
    const T = n(s, target);
    const how = s.cast[id].social.strategic > 65 ? fresh(s, rng, id, [`I need ${T} out before ${T} sees it coming, and I need it to be someone else's blood on the knife.`, `I'm not going to be the one holding the knife. I'll just make sure somebody else picks it up.`, `I'll plant the seed and let the house water it.`]) : (s.cast[id].comp.physical + s.cast[id].comp.endurance) / 2 > 65 ? fresh(s, rng, id, [`Next HOH is mine, and ${T} is going up. Simple.`, `Give me one competition. That's all I need.`]) : fresh(s, rng, id, [`I just have to get the right people to see it the way I do.`, `I can't do it alone. I need numbers.`, `I'm going to be patient. My moment will come.`]);
    const raw = reasonFor(s, id, target);
    const why = /^has no real bond/.test(raw) ? fresh(s, rng, id, [`Nobody in this house would go to war for ${T}.`, `${T} and I have never had one real conversation.`]) : `I ${firstPerson(raw).replace(/^I /, '')}.`;
    const lead = fresh(s, rng, id, [`My target? ${T}.`, `If I had the key tomorrow, ${T} goes up.`, `The name I keep coming back to is ${T}.`, `${T} has to go, and soon.`, `Long term? ${T}.`]);
    add(`${lead} ${why} ${how}`);
  }
  if (rng.chance(0.55)) add(fresh(s, rng, id, COLOR[style] || COLOR.chill));
  return { id, week: s.weekIndex, day: ws.day, moment, lines: out };
}

export function recordDiary(s, rng, id, moment, extra) {
  if (s.fast || !s.hg[id]) return;
  const d = diarySession(s, rng, id, moment, extra);
  if (d.lines.length) s.diaries.push(d);
}
