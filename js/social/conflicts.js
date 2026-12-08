// Conflict storylines. A conflict is opened by an identifiable cause (a nomination by a friend,
// a backdoor, a vote, a leak, a lie, a broken promise, exclusion, playing both sides, petty
// friction) and then develops over days: venting, the cold shoulder, a private confrontation,
// a public blowup with sides, aftermath, apology attempts, forgiveness without trust, cold wars,
// re-ignition. It records who knows about it, who witnessed it and who took sides, and it feeds
// back into nominations, votes, alliances and Final Two deals.
import { pronounsOf } from '../core/pronouns.js';
import { clamp } from '../core/util.js';
import { getRel, addGrudge } from './relationships.js';
import { bondEvent, bond } from './bonds.js';
import { alliancesOf, shakeLoyalty } from './alliances.js';
import { learn, knows, factText, factFor } from './knowledge.js';
import { bump } from '../analytics/popularity.js';
import { phrase } from '../narrative/phrases.js';
import { say } from '../narrative/voice.js';
import { wrongsBy } from './history.js';

const n = (s, id) => s.cast[id].nickname;
const isActive = (s, id) => s.hg[id]?.status === 'active' || s.hg[id]?.status === 'comeback';
const pr = (s, id, i) => [pronounsOf(s.cast[id]).object, pronounsOf(s.cast[id]).determiner, pronounsOf(s.cast[id]).subject][i];

// How the aggrieved person (a) describes what b did, from a's point of view.
const CAUSE_TEXT = {
  // A fight about something that isn't the game (an opinion, a joke that landed wrong).
  squabble: (s, a, b, o = {}) => ({ me: `got nasty with me over ${o.topic || 'something stupid'}`, third: `snapped at ${n(s, a)} over ${o.topic || 'something small'}`, theirs: `${n(s, a)} can't take a little disagreement about ${o.topic || 'nothing'}` }),
  nomination: (s, a, b) => ({ me: `put me on the block after everything we talked about`, third: `put ${n(s, a)} on the block`, theirs: `it was a game move — I had to protect myself` }),
  replacement: (s, a, b) => ({ me: `named me as the replacement and blindsided me`, third: `backdoored ${n(s, a)}`, theirs: `the Veto changed everything; it wasn't personal` }),
  vote: (s, a, b) => ({ me: `voted to evict me and lied to my face about it`, third: `voted against ${n(s, a)}`, theirs: `I voted with the house` }),
  leak: (s, a, b) => ({ me: `has been telling people I'm the one who needs to go`, third: `has been campaigning to get ${n(s, a)} out`, theirs: `I was just talking options, like everybody does` }),
  lie: (s, a, b) => ({ me: `lied about me to the whole house`, third: `spread a lie about ${n(s, a)}`, theirs: `that's not what I said` }),
  promise: (s, a, b) => ({ me: `broke a promise they made to me`, third: `broke a promise to ${n(s, a)}`, theirs: `things changed; promises in here have an expiration date` }),
  exclusion: (s, a, b) => ({ me: `left me out of the meeting and thought I wouldn't notice`, third: `cut ${n(s, a)} out of the group`, theirs: `it wasn't a big deal, it was just a conversation` }),
  bothSides: (s, a, b) => ({ me: `is playing both sides and using me`, third: `is playing both sides`, theirs: `I'm allowed to have more than one friend` }),
  personal: (s, a, b) => ({ me: `keeps disrespecting me and acting like it's a joke`, third: `keeps getting under ${n(s, a)}'s skin`, theirs: `it's not that serious` }),
  jealousy: (s, a, b) => ({ me: `has been flirting with the person I'm with, right in front of me`, third: `has been flirting with ${n(s, a)}'s showmance`, theirs: `we were just talking` }),
};

export function openConflicts(s) { return (s.conflicts ||= []).filter(c => !c.ended && c.stage !== 'resolved'); }
export function conflictBetween(s, a, b) { return openConflicts(s).find(c => (c.a === a && c.b === b) || (c.a === b && c.b === a)); }

// Start (or escalate) a conflict. a = the aggrieved party, b = the person a blames.
export function raiseConflict(s, a, b, type, day, opts = {}) {
  if (!s.cast[a] || !s.cast[b] || a === b) return null;
  s.conflicts ||= [];
  const existing = conflictBetween(s, a, b);
  const t = (CAUSE_TEXT[type] || CAUSE_TEXT.personal)(s, a, b, opts);
  if (existing) {
    const full = `${n(s, b)} ${t.third}`;
    // The same grievance resurfacing (another person repeating it) only adds a little heat.
    if (existing.causes.some(c0 => c0.full === full)) { existing.intensity = clamp(existing.intensity + 3, 0, 100); return existing; }
    existing.intensity = clamp(existing.intensity + (opts.severity || 20), 0, 100);
    existing.causes.push({ type, day, text: t.third, full, aggrieved: a });
    if (existing.a !== a) {
      // The other person now has the fresher grievance: the story turns around.
      existing.a = a; existing.b = b; existing.type = type;
      existing.cause = { type, day, text: t.third };
      existing.aSays = t.me; existing.bSays = t.theirs;
      existing.beliefs[a] = `${n(s, b)} ${t.me.replace(/\bme\b/g, n(s, a)).replace(/\bmy\b/g, n(s, a) + "'s")}`; existing.beliefs[b] = t.theirs;
      if (!existing.knownBy.includes(a)) existing.knownBy.push(a);
    }
    existing.events.push({ day, type: 'reignite', summary: `New fuel: ${full}.` });
    const hadConfrontation = existing.events.some(e => e.type === 'privateConfrontation' || e.type === 'publicFight');
    if (['cooling', 'forgiven', 'dormant', 'coldWar', 'resolved', 'aftermath2'].includes(existing.stage)) existing.stage = hadConfrontation ? 'confronted' : 'brewing';
    existing.lastDay = day;
    return existing;
  }
  // How hard it hits depends on how close they were.
  const closeness = Math.max(0, getRel(s, a, b).aff) + bond(s, a, b).strategic / 2 + bond(s, a, b).intimacy / 2;
  // The stakes rise as the season goes on: the same betrayal hits harder in Week 9 than in Week 1.
  const stakes = type === 'personal' ? 1 : 0.8 + Math.min(0.6, (s.weekIndex - 1) * 0.06);
  const intensity = clamp(((opts.severity || 30) + closeness / 3 + (s.memory[a].params.bitterness * 20)) * stakes, 10, 100);
  const c = {
    id: 'c' + (s.conflicts.length + 1), a, b, type, startedDay: day, lastDay: day, stage: 'brewing', intensity: Math.round(intensity),
    cause: { type, day, text: t.third }, causes: [{ type, day, text: t.third, full: `${n(s, b)} ${t.third}`, aggrieved: a }],
    beliefs: { [a]: `${n(s, b)} ${t.me.replace(/\bme\b/g, n(s, a)).replace(/\bmy\b/g, n(s, a) + "'s")}`, [b]: t.theirs },
    aSays: t.me, bSays: t.theirs,
    knownBy: [a, ...(opts.knownBy || [])], witnesses: [], sides: {}, apologies: [], events: [{ day, type: 'cause', summary: `${n(s, a)} learns that ${n(s, b)} ${t.third}.` }],
    influenced: [], closeBefore: Math.round(closeness),
  };
  // A conflict built from specific incidents names them (not "keeps getting under my skin").
  if (opts.incidents?.length) {
    const [i1, i2] = opts.incidents;
    c.detail = `Day ${i1.day}: ${n(s, b)} ${i1.text}${i2 ? `; Day ${i2.day}: ${i2.text}` : ''}`;
    c.aSays = `${i1.textMe || i1.text}${i2 ? `, and before that ${i2.textMe || i2.text}` : ''}`;
    c.cause.text = `${i1.text}`; c.causes[0].text = c.cause.text; c.causes[0].full = `${n(s, b)} ${i1.text}`;
    c.beliefs[a] = `${n(s, b)} ${i1.text}`;
    c.events[0].summary = `${n(s, a)} has had enough of ${n(s, b)}: ${c.detail}.`;
  }
  s.conflicts.push(c);
  bondEvent(s, a, b, { betrayal: Math.min(40, intensity / 2.5) }, day, `${n(s, b)} ${c.cause.text}`, false);
  return c;
}

// Mark a strategic consequence (called by the engine when a conflict shaped a decision).
export function noteInfluence(s, a, b, week, what) {
  const c = conflictBetween(s, a, b) || (s.conflicts || []).filter(x => (x.a === a && x.b === b) || (x.a === b && x.b === a)).pop();
  if (c && !c.influenced.some(i => i.what === what)) c.influenced.push({ week, what });
}

export function conflictWeight(s, v, t) {
  const c = conflictBetween(s, v, t);
  if (!c) return 0;
  return (c.a === v ? 1 : 0.6) * c.intensity / 250;
}

function friendsOf(s, id, pool, exclude = []) {
  return pool.filter(x => x !== id && !exclude.includes(x) && isActive(s, x)).sort((p, q) => (getRel(s, id, q).aff + bond(s, id, q).intimacy) - (getRel(s, id, p).aff + bond(s, id, p).intimacy));
}
// "has been lying" -> "have been lying" for "You {g}" lines.
export function toYou(g) {
  return g.replace(/^has /, 'have ').replace(/^is /, 'are ').replace(/^was /, 'were ').replace(/^keeps /, 'keep ').replace(/^left /, 'left ');
}
function L(s, rng, id, text, opts) { return { sp: id, t: say(s, rng, id, text, { bare: true, ...opts }) }; }
function P(s, rng, id, intent, vars) { return { sp: id, t: phrase(s, rng, id, intent, vars) }; }
const A = (t) => ({ sp: null, t });
const dayRef = (c, day) => day - c.startedDay <= 1 ? 'yesterday' : `back on Day ${c.startedDay}`;

// One development for a conflict today, or null. Returns a feed entry.
function beat(s, rng, c, ctx) {
  const { a, b } = c;
  if (!isActive(s, a) || !isActive(s, b)) { c.ended = true; c.events.push({ day: ctx.day, type: 'ended', summary: c.stage === 'forgiven' || c.stage === 'resolved' ? 'One of them left the house. They had made peace, though the trust never fully came back.' : 'One of them left the house before it was ever settled.' }); return null; }
  const day = ctx.day;
  const pool = ctx.people;
  const tempA = s.cast[a].social.temperament, tempB = s.cast[b].social.temperament;
  const bold = s.memory[a].params.boldness;
  const entry = (type, who, summary, lines, drama, extra = {}) => {
    c.events.push({ day, type, summary }); if (type !== 'gossip') c.lastDay = day;
    return { type: 'conflict', beat: type, conflictId: c.id, who, where: extra.where || 'house', summary, lines, drama, tags: ['conflict'], ...extra };
  };
  const g = c.aSays;

  if (c.stage === 'brewing') {
    const friend = friendsOf(s, a, pool, [b])[0];
    if (friend && rng.chance(0.6)) {
      c.stage = 'tense'; if (!c.knownBy.includes(friend)) c.knownBy.push(friend);
      bondEvent(s, a, friend, { intimacy: 4 }, day, `${n(s, a)} vented to ${n(s, friend)} about ${n(s, b)}`);
      const fr = getRel(s, friend, b).aff;
      const lines = [A(`${n(s, a)} pulls ${n(s, friend)} into ${rng.pick(['the storage room', 'the Canoe bedroom', 'the bathroom', 'the hammock'])}.`), P(s, rng, a, 'vent', { n: n(s, b), g }),
        P(s, rng, friend, 'infoReact'), L(s, rng, a, `${n(s, b)} ${c.aSays}. ${rng.pick(['No warning. Nothing.', 'I found out like everybody else did.', 'And then acted like nothing happened.'])}`),
        fr > 40 ? L(s, rng, friend, `I love you both. I'm not picking a side on this one. But I hear you.`) : P(s, rng, friend, 'agree'),
        P(s, rng, a, 'leave')];
      if (fr > 40) bondEvent(s, friend, a, { intimacy: 2 }, day, null); else bondEvent(s, friend, b, { betrayal: 3 }, day, `heard ${n(s, a)}'s side about ${n(s, b)}`, false);
      return entry('vent', [a, friend], `${n(s, a)} vents to ${n(s, friend)} about ${n(s, b)}, who ${c.cause.text}. ${fr > 40 ? `${n(s, friend)} is close to both and stays neutral.` : `${n(s, friend)} takes ${n(s, a)}'s side.`}`, lines, 1.7);
    }
    c.stage = 'tense';
    const lines = [A(`${n(s, b)} says good morning to ${n(s, a)} in the kitchen. ${n(s, a)} doesn't answer.`), L(s, rng, b, `...Okay then.`), A(`${n(s, a)} takes a coffee and walks out to the backyard.`)];
    bondEvent(s, b, a, { fun: -3 }, day, `${n(s, a)} gave ${n(s, b)} the cold shoulder`, false);
    return entry('coldShoulder', [a, b], `${n(s, a)} gives ${n(s, b)} the cold shoulder — still upset that ${n(s, b)} ${c.cause.text}. ${n(s, b)} notices.`, lines, 1.2);
  }

  if (c.stage === 'tense' && c.lieFactId && c.liar && isActive(s, c.liar)) {
    // The accusation was built on a lie. Talking it out may expose the liar.
    const caught = rng.chance(0.45 + s.cast[b].social.social / 250);
    const liar = c.liar;
    const lines = [A(`${n(s, a)} confronts ${n(s, b)} in the storage room.`), P(s, rng, a, 'accuse', { g: toYou(c.aSays) }), L(s, rng, b, `I never said that. I swear on everything. Who told you that?`)];
    if (caught) {
      const lie = s.facts.find(f => f.id === c.lieFactId); if (lie) lie.retired = true;
      lines.push(L(s, rng, a, `...${n(s, liar)}.`), A(`They compare notes. ${n(s, liar)}'s story falls apart.`), L(s, rng, b, `So ${n(s, liar)} lied to you about me. To turn you against me.`, { mood: 'angry' }));
      c.stage = 'resolved'; c.events.push({ day, type: 'liarExposed', summary: `${n(s, a)} and ${n(s, b)} realize ${n(s, liar)} invented the story.` });
      bondEvent(s, a, b, { intimacy: 4, betrayal: -15 }, day, `realized ${n(s, liar)} lied about ${n(s, b)}`);
      raiseConflict(s, a, liar, 'lie', day, { severity: 35, knownBy: [b] });
      raiseConflict(s, b, liar, 'lie', day, { severity: 35, knownBy: [a] });
      bump(s, liar, -2.5, 'Caught in a lie');
      return entry('liarExposed', [a, b], `${n(s, a)} confronts ${n(s, b)} over something ${n(s, b)} supposedly said — and they figure out that ${n(s, liar)} made it up to turn them against each other. Both now have a problem with ${n(s, liar)}.`, lines, 3.4, { tags: ['conflict', 'lie'] });
    }
    lines.push(L(s, rng, a, `I'm not telling you that. And I don't believe you.`, { mood: 'angry' }), A(`${n(s, b)} is left shaken, with no idea where the story came from.`));
    c.stage = 'confronted';
    return entry('privateConfrontation', [a, b], `${n(s, a)} confronts ${n(s, b)} over a rumor; ${n(s, b)} swears it's not true, but ${n(s, a)} won't say who started it.`, lines, 2.4, { where: 'private' });
  }

  if (c.stage === 'tense') {
    // Private confrontation
    const calmB = tempB > 55 || s.cast[b].social.social > 65;
    c.stage = 'confronted';
    const lines = [A(`${n(s, a)} asks ${n(s, b)} to talk privately in ${rng.pick(['the storage room', 'the HOH stairs', 'the Lakeside bedroom'])}.`), P(s, rng, a, 'accuse', { g: toYou(g) }), P(s, rng, b, 'defend'), L(s, rng, b, c.bSays[0].toUpperCase() + c.bSays.slice(1) + '.')];
    let summary;
    const vindictive = s.cast[a].traits.includes('vindictive');
    if (calmB && !vindictive && c.intensity < 65 && rng.chance(0.55)) {
      lines.push(P(s, rng, b, 'apologize'), P(s, rng, a, 'distrust'));
      c.stage = 'forgiven'; c.apologies.push({ by: b, day, accepted: 'partially' });
      bondEvent(s, a, b, { fun: 4, intimacy: 2 }, day, `${n(s, b)} explained and apologized privately`);
      s.memory[a].grudges[b] = Math.max(0, (s.memory[a].grudges[b] || 0) - 15);
      summary = `${n(s, a)} confronts ${n(s, b)} privately about how ${n(s, b)} ${c.cause.text}. ${n(s, b)} explains and apologizes; ${n(s, a)} forgives emotionally but makes clear the trust isn't back.`;
    } else {
      lines.push(L(s, rng, a, rng.pick([`That's your answer? Okay. Now I know.`, `"Talking options." Right. I'll remember that.`, `You're not even sorry. Wow.`, `I came in here to fix this. You just made it worse.`]), { mood: 'angry' }), P(s, rng, a, 'leave'));
      c.intensity = clamp(c.intensity + 8, 0, 100);
      bondEvent(s, a, b, { betrayal: 5 }, day, `${n(s, b)}'s explanation made it worse`, false);
      summary = `${n(s, a)} confronts ${n(s, b)} in private over how ${n(s, b)} ${c.cause.text}. ${n(s, b)} defends it as "${c.bSays}" — and it only makes ${n(s, a)} angrier.`;
    }
    return entry('privateConfrontation', [a, b], summary, lines, 2.2, { where: 'private' });
  }

  if (c.stage === 'confronted') {
    const explode = (tempA < 50 || tempB < 45 || c.intensity > 70 || (s.weekIndex >= 5 && c.intensity > 50)) && rng.chance(Math.min(0.85, 0.5 + s.weekIndex * 0.03)) && !(c.type === 'personal' && s.weekIndex < 4);
    if (explode && (ctx.used.fight || 0) < 1) {
      ctx.used.fight = (ctx.used.fight || 0) + 1;
      return publicFight(s, rng, c, ctx, entry);
    }
    c.stage = 'coldWar';
    const friendB = friendsOf(s, b, pool, [a])[0];
    if (!friendB) return null;
    if (!c.knownBy.includes(friendB)) c.knownBy.push(friendB);
    const lines = [A(`${n(s, b)} and ${n(s, friendB)} are whispering on the backyard couches.`), P(s, rng, b, 'vent', { n: n(s, a), g: `won't let it go that I ${c.cause.text.replace(n(s, a), 'them')}` }), P(s, rng, friendB, 'sympathy'), L(s, rng, friendB, `Just give ${n(s, a)} space. Or don't — you don't owe anybody anything in here.`)];
    return entry('sideVent', [b, friendB], `${n(s, b)} tells ${n(s, friendB)} their side of the falling-out with ${n(s, a)}: "${c.bSays}."`, lines, 1.4);
  }

  if (c.stage === 'public' || c.stage === 'aftermath') {
    c.stage = 'aftermath2';
    const hurt = [a, b].sort((p, q) => s.memory[p].mood - s.memory[q].mood)[0];
    const comforter = friendsOf(s, hurt, pool, [a, b])[0];
    if (comforter) {
      bondEvent(s, comforter, hurt, { intimacy: 7, fun: 2 }, day, `${n(s, comforter)} comforted ${n(s, hurt)} after the fight`);
      s.memory[hurt].mood = clamp(s.memory[hurt].mood + 15, -100, 100);
      const lines = [A(`${n(s, hurt)} is lying in bed with the lights off. ${n(s, comforter)} sits on the edge of the bed.`), P(s, rng, comforter, 'checkIn'),
        L(s, rng, hurt, `I keep replaying it. ${getRel(s, hurt, hurt === a ? b : a).aff > -10 ? 'I actually liked them. That\'s the worst part.' : 'I meant what I said. I just hate that everybody saw it.'}`, { mood: 'sad' }),
        P(s, rng, comforter, 'comfort'), A(`They stay there quietly for a while.`)];
      return entry('aftermath', [comforter, hurt], `After the blowup, ${n(s, comforter)} comforts ${n(s, hurt)}, who keeps replaying the fight with ${n(s, hurt === a ? b : a)}.`, lines, 1.6, { tags: ['conflict', 'emotional'] });
    }
  }

  if (['aftermath2', 'coldWar'].includes(c.stage)) {
    // Someone may reach out — usually the one who feels guilty.
    const guiltB = (getRel(s, b, a).aff > 20 ? 0.4 : 0) + (s.cast[b].traits.includes('loyal') ? 0.2 : 0) + s.cast[b].social.temperament / 300;
    const guiltA = c.stage === 'aftermath2' && tempA < 40 ? 0.25 : 0;
    const lastApology = c.apologies[c.apologies.length - 1];
    const tooSoon = lastApology && day - lastApology.day < (lastApology.accepted === false ? 6 : 10);
    const apologizer = tooSoon ? null : rng.chance(guiltB) ? b : rng.chance(guiltA) ? a : null;
    if (apologizer && rng.chance(0.6)) {
      const other = apologizer === a ? b : a;
      const willing = !s.cast[other].traits.includes('vindictive') && (c.intensity < 70 || bond(s, other, apologizer).intimacy > 35) && rng.chance(0.6);
      const lines = [A(`${n(s, apologizer)} finds ${n(s, other)} alone at the backyard swing.`), P(s, rng, apologizer, 'apologize'),
        L(s, rng, apologizer, rng.pick([`I know it got ugly between us. I don't want this to be how we are.`, `I've been thinking about it since ${dayRef(c, day).replace('back on ', '')}. I don't want to be this person with you.`, `We used to be good. I want that back, if you do.`]))];
      c.apologies.push({ by: apologizer, day, accepted: willing });
      if (willing) {
        lines.push(P(s, rng, other, bond(s, other, apologizer).betrayal > 25 ? 'distrust' : 'acceptApology'), A('They hug — a little stiffly.'));
        bondEvent(s, other, apologizer, { fun: 5, intimacy: 3 }, day, `${n(s, apologizer)} apologized for the fight and ${n(s, other)} accepted`);
        s.memory[other].grudges[apologizer] = Math.max(0, (s.memory[other].grudges[apologizer] || 0) - 20);
        c.stage = bond(s, a, b).betrayal > 20 ? 'forgiven' : 'resolved';
        bump(s, apologizer, 0.8, 'Sincere apology after a fight');
      } else {
        lines.push(P(s, rng, other, 'rejectApology'), A(`${n(s, apologizer)} nods and walks back inside.`));
        bondEvent(s, apologizer, other, { fun: -3 }, day, `${n(s, other)} refused ${n(s, apologizer)}'s apology`, false);
        c.stage = 'coldWar';
      }
      return entry('apology', [apologizer, other], `${n(s, apologizer)} apologizes to ${n(s, other)} for the fight over how ${n(s, b)} ${c.cause.text}. ${willing ? `${n(s, other)} accepts — but the trust isn't fully back.` : `${n(s, other)} isn't ready to forgive.`}`, lines, 1.9);
    }
    // Cold war: occasional gossip — new ears only, and not every day.
    if (rng.chance(0.35) && day - (c.lastGossip || 0) >= 5 && day - c.lastDay <= 8) {
      const by = rng.pick(pool.filter(x => x !== a && x !== b && c.knownBy.includes(x)));
      if (by) {
        const lis = rng.pick(pool.filter(x => x !== a && x !== b && x !== by && !c.knownBy.includes(x)));
        if (lis) {
          if (c.knownBy.includes(lis)) return null;
          c.knownBy.push(lis); c.lastGossip = day;
          const lines = [L(s, rng, by, `Did you notice ${n(s, a)} and ${n(s, b)} still aren't talking?`), P(s, rng, lis, 'infoReact'), L(s, rng, by, `Ever since ${n(s, b)} ${c.cause.text}. It's been weird for days.`), P(s, rng, lis, rng.chance(0.5) ? 'unsure' : 'agree')];
          return entry('gossip', [by, lis], `${n(s, by)} fills ${n(s, lis)} in on the ongoing cold war between ${n(s, a)} and ${n(s, b)}.`, lines, 1.1, { about: [a, b] });
        }
      }
    }
    if (day - c.lastDay > 7) { c.stage = 'dormant'; c.events.push({ day, type: 'dormant', summary: 'The feud goes quiet, but neither has forgotten.' }); }
  }
  return null;
}

function publicFight(s, rng, c, ctx, entry) {
  const { a, b } = c;
  const day = ctx.day;
  const others = ctx.people.filter(x => x !== a && x !== b);
  const witnesses = rng.sample(others, Math.min(others.length, rng.int(2, 5)));
  c.stage = 'public';
  c.witnesses = [...new Set([...c.witnesses, ...witnesses])];
  for (const w of witnesses) if (!c.knownBy.includes(w)) c.knownBy.push(w);
  const where = rng.pick(['the kitchen', 'the living room', 'the backyard']);
  const lines = [A(`It boils over in ${where}. ${witnesses.map(w => n(s, w)).join(', ')} ${witnesses.length > 1 ? 'are' : 'is'} right there.`),
    L(s, rng, a, `No, we're doing this right here, in front of everybody.`, { mood: 'angry' }),
    P(s, rng, a, 'accuse', { g: toYou(c.aSays) }), P(s, rng, b, 'defend'),
    L(s, rng, a, `—don't talk over me. Everybody in this house should know what you did ${dayRef(c, day)}.`, { mood: 'angry' }),
    P(s, rng, b, 'annoyed')];
  // Exposure: a angry person may blurt out something they know about the other.
  const secret = s.facts.find(f => !f.retired && knows(f, a) && f.holder === b && ['targetOf', 'alliance', 'power', 'promise'].includes(f.kind));
  let exposed = null;
  if (secret && rng.chance(0.4 + s.memory[a].params.boldness * 0.3)) {
    exposed = secret;
    for (const w of witnesses) learn(s, secret, w, a);
    const al = secret.kind === 'alliance' ? s.alliances.find(x => x.id === secret.allianceId) : null;
    lines.push(L(s, rng, a, al && al.members.includes(a) ? `You want everybody to know the truth? We had an alliance. ${al.name}. And you threw it away.` : `And while we're at it — ${factFor(s, secret, a)}. Yeah. Everybody heard that.`, { mood: 'angry' }));
    if (secret.kind === 'alliance') { const al = s.alliances.find(x => x.id === secret.allianceId); if (al) al.exposed = day; }
  }
  // Sides
  const sideNotes = [];
  for (const w of witnesses) {
    const lean = getRel(s, w, a).aff - getRel(s, w, b).aff + (bond(s, w, a).intimacy - bond(s, w, b).intimacy) / 2 + rng.normal(0, 8);
    if (Math.abs(lean) < 10) { lines.push(L(s, rng, w, rng.pick([`Okay, can everybody just breathe?`, `This is not the place.`, `Guys. The cameras.`]))); continue; }
    const side = lean > 0 ? a : b, against = side === a ? b : a;
    c.sides[w] = side;
    sideNotes.push(`${n(s, w)} backs ${n(s, side)}`);
    const sideLines = side === a
      ? [`${n(s, a)}'s got a point, ${n(s, b)}.`, `No, ${n(s, b)}, you did that. Everybody knows it.`, `Let ${n(s, a)} talk.`, `Honestly, ${n(s, b)}, just own it.`]
      : [`${n(s, a)}, that's enough. Seriously.`, `You're making it worse, ${n(s, a)}.`, `${n(s, b)} doesn't deserve this in front of everyone.`, `Can we not do this in the kitchen?`];
    const usedSide = (ctx._sideUsed ||= []);
    const pickLine = sideLines.find(x => !usedSide.includes(x)) || sideLines[0];
    usedSide.push(pickLine);
    lines.push(L(s, rng, w, pickLine));
    bondEvent(s, side, w, { intimacy: 4, strategic: 3 }, day, `${n(s, w)} defended ${n(s, side)} in the fight with ${n(s, against)}`, false);
    bondEvent(s, against, w, { betrayal: 6 }, day, `${n(s, w)} sided with ${n(s, side)} against ${n(s, against)}`, false);
  }
  const walker = tempOf(s, a) < tempOf(s, b) ? a : b;
  lines.push(A(`${n(s, walker)} storms off and slams the ${rng.pick(['bedroom', 'bathroom', 'storage room'])} door.`));
  bondEvent(s, a, b, { betrayal: 8, fun: -8 }, day, `public fight about how ${n(s, b)} ${c.cause.text}`);
  addGrudge(s, a, b, 15, c.cause.text.replace(n(s, a), 'them'), day); addGrudge(s, b, a, 18, 'blew up at them in front of the house', day);
  s.memory[a].mood = clamp(s.memory[a].mood - 20, -100, 100); s.memory[b].mood = clamp(s.memory[b].mood - 22, -100, 100);
  c.intensity = clamp(c.intensity + 12, 0, 100);
  // A shared enemy creates new partnerships.
  const team = Object.keys(c.sides).filter(w => c.sides[w] === a);
  if (team.length >= 1) for (const w of team) bondEvent(s, a, w, { strategic: 4 }, day, `bonded over a shared problem with ${n(s, b)}`);
  // Final Two deals and alliances strain.
  for (const al of alliancesOf(s, a)) if (al.members.includes(b)) shakeLoyalty(s, al, a, al.type === 'final2' ? -30 : -15, day, `${n(s, a)} and ${n(s, b)} blew up at each other`);
  bump(s, a, s.cast[a].social.likability > 60 ? 0.3 : -1.2, 'Public blowup');
  bump(s, b, s.cast[b].social.likability > 50 ? 0.6 : -0.6, 'Caught in a public fight');
  return entry('publicFight', [a, b, ...witnesses], `A huge fight breaks out in ${where} between ${n(s, a)} and ${n(s, b)} — ${n(s, a)} is still furious that ${n(s, b)} ${c.cause.text}${(() => { const more = [...new Set(c.causes.filter(x => x.aggrieved === a && x.full !== `${n(s, b)} ${c.cause.text}`).map(x => x.full))]; return more.length ? ` — and it's not just that anymore: ${more.join('; ')}` : ''; })()}. ${sideNotes.length ? sideNotes.join('; ') + '. ' : ''}${exposed ? `In the heat of it, ${n(s, a)} exposes that ${factText(s, exposed)}. ` : ''}${n(s, walker)} storms off.`, lines, 4.5, { tags: ['conflict', 'fight'], where });
}
const tempOf = (s, id) => s.cast[id].social.temperament;

// Called once per day by the scene engine; returns this day's conflict developments.
export function conflictDay(s, rng, ctx) {
  const out = [];
  ctx.used ||= {};
  const list = openConflicts(s).filter(c => !['dormant', 'resolved'].includes(c.stage)).sort((p, q) => q.intensity - p.intensity);
  for (const c of list.slice(0, 4)) {
    if (c.lastDay === ctx.day && c.events.length > 1) continue;
    if (!rng.chance(0.45 + c.intensity / 200)) continue;
    const e = beat(s, rng, c, ctx);
    if (e) out.push(e);
  }
  // Petty friction becomes a conflict when it keeps piling up.
  for (const a of ctx.people) {
    const ann = s.memory[a].annoy || {};
    for (const [b, v] of Object.entries(ann)) {
      if (v >= 20 && s.weekIndex >= 2 && isActive(s, b) && !conflictBetween(s, a, b)) {
        // Only friction with real incidents behind it becomes an argument.
        const incidents = wrongsBy(s, a, b, ctx.day).filter(e => e.kind === 'irritation');
        if (incidents.length) raiseConflict(s, a, b, 'personal', ctx.day, { severity: 15, incidents });
        ann[b] = 0;
      }
    }
  }
  return out;
}
