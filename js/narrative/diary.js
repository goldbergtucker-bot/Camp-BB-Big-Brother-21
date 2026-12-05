// Diary Room sessions. Generated at the moment they happen, from the houseguest's OWN state:
// their mood, their private target, their relationships, and only the facts they actually know.
// A houseguest who is being secretly backdoored doesn't know it — and their DR shows that.
import { activeIds, rankTargets, protectOf, reasonFor } from '../game/minds.js';
import { getRel } from '../social/relationships.js';
import { believesTargeted, knows } from '../social/knowledge.js';
import { alliancesOf } from '../social/alliances.js';
import { say } from './voice.js';

const n = (s, id) => s.cast[id].nickname;

function bestAlly(s, id, pool) {
  return pool.filter(x => x !== id).sort((a, b) => (protectOf(s, id, b) + getRel(s, id, b).aff / 100) - (protectOf(s, id, a) + getRel(s, id, a).aff / 100))[0];
}
function worstEnemy(s, id, pool) {
  return pool.filter(x => x !== id).sort((a, b) => ((s.memory[id].grudges[b] || 0) - getRel(s, id, b).aff) - ((s.memory[id].grudges[a] || 0) - getRel(s, id, a).aff))[0];
}
function recentFight(s, id) {
  for (let i = s.feeds.length - 1; i >= Math.max(0, s.feeds.length - 3); i--) {
    const e = s.feeds[i].entries.find(x => (x.type === 'fight' || x.type === 'confrontation') && x.who.slice(0, 2).includes(id));
    if (e) return { other: e.who.slice(0, 2).find(x => x !== id), entry: e };
  }
  return null;
}

// moment: 'hoh' | 'nominator' | 'nominated' | 'backdoorPlan' | 'vetoWin' | 'vetoUse' | 'replacement' | 'safe' | 'general' | 'evictedAlly' | 'finalist'
export function diarySession(s, rng, id, moment, extra = {}) {
  const S = (text, opts = {}) => say(s, rng, id, text, { game: true, ...opts });
  const act = activeIds(s);
  const ws = s.weekState || {};
  const mood = s.memory[id].mood;
  const lines = [];
  const others = act.filter(x => x !== id);
  const target = others.length ? rankTargets(s, rng, id, others.filter(x => x !== ws.hoh))[0]?.id : null;
  const ally = bestAlly(s, id, others);
  const enemy = worstEnemy(s, id, others);
  switch (moment) {
    case 'hoh':
      lines.push(S(rng.pick([`I am the Head of Household, baby! This is MY camp now.`, `HOH. I needed this so {sw} bad.`, `Winning HOH feels unreal. Now I actually have to make decisions.`]), { mood: 'happy' }));
      if (target) lines.push(S(`Everyone's going to come up those stairs and tell me who to nominate. But I already know ${n(s, target)} is a problem — I ${reasonFor(s, id, target).replace(/^(sees|has|holds|can't|doesn't)/, m => ({ sees: 'see', has: 'have', holds: 'hold', "can't": "can't", "doesn't": "don't" })[m])}.`));
      break;
    case 'nominator': {
      const plan = extra.plan;
      if (plan?.backdoor) lines.push(S(`Here's the secret: neither of my nominees is my target. If the Veto gets used, ${n(s, plan.target)} is going up. It's a backdoor, and nobody can know.`, { mood: 'whisper' }));
      else if (plan) lines.push(S(`${n(s, plan.target)} is my target this week. I ${reasonFor(s, id, plan.target).replace(/^(sees|has|holds|can't|doesn't)/, m => ({ sees: 'see', has: 'have', holds: 'hold', "can't": "can't", "doesn't": "don't" })[m])}.`));
      const nomFriend = (extra.nominees || []).find(x => getRel(s, id, x).aff > 30);
      if (nomFriend) lines.push(S(`Putting ${n(s, nomFriend)} up hurt. I hope ${n(s, nomFriend)} understands it's a pawn move.`, { mood: 'sad' }));
      break;
    }
    case 'nominated': {
      const hoh = extra.hoh;
      const angry = s.cast[id].social.temperament < 45 || (s.memory[id].grudges[hoh] || 0) > 40;
      lines.push(angry ? S(`${n(s, hoh)} nominated me. Okay. Remember that, ${n(s, hoh)}. I will.`, { mood: 'angry' }) : S(`Getting nominated is a punch in the gut. I'm not giving up — I'm going to fight for this Veto.`, { mood: 'sad' }));
      const partner = (extra.nominees || []).find(x => x !== id);
      if (partner) lines.push(S(getRel(s, id, partner).aff > 40 ? `Sitting next to ${n(s, partner)} is the worst part. One of us is going home and I love that person.` : `If it comes down to me and ${n(s, partner)}, I have to make sure the house sees ${n(s, partner)} as the bigger problem.`));
      break;
    }
    case 'unawareTarget':
      lines.push(S(rng.pick([`Honestly? I feel safe this week. I'm not on the block and the HOH and I are good.`, `I'm not nominated, so I'm just going to lay low and let this week play out.`, `This is a chill week for me. Nobody's thinking about me.`])));
      if (ally) lines.push(S(`I've got ${n(s, ally)} in my corner, and that's what matters.`));
      break;
    case 'awareTarget':
      lines.push(S(`I know ${n(s, extra.by)} wants me out. I heard it, and I'm not stupid.`, { mood: 'angry' }));
      lines.push(S(`If I don't win this Veto, I'm in serious trouble.`));
      break;
    case 'vetoWin':
      lines.push(S(rng.pick([`I won the Power of Veto! Everybody wants to be my best friend now.`, `The Veto is around my neck and nobody can take it off.`, `Golden Power of Veto. Now the whole week runs through me.`]), { mood: 'happy' }));
      if (extra.onBlock) lines.push(S(`I was on the block, and now I'm coming off. Watch me.`));
      else if (extra.decisionHint) lines.push(S(extra.decisionHint));
      break;
    case 'replacement':
      lines.push(S(rng.pick([`I did NOT see that coming. I thought I was safe.`, `I'm on the block and I'm so {sw} mad.`, `${n(s, extra.by)} looked me in the face and lied.`]), { mood: 'angry' }));
      lines.push(S(`Now I have to campaign like my life depends on it, because it does.`));
      break;
    case 'evictedAlly':
      lines.push(S(`Losing ${n(s, extra.evicted)} broke my heart. ${n(s, extra.evicted)} was my person in this house.`, { mood: 'sad' }));
      if (enemy) lines.push(S(`And ${n(s, enemy)}? I'm coming for you. I'm not playing nice anymore.`, { mood: 'angry' }));
      break;
    case 'finalist':
      lines.push(S(`I made it to the Final Two. Whatever happens tonight, I played this game my way.`, { mood: 'happy' }));
      break;
    default: {
      if (mood < -30) lines.push(S(rng.pick([`This week has been brutal. I'm exhausted and I miss home.`, `I'm hanging on by a thread in here.`]), { mood: 'sad' }));
      else if (mood > 30) lines.push(S(rng.pick([`I'm feeling really good about where I'm sitting right now.`, `Things are going my way this week and I'm not going to jinx it.`]), { mood: 'happy' }));
      if (target) lines.push(S(`My target right now is ${n(s, target)}. I ${reasonFor(s, id, target).replace(/^(sees|has|holds|can't|doesn't)/, m => ({ sees: 'see', has: 'have', holds: 'hold', "can't": "can't", "doesn't": "don't" })[m])}.`));
    }
  }
  // What they know (and only what they know)
  const threat = others.find(x => believesTargeted(s, id, x) > 0.5);
  if (threat && !['awareTarget', 'replacement'].includes(moment) && rng.chance(0.6)) lines.push(S(`I know ${n(s, threat)} has my name in their mouth. I heard it from someone I trust.`));
  const secretPower = s.powers.find(p => p.holder === id && !p.used && !p.expired && p.type !== 'campDirector' && p.type !== 'prankster');
  if (secretPower && rng.chance(0.5)) lines.push(S(`Nobody knows I'm sitting on the ${secretPower.type[0].toUpperCase() + secretPower.type.slice(1)} Power. I just have to pick the right moment.`, { mood: 'whisper' }));
  const knownBackdoor = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.backdoor && f.week === s.weekIndex && f.target !== id && knows(f, id) && f.holder !== id);
  if (knownBackdoor && rng.chance(0.7)) lines.push(S(`What ${n(s, knownBackdoor.target)} doesn't know is that ${n(s, knownBackdoor.target)} is the real target this week.`, { mood: 'whisper' }));
  const fight = recentFight(s, id);
  if (fight && fight.other && s.hg[fight.other] && rng.chance(0.6)) lines.push(S(getRel(s, id, fight.other).aff < -20 ? `That fight with ${n(s, fight.other)}? I meant every word.` : `The fight with ${n(s, fight.other)} got out of hand. I'm not proud of it.`, { mood: getRel(s, id, fight.other).aff < -20 ? 'angry' : 'sad' }));
  const show = others.find(x => getRel(s, id, x).type === 'showmance');
  if (show && rng.chance(0.4)) lines.push(S(`${n(s, show)} and I... it's real. I know a showmance paints a target on us, but I don't care.`));
  const als = alliancesOf(s, id).filter(a => a.members.length >= 3);
  if (als.length && rng.chance(0.35)) lines.push(S(`${als[0].name} is the reason I'm still here. As long as we stay tight, we run this house.`));
  return { id, week: s.weekIndex, day: ws.day, moment, lines };
}

export function recordDiary(s, rng, id, moment, extra) {
  if (s.fast || !s.hg[id]) return;
  const d = diarySession(s, rng, id, moment, extra);
  if (d.lines.length) s.diaries.push(d);
}
