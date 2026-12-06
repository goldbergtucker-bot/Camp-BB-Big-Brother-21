// Why an HOH nominates someone — and what they say about it out loud.
//
// motivesFor() collects every reason the game state actually supports (a real argument, a broken
// promise, a vote against the HOH, a comp record, a web of friendships, an alliance that excludes
// the HOH, pressure from the HOH's own alliance, a pitch from the HOH-room visits this week...),
// each with the evidence behind it, then the HOH's personality decides which one drives the
// decision. A separate public reason is chosen for the ceremony: a blunt HOH says the real thing,
// a deceptive or conflict-averse HOH says something safer, and a backdoor HOH tells their pawns
// they are pawns. The private reason is what the HOH tells the Diary Room.
import { getRel } from '../social/relationships.js';
import { bond } from '../social/bonds.js';
import { believesTargeted, knows } from '../social/knowledge.js';
import { toYou } from '../social/conflicts.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const has = (s, id, t) => (s.cast[id]?.traits || []).includes(t);
const activeIds = (s) => Object.keys(s.hg).filter(id => s.hg[id].status === 'active');

function compWins(s, id) { const r = s.hg[id].record; return r.hoh.length + r.pov.length; }
function closeCount(s, id) { return activeIds(s).filter(x => x !== id && getRel(s, x, id).aff > 40).length; }
function weekFeeds(s) { return s.feeds.filter(f => f.week === s.weekIndex); }
function recentFeeds(s, days) { const d = s.socialDay || 0; return s.feeds.filter(f => f.day > d - days); }

// Every grounded reason the HOH could have for nominating `t`. Each: { kind, cat, w, priv, pub }
// `priv` is first person (Diary Room). `pub` is said to the nominee's face (second person).
export function motivesFor(s, hoh, t) {
  const T = n(s, t), out = [];
  const add = (kind, cat, w, priv, pub) => { if (w > 0) out.push({ kind, cat, w, priv, pub: Array.isArray(pub) ? pub : [pub] }); };
  const rel = getRel(s, hoh, t), b = bond(s, hoh, t);
  const conflict = (s.conflicts || []).filter(c => c.a === hoh && c.b === t && !c.ended).pop();
  const grudgeLog = s.memory[hoh].log.filter(l => l.other === t && l.type === 'grudge').pop();
  const myAls = s.alliances.filter(a => a.active && a.members.includes(hoh));
  const allies = [...new Set(myAls.flatMap(a => a.members))].filter(x => x !== hoh && s.hg[x]?.status === 'active');

  // --- personal -------------------------------------------------------------------------
  if (conflict) add('conflict', 'personal', 40 + conflict.intensity / 2,
    `${T} ${conflict.aSays}. That was Day ${conflict.cause.day}, and we never fixed it.`,
    [`we both know what happened on Day ${conflict.cause.day}. You ${toYou(conflict.aSays)}, and I haven't been able to get past it`, `you ${toYou(conflict.aSays)}. We never fixed that, and I'm not going to pretend we did`, `Day ${conflict.cause.day} changed things between us, and you know exactly why`]);
  if (b.betrayal > 25) add('betrayal', 'personal', 30 + b.betrayal / 2,
    `I trusted ${T}, and ${T} turned on me. ${b.history.slice(-1)[0]?.note ? `I keep thinking about how ${T} ${b.history.slice(-1)[0].note.replace(new RegExp(`^${T} `), '')}.` : ''}`.trim(),
    [`I trusted you, and I felt that trust get broken`, `you were somebody I counted on, and that ended`, `I gave you my trust once. I'm not doing it twice`]);
  if (grudgeLog && /vot/.test(grudgeLog.reason)) add('votedAgainstMe', 'personal', 35 + (s.memory[hoh].grudges[t] || 0) / 3,
    `${T} ${grudgeLog.reason.replace(/\bthem\b/g, 'me').replace(/\btheir\b/g, 'my')}. Actions have consequences.`,
    [`you made a vote against me, and I remember it`, `you voted against me when it counted`, `I know where your vote went, and I haven't forgotten`]);
  else if (grudgeLog && /nominat/.test(grudgeLog.reason)) add('nominatedMe', 'personal', 35 + (s.memory[hoh].grudges[t] || 0) / 3,
    `${T} ${grudgeLog.reason.replace(/\bthem\b/g, 'me')}. Now it's my turn with the key.`,
    [`you put me on the block when you had the power. Now I have it`, `you sent me to that chair. Now you know how it feels`, `you made your move on me. This is mine`]);
  const broken = s.facts.find(f => f.kind === 'promise' && f.holder === t && f.target === hoh && f.broken);
  if (broken) add('brokenPromise', 'personal', 45, `${T} promised me ${broken.what === 'safety' ? 'safety' : broken.what === 'their vote' ? 'a vote' : 'information'} and didn't keep it. That's all I needed to know.`, [`you made me a promise and you broke it`, `you gave me your word, and your word didn't hold`, `I can't nominate around a broken promise`]);
  if (rel.aff < -30 && !conflict) add('dislike', 'personal', 20 + (-rel.aff - 30) / 2,
    `I'll be honest: ${T} and I just don't get along. We've tried. It isn't there.`,
    [`you and I have never clicked, and I think you know that`, `we've never been on the same page, not once`, `we've tried, and it just doesn't work between us`]);
  const annoy = s.memory[hoh].annoy?.[t] || 0;
  if (annoy >= 12) add('clash', 'personal', 12 + annoy, `${T} gets under my skin every single day — the way ${T} talks to people, the little comments. I'm done pretending.`, [`our personalities have clashed since the first week`, `living with you has been hard, and I'm not going to lie about it`, `we rub each other the wrong way every single day`]);

  // --- they're coming for me / mine ---------------------------------------------------
  if (believesTargeted(s, hoh, t) > 0.5) add('targetingMe', 'alliance', 38,
    `I know ${T} has been saying my name. If ${T} wins HOH next week, I'm going up. So ${T} goes up first.`,
    [`I've heard my name come out of your mouth, and I'm not waiting to find out if it's true`, `I know you've been talking about putting me up. I got there first`, `people told me where your head was at, and it was at me`]);
  const threatened = allies.find(a => believesTargeted(s, a, t) > 0.5 && (getRel(s, hoh, a).trust > 55));
  if (threatened) add('protectAlly', 'alliance', 30, `${T} is gunning for ${n(s, threatened)}, and ${n(s, threatened)} is with me. I protect my people.`, [`I've heard you're coming after someone I'm close to, and I have to protect them`, `you've been gunning for one of my people, and I can't allow that`]);

  // --- alliance politics ---------------------------------------------------------------
  const tAls = s.alliances.filter(a => a.active && a.members.includes(t) && !a.members.includes(hoh));
  const knownTAls = tAls.filter(a => s.facts.some(f => f.kind === 'alliance' && f.allianceId === a.id && knows(f, hoh)));
  if (knownTAls.length && myAls.length) add('otherSide', 'alliance', 22 + knownTAls.length * 6,
    `${T} is in ${knownTAls[0].name} with ${knownTAls[0].members.filter(x => x !== t && s.hg[x]?.status === 'active').slice(0, 2).map(x => n(s, x)).join(' and ')}. They think it's a secret. It isn't. Weakening them starts with ${T}.`,
    [`you're working with a group that isn't mine, and this week I have to play for my side`, `I know which side of the house you're on, and it isn't mine`, `you have people. So do I. This week, mine come first`]);
  if (tAls.length >= 1 && myAls.some(a => a.members.includes(t)) && knownTAls.length) add('bothSides', 'strategic', 34,
    `${T} is in my alliance and in ${knownTAls[0].name}. Nobody gets to play both sides on my HOH.`,
    [`I know you've been working both sides of this house`, `you can't be in every room at once without somebody noticing`, `you've been telling two groups two different stories`]);
  if (myAls.length && !myAls.some(a => a.members.includes(t)) && !knownTAls.length) add('outsider', 'alliance', 10 + allies.length * 2,
    `${T} isn't with us. When I have to pick between my people and someone outside, it's not a hard choice.`,
    [`you're not someone I've worked with in this game, and I have to protect the people who protect me`, `we never built anything together, and I owe the people who did`, `I have commitments to other people in this house, and you're not one of them`]);
  // What does the HOH's own group want? (each ally's top target, among the HOH's eligible picks)
  if (allies.length >= 2) {
    const wants = allies.filter(a => s.facts.some(f => f.kind === 'targetOf' && !f.retired && f.holder === a && f.target === t && knows(f, hoh)));
    if (wants.length >= 2) add('alliancePressure', 'situational', 18 + wants.length * 7,
      `${wants.map(x => n(s, x)).join(' and ')} have been in my ear about ${T} all week. My alliance wants ${T}, and I'm not going against my alliance.`,
      [`this was a group decision, and I'm the one who has to say it out loud`, `a lot of people in this house wanted your name up, not just me`, `I'm the one holding the key, but I'm not the only one who wanted this`]);
  }
  // A pitch from this week's HOH-room visits that moved the needle.
  const pitched = weekFeeds(s).flatMap(f => f.entries).filter(e => e.type === 'hohPitch' && e.who?.includes(hoh) && e.target === t);
  if (pitched.length) { const by = pitched[0].who.find(x => x !== hoh); add('persuaded', 'situational', 14 + pitched.length * 8, `I wasn't sure about ${T} at first. Then ${n(s, by)} came up to my room and laid it out, and it made sense.`, [`I've had a lot of conversations this week, and they all kept coming back to you`, `people came up to my room all week, and your name came up every time`, `I listened to everybody this week, and I came out of it with your name`]); }

  // --- strategic -----------------------------------------------------------------------
  const wins = compWins(s, t);
  const comp = (s.cast[t].comp.physical + s.cast[t].comp.endurance + s.cast[t].comp.mental) / 3;
  if (wins >= 2) add('compThreat', 'strategic', 15 + wins * 9, `${T} has won ${wins} competitions. I can't keep hoping ${T} loses the next one.`, [`you've won ${wins} competitions, and nobody else is going to take that shot`, `${wins} wins. If I don't do this now, nobody ever will`, `you're the best competitor in this house, and I'm not giving you another chance to prove it`]);
  else if (comp >= 72 && s.weekIndex >= 3) add('compThreatPotential', 'strategic', 14, `${T} hasn't won much yet, but I've watched ${T} in every comp. It's coming.`, [`you're one of the strongest competitors in this house, whether you've won yet or not`, `I've watched you in every competition. Your win is coming, and I'd rather it didn't`]);
  const friends = closeCount(s, t);
  if (friends >= 4) add('socialThreat', 'strategic', 8 + friends * 4, `${T} is close with ${friends} people in this house. Everybody's best friend wins this game.`, [`you're close with almost everyone, and in this game that's dangerous`, `everybody loves you. That's exactly the problem`, `you have a friend in every room. I can't let that walk to the end`]);
  const gossip = recentFeeds(s, 7).flatMap(f => f.entries).filter(e => ['gossip', 'leak'].includes(e.type) && e.who?.[0] === t).length;
  if (gossip >= 3) add('infoSpreader', 'strategic', 10 + gossip * 4, `Every rumor in this house this week has had ${T}'s fingerprints on it. I've counted ${gossip}.`, [`a lot of information has been moving around this house, and a lot of it started with you`, `every rumor this week has had your name on it`, `you've been carrying stories from room to room, and it's put me in a bad spot`]);
  const act = activeIds(s).length;
  const juryLike = activeIds(s).filter(x => x !== t && getRel(s, x, t).aff > 30).length;
  if (act <= 9 && juryLike >= Math.ceil(act / 2)) add('endgame', 'strategic', 16 + juryLike * 3, `If ${T} gets to the end, ${T} wins. The jury loves ${T}. I'd lose to ${T} in a final two, and so would everybody else.`, [`I don't think I can beat you at the end, and I'm not going to pretend otherwise`, `if you're sitting next to me in the final two, I lose. Simple as that`, `the jury loves you, and I have to think about that now`]);
  if (has(s, t, 'manipulative') || has(s, t, 'strategic') || s.cast[t].social.strategic >= 75) add('mastermind', 'strategic', 12, `${T} is running more of this game than people realize. Half the plans in this house started in ${T}'s head.`, [`you're one of the best strategic players in this house`, `you're playing this game at a different level, and I see it`, `half the plans in this house start with you`]);
  if (out.length === 0) add('numbers', 'strategic', 6, `It's a numbers game. ${T} doesn't have the connections to save ${T}self, and I need a nominee who goes home.`, [`this is about numbers, and right now the numbers don't favor you`, `I needed a nominee, and you don't have the people to stop it`, `it came down to who had the fewest people in their corner`]);
  return out;
}

// How this HOH weighs each kind of reason.
function weightFor(s, hoh, m) {
  const sc = s.cast[hoh].social;
  const strategic = (sc.strategic || 50) / 100, temper = (sc.temperament ?? 50) / 100;
  let w = m.w;
  if (m.cat === 'personal') w *= 0.8 + (1 - temper) * 0.8 + (has(s, hoh, 'vindictive') ? 0.6 : 0) - strategic * 0.3;
  if (m.cat === 'strategic') w *= 0.7 + strategic * 0.9;
  if (m.cat === 'alliance') w *= 0.8 + (has(s, hoh, 'loyal') ? 0.5 : 0) + strategic * 0.3;
  return w;
}

// The private (true) motive behind nominating `t`, given the nominee's role.
// role: 'target' | 'second' | 'pawn' | 'backdoorPawn' | 'backdoorTarget'
export function chooseMotive(s, hoh, t, role, ctx = {}) {
  const T = n(s, t);
  if (role === 'pawn' || role === 'backdoorPawn') {
    const why = getRel(s, hoh, t).aff > 30 ? `${T} trusts me, and ${T} has the numbers to survive the week.` : `${T} isn't a threat to me, and the house won't vote ${T} out over ${ctx.target ? n(s, ctx.target) : 'my target'}.`;
    return { kind: role, cat: 'situational', priv: role === 'backdoorPawn' ? `${T} is a pawn. ${why} The real target is ${n(s, ctx.realTarget)}, and ${n(s, ctx.realTarget)} can't know that until the Veto meeting.` : `${T} is my pawn. ${why}`, pub: null, evidence: [] };
  }
  const all = motivesFor(s, hoh, t);
  all.sort((a, b) => weightFor(s, hoh, b) - weightFor(s, hoh, a));
  const top = all[0];
  return { ...top, also: all.slice(1, 3).map(x => x.kind), evidence: all.map(x => x.kind) };
}

// The HOH's speaking style at the ceremony.
export function ceremonyStyle(s, hoh) {
  const tr = s.cast[hoh].traits || [];
  const sc = s.cast[hoh].social;
  if (tr.includes('deceptive') || tr.includes('manipulative')) return 'evasive';
  if (tr.includes('confrontational') || tr.includes('hothead') || tr.includes('blunt')) return 'blunt';
  if (tr.includes('emotional') || tr.includes('sensitive') || tr.includes('kind') || tr.includes('warm')) return 'apologetic';
  if ((sc.strategic || 0) >= 70) return 'strategic';
  if ((sc.temperament ?? 50) < 40) return 'confrontational';
  return 'plain';
}

// What the HOH says out loud. Some styles tell the truth; some hide a personal motive behind a
// strategic one; pawns in a backdoor plan are told they are pawns.
export function publicReason(s, rng, hoh, t, motive, style) {
  const T = n(s, t);
  publicReason.lastHidden = false;
  if (motive.kind === 'backdoorPawn' || motive.kind === 'pawn') {
    const close = getRel(s, hoh, t).aff > 30;
    return rng.pick(close ? [`${T}, I need someone I trust up there this week. You're not going home on my watch.`, `${T}, you're a pawn, plain and simple. I'll make sure the votes are there for you.`, `${T}, this is the worst part of the job. You're up here because I know you'll come off this block.`]
      : [`${T}, you and I haven't talked much, and I needed a second name. That's honestly all it is.`, `${T}, I don't see you as my target. You're up here so the week goes the way I need it to.`, `${T}, I'm not after you. Win the Veto or sit tight — either way, I don't expect you to go home.`]);
  }
  const honest = style === 'blunt' || style === 'confrontational' || (style === 'plain' && motive.cat !== 'personal');
  // A personal grudge hidden behind a strategic face (only the Diary Room hears the truth).
  if (!honest && motive.cat === 'personal') {
    publicReason.lastHidden = true;
    const covers = {
      apologetic: [`${T}, I need you to know this isn't about you as a person. It's about the week I'm in.`, `${T}, I'm sorry. I had to make a choice, and this was it.`, `${T}, please don't hate me. It's a game decision.`],
      evasive: [`${T}, there's a lot that went into this, and I'll explain when I can.`, `${T}, I've had to think about who's a threat to my game, and your name kept coming up.`, `${T}, it's complicated. Let's talk after.`],
      strategic: [`${T}, this is a strategic decision. It isn't personal.`, `${T}, I looked at the numbers, and this is where they landed.`],
      plain: [`${T}, I think you'd do the same if you had the key. It's just the game.`, `${T}, it's the game. I hope you understand.`, `${T}, I had to pick somebody, and I picked you.`],
    };
    return rng.pick(covers[style] || covers.plain);
  }
  const core = (motive.pub && motive.pub.length ? rng.pick(motive.pub) : null) || `this is about my game`;
  const lead = { blunt: [`${T}, I'll keep it simple:`, `${T}, I'm not going to dance around it —`, `${T},`], confrontational: [`${T}, you know why you're up here:`, `${T}, let's not pretend:`], apologetic: [`${T}, I'm so sorry. Honestly,`, `${T}, this is hard to say, but`, `${T}, please don't take this the wrong way —`], strategic: [`${T}, from a game standpoint,`, `${T}, I've looked at this from every angle, and`, `${T}, purely strategically,`], evasive: [`${T}, there are a lot of reasons, but mainly`, `${T}, I'll just say`], plain: [`${T},`, `${T}, honestly,`] }[style] || [`${T},`];
  const tail = { blunt: ['That\'s it.', ''], confrontational: ['Deal with it.', 'You did this to yourself.', ''], apologetic: ['I hope you understand.', 'I\'m really sorry.', ''], strategic: ['Nothing more to it than that.', 'It\'s nothing personal.', ''], evasive: ['', 'We can talk later.'], plain: ['', 'I hope you get it.'] }[style] || [''];
  return `${rng.pick(lead)} ${core}. ${rng.pick(tail)}`.replace(/\s+/g, ' ').replace(/\s\./g, '.').trim();
}

// Opening line of the ceremony, by style.
export function ceremonyOpening(s, rng, hoh, count, style) {
  const base = `This is the nomination ceremony. It is my responsibility as Head of Household to nominate ${count === 1 ? 'one houseguest' : 'two houseguests'} for eviction.`;
  const extra = { blunt: ['I made my decision fast and I\'m not changing it.', ''], confrontational: ['Some of you already know why you\'re up here.', ''], apologetic: ['This has been the hardest week of my life in here.', 'I want everyone to know I didn\'t sleep last night.'], strategic: ['I spent all week listening. Now I have to act.', ''], evasive: ['', 'There\'s more to this than you think.'], plain: ['', ''] }[style] || [''];
  return `${base} ${rng.pick(extra)}`.trim();
}

// Choose the second nominee: a pawn the HOH trusts and expects to survive, or a second target.
export function choosePawn(s, rng, hoh, ranked, target) {
  const voters = activeIds(s).filter(x => x !== hoh && x !== target);
  const support = (x) => voters.filter(v => v !== x).reduce((a, v) => a + getRel(s, v, x).aff - getRel(s, v, target).aff, 0) / Math.max(1, voters.length - 1);
  const pawns = ranked.filter(r => r.id !== target && getRel(s, hoh, r.id).aff > 5 && support(r.id) > 8).sort((a, b) => (support(b.id) + getRel(s, hoh, b.id).trust / 4) - (support(a.id) + getRel(s, hoh, a.id).trust / 4));
  return pawns[0]?.id || null;
}

// A short third-person version, for game logs and narration ("Ava can't get past ...").
export function shortReason(s, m, t) {
  const T = n(s, t);
  return ({
    conflict: `can't get past their fight with ${T}`, betrayal: `feels betrayed by ${T}`, votedAgainstMe: `hasn't forgotten ${T}'s vote against them`,
    nominatedMe: `wants payback for ${T} nominating them`, brokenPromise: `caught ${T} breaking a promise`, dislike: `has never gotten along with ${T}`,
    clash: `is fed up with ${T}'s attitude`, targetingMe: `heard ${T} is coming after them`, protectAlly: `is protecting an ally ${T} is gunning for`,
    otherSide: `wants to weaken ${T}'s alliance`, bothSides: `caught ${T} playing both sides`, outsider: `sees ${T} as outside their alliance`,
    alliancePressure: `is going with what their alliance wants on ${T}`, persuaded: `was talked into targeting ${T}`, compThreat: `sees ${T}'s competition wins as a threat`,
    compThreatPotential: `thinks ${T} is a competition threat waiting to happen`, socialThreat: `thinks ${T} is close with too many people`, infoSpreader: `blames ${T} for the rumors going around`,
    endgame: `doesn't think anyone can beat ${T} in front of a jury`, mastermind: `thinks ${T} is quietly running the game`, numbers: `sees ${T} as the easiest vote`,
    pawn: `trusts ${T} to survive as a pawn`, backdoorPawn: `is using ${T} as a pawn`,
  })[m.kind] || `wants ${T} out`;
}

// Decide every motive and every word of the ceremony at the moment it happens, so the game log,
// the feeds, the Diary Room and the episode all quote the same thing.
export function planCeremony(s, rng, hoh, nominees, plan, roles, ctx = {}) {
  const style = ceremonyStyle(s, hoh);
  const motives = {}, speeches = {};
  for (const id of nominees) {
    const role = roles[id] || 'second';
    const m = chooseMotive(s, hoh, id, role, { target: plan.target, realTarget: plan.target });
    motives[id] = { kind: m.kind, cat: m.cat, priv: m.priv, role, evidence: m.evidence || [] };
    speeches[id] = publicReason(s, rng, hoh, id, m, style);
    motives[id].hidden = !!publicReason.lastHidden;   // the public reason covers for a personal one
  }
  let targetMotive = null;
  if (plan.target) {
    const m = chooseMotive(s, hoh, plan.target, plan.backdoor ? 'backdoorTarget' : 'target', {});
    targetMotive = { kind: m.kind, cat: m.cat, priv: m.priv, evidence: m.evidence || [] };
    plan.reason = shortReason(s, m, plan.target);
    plan.motive = targetMotive;
  }
  // The HOH's whole deliberation: every name they seriously weighed, why, and why not.
  const considered = (ctx.considered || []).map(c => {
    const id = c.id; if (!s.cast[id]) return null;
    const chosen = nominees.includes(id) || id === plan.target;
    const m = chosen ? null : chooseMotive(s, hoh, id, 'target');
    const promise = s.facts.find(f => !f.retired && f.kind === 'promise' && f.holder === hoh && f.target === id && !f.broken);
    const ally = s.alliances.some(a => a.active && a.members.includes(hoh) && a.members.includes(id));
    const whyNot = chosen ? null : promise ? `I promised ${n(s, id)} ${promise.what === 'safety' ? 'safety' : 'my loyalty'}, and I keep my promises.` : ally ? `${n(s, id)} is in my alliance. Not yet.` : getRel(s, hoh, id).aff > 40 ? `I care about ${n(s, id)} too much to do it this week.` : `${n(s, id)} isn't the most urgent problem. Not this week.`;
    return { id, chosen, kind: chosen ? motives[id]?.kind || plan.motive?.kind : m.kind, priv: chosen ? (motives[id]?.priv || plan.motive?.priv) : m.priv, whyNot };
  }).filter(Boolean);
  return { style, opening: ceremonyOpening(s, rng, hoh, nominees.length, style), motives, speeches, considered };
}
