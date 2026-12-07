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
import { caseAgainst } from './case.js';
import { claimFirst } from '../narrative/registry.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const has = (s, id, t) => (s.cast[id]?.traits || []).includes(t);
const activeIds = (s) => Object.keys(s.hg).filter(id => s.hg[id].status === 'active');

function compWins(s, id) { const r = s.hg[id].record; return r.hoh.length + r.pov.length; }
function closeCount(s, id) { return activeIds(s).filter(x => x !== id && getRel(s, x, id).aff > 40).length; }
function weekFeeds(s) { return s.feeds.filter(f => f.week === s.weekIndex); }
function recentFeeds(s, days) { const d = s.socialDay || 0; return s.feeds.filter(f => f.day > d - days); }

// Every grounded reason the HOH has for nominating `t` — from the shared case (case.js), so the
// ceremony, the Diary Room, the feeds and the stats page all give the same explanation.
// Each: { kind, cat, w, priv (first person), pub [said to t's face], pred (third person) }
export function motivesFor(s, hoh, t) {
  return caseAgainst(s, hoh, t).map(c => ({ kind: c.kind, cat: c.cat, w: c.pw, priv: c.first, pub: [c.toYou], pred: c.pred, day: c.day }));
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
  const all = motivesFor(s, hoh, t);   // already ordered by the HOH's own priorities
  // The decision's own reason (from the HOH-night deliberation) stays the reason at the ceremony.
  const d = s.weekState?.deliberation;
  const decided = d && d.hoh === hoh ? d.options.find(o => o.id === t)?.reason : null;
  let top = (decided && all.find(m => m.kind === decided.kind)) || all[0];
  // Two nominees, two different reasons where the record allows it.
  if (ctx.avoid && top?.kind === ctx.avoid) top = all.find(m => m.kind !== ctx.avoid) || top;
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

// A short third-person version, for game logs and narration.
export function shortReason(s, m, t) {
  if (m.pred) return m.pred;
  if (m.kind === 'pawn' || m.kind === 'backdoorPawn') return `is using ${n(s, t)} as a pawn`;
  return `wants ${n(s, t)} out`;
}

// Decide every motive and every word of the ceremony at the moment it happens, so the game log,
// the feeds, the Diary Room and the episode all quote the same thing.
export function planCeremony(s, rng, hoh, nominees, plan, roles, ctx = {}) {
  const style = ceremonyStyle(s, hoh);
  const motives = {}, speeches = {};
  let firstKind = null;
  const order = nominees.slice().sort((a, b) => (roles[b] === 'target') - (roles[a] === 'target'));
  for (const id of order) {
    const role = roles[id] || 'second';
    const m = chooseMotive(s, hoh, id, role, { target: plan.target, realTarget: plan.target, avoid: firstKind });
    if (!firstKind && m.kind) firstKind = m.kind;
    motives[id] = { kind: m.kind, cat: m.cat, priv: m.priv, role, evidence: m.evidence || [] };
    // The speech is checked against the season's dialogue registry: an HOH doesn't give a speech
    // that was already given (by them or anyone) this season. Several ways of saying their real
    // public reason are tried; if none is new, they keep it to the formal words.
    const tries = [], hid = [];
    for (let k = 0; k < (s.fast ? 1 : 6); k++) { tries.push(publicReason(s, rng, hoh, id, m, style)); hid.push(!!publicReason.lastHidden); }
    const sp = s.fast ? tries[0] : claimFirst(s, tries, { src: 'ceremony', event: `cer:${s.weekIndex}:${hoh}:${id}`, speaker: hoh, day: s.weekState?.day, week: s.weekIndex });
    speeches[id] = sp || `I nominate ${s.cast[id]?.nickname}.`;
    motives[id].hidden = sp ? hid[tries.indexOf(sp)] : false;   // the public reason covers for a personal one
  }
  let targetMotive = null;
  if (plan.target) {
    const m = chooseMotive(s, hoh, plan.target, plan.backdoor ? 'backdoorTarget' : 'target', {});
    targetMotive = { kind: m.kind, cat: m.cat, priv: m.priv, evidence: m.evidence || [] };
    plan.reason = shortReason(s, m, plan.target);
    plan.motive = targetMotive;
    targetMotive.story = howItDeveloped(s, hoh, plan);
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
  const openings = []; for (let k = 0; k < (s.fast ? 1 : 4); k++) openings.push(ceremonyOpening(s, rng, hoh, nominees.length, style));
  const opening = s.fast ? openings[0] : (claimFirst(s, openings, { src: 'ceremony', event: `cer:${s.weekIndex}:${hoh}:open`, speaker: hoh, day: s.weekState?.day, week: s.weekIndex }) || `This is the nomination ceremony. It is my responsibility as Head of Household to nominate ${nominees.length === 1 ? 'one houseguest' : 'two houseguests'} for eviction.`);
  return { style, opening, motives, speeches, considered };
}

// How the decision developed, in the HOH's own words: who they talked to, what each said, whether
// the target changed, and (for a backdoor) why a backdoor and who is in on it.
export function howItDeveloped(s, hoh, plan) {
  const d = s.weekState?.deliberation;
  if (!d || d.hoh !== hoh) return [];
  const out = [], T = n(s, plan.target);
  for (const c of d.consults) {
    const A = n(s, c.ally);
    if (c.response === 'agree') out.push(c.allyReason && c.allyReason.kind !== 'numbers' ? `I ran ${n(s, c.target)} by ${A} on Day ${d.day}, and ${A} was all for it — for ${pronObj(s, c.ally)} own reasons. ${A} ${c.allyReason.pred}.` : `I ran ${n(s, c.target)} by ${A} on Day ${d.day}, and ${A} didn't argue.`);
    else if (c.response === 'oppose') out.push(`${A} pushed back hard on ${n(s, c.target)}${c.alt ? ` and wanted ${n(s, c.alt.id)} instead${c.alt.reason ? `, because ${A} ${c.alt.reason.pred}` : ''}` : ''}.`);
    else if (c.response === 'fake') out.push(`${A} said all the right things about ${n(s, c.target)}. I'm not totally sure ${A} meant it.`);
    else out.push(`${A} wasn't sold on ${n(s, c.target)}. I listened.`);
  }
  if (!d.changed && d.lean !== plan.target && s.cast[d.lean]) out.push((s.weekState?.immune || []).includes(d.lean) ? `I spent the first night planning around ${n(s, d.lean)}. Then ${n(s, d.lean)} ended up safe, so I had to start over.` : `I spent the first night planning around ${n(s, d.lean)}. I slept on it, and by the morning it was ${T}.`);
  if (d.changed) out.push(`I went into this week set on ${n(s, d.changed.from)}. ${n(s, d.changed.by)} changed my mind, and that's why it's ${n(s, d.changed.to)}.`);
  if (plan.backdoor && plan.backdoorWhy?.length) out.push(`Why a backdoor? Because ${plan.backdoorWhy[0]}.${plan.support?.length ? ` ${plan.support.map(x => n(s, x)).join(' and ')} ${plan.support.length > 1 ? 'are' : 'is'} in on it.` : ''} If the Veto gets used, ${T} goes up. Until then, ${T} can't know.`);
  else if (d.backdoorConsidered) out.push(`I thought about backdooring ${n(s, d.backdoorConsidered.target)}. I decided against it — ${d.backdoorConsidered.rejected}.`);
  return out;
}
function pronObj(s, id) { return ({ M: 'his', F: 'her' })[s.cast[id]?.gender] || 'their'; }
