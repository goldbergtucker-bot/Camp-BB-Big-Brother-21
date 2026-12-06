// Everyday life in Camp BB: interest-driven activities, personal storytelling, group dynamics,
// emotional moments and romance. Who does what comes from each person's interests, mood and
// relationships; a novelty memory keeps the same people from doing the same thing every day.
import { clamp } from '../core/util.js';
import { getRel } from './relationships.js';
import { bond, bondEvent, classify, addInsideJoke } from './bonds.js';
import { raiseConflict } from './conflicts.js';
import { phrase } from '../narrative/phrases.js';
import { say } from '../narrative/voice.js';
import { bump } from '../analytics/popularity.js';
import { activeIds, rankTargets } from '../game/minds.js';
import { alliancesOf } from './alliances.js';
import { myFamily } from './profile.js';
import { seen, note, pairKey } from './ledger.js';

const n = (s, id) => s.cast[id].nickname;
const prof = (s, id) => s.profiles?.[id];
const L = (s, rng, id, t, o) => ({ sp: id, t: say(s, rng, id, t, { bare: true, ...o }) });
const P = (s, rng, id, intent, vars) => ({ sp: id, t: phrase(s, rng, id, intent, vars) });
const A = (t) => ({ sp: null, t });
const likes = (s, id, k) => (prof(s, id)?.interests || []).includes(k);
const has = (s, id, t) => s.cast[id].traits.includes(t);
const PRON = { M: ['him', 'his', 'he'], F: ['her', 'her', 'she'], NB: ['them', 'their', 'they'] };
const pr = (s, id, i) => (PRON[s.cast[id].gender] || PRON.NB)[i];

function novelty(s, key, ids, day) {
  const nv = (s.novelty ||= {});
  let pen = 0;
  for (const id of ids) { const last = nv[id + ':' + key]; if (last != null) pen += Math.max(0, 3 - (day - last)) / 3; }
  return Math.max(0.08, 1 - pen / Math.max(1, ids.length));
}
function mark(s, key, ids, day) { for (const id of ids) (s.novelty ||= {})[id + ':' + key] = day; }

// Pick companions for an activity: people they enjoy, who share the interest.
function companions(s, rng, host, pool, k, interest) {
  const cands = pool.filter(x => x !== host);
  return rng.sample(cands, Math.min(k, cands.length), x => Math.max(0.15, 1 + getRel(s, host, x).aff / 30 + bond(s, host, x).fun / 25 + (likes(s, x, interest) ? 2 : 0) - (s.memory[x].mood < -40 ? 0.8 : 0)));
}
const loudest = (s, ids) => ids.slice().sort((a, b) => (s.cast[b].social.social + (has(s, b, 'outgoing') ? 20 : 0)) - (s.cast[a].social.social + (has(s, a, 'outgoing') ? 20 : 0)))[0];
const quietest = (s, ids) => ids.slice().sort((a, b) => (s.cast[a].social.social + (has(s, a, 'shy') || has(s, a, 'introverted') ? -25 : 0)) - (s.cast[b].social.social + (has(s, b, 'shy') || has(s, b, 'introverted') ? -25 : 0)))[0];

// Sometimes a light conversation drifts into the game, the way real feeds do.
function drift(s, rng, ctx, ids) {
  if (!rng.chance(0.22) || !ctx.hoh) return [];
  const a = rng.pick(ids), b = rng.pick(ids.filter(x => x !== a)) || a;
  const lines = [];
  if (ctx.phase === 'preNoms') lines.push(L(s, rng, a, `Okay, real question. Who do we think ${n(s, ctx.hoh)} puts up?`), P(s, rng, b, 'deflect'), A(`The table goes quiet for a second. Someone changes the subject.`));
  else if (ctx.phase === 'campaign' && ctx.noms.length) lines.push(L(s, rng, a, `Is it weird that ${ctx.noms.map(x => n(s, x)).join(' and ')} ${ctx.noms.includes(b) ? '' : 'are '}not here right now?`.replace(/ {2}/, ' ')), P(s, rng, b, 'topicChange'));
  else lines.push(L(s, rng, a, `What do you think the next comp is? I'm praying it's not a wall.`), P(s, rng, b, 'unsure'));
  return lines;
}

// ------------------------------------------------------------------ Activities
const ACT = {};

ACT.chess = { size: [2, 2], where: ['the lounge', 'the kitchen table', 'the backyard table'], interest: 'chess',
  play(s, rng, ctx, [a, b]) {
    const sa = s.cast[a].comp.mental + rng.normal(0, 18), sb = s.cast[b].comp.mental + rng.normal(0, 18);
    const [w, l] = sa >= sb ? [a, b] : [b, a];
    const opening = rng.pick(["a Sicilian that turns into chaos by move ten", "the Queen's Gambit, which " + n(s, a) + " insists on explaining", "a slow, cagey game where nobody trades anything", "a speed game with a kitchen timer", "a game played with the chess set Big Brother left in the storage room, missing a knight (replaced with a salt shaker)"]);
    const lines = [A(`${n(s, a)} and ${n(s, b)} are playing chess — ${opening}.`), P(s, rng, a, 'tease', { n: n(s, b) }), P(s, rng, b, rng.chance(0.5) ? 'annoyed' : 'laugh'), A(`${n(s, w)} wins in ${rng.int(18, 52)} moves.`), P(s, rng, w, 'winGame'), P(s, rng, l, 'loseGame')];
    return { lines, summary: `${n(s, a)} and ${n(s, b)} play chess (${opening.split(',')[0]}); ${n(s, w)} wins and ${n(s, l)} wants a rematch.`, fun: 5, winner: w };
  } };
ACT.cards = { size: [3, 4], where: ['the kitchen table', 'the lounge', 'the backyard table'], interest: 'cards',
  play(s, rng, ctx, g) {
    const game = rng.pick(['Spades', 'Rummy', 'Uno', 'Egyptian Rat Screw', 'Speed', 'Cheat', 'Hearts', 'poker for slop-bowl IOUs']);
    const cheater = g.find(x => s.cast[x].social.deception > 65);
    const w = g.slice().sort((a, b) => (s.cast[b].comp.mental + rng.normal(0, 25)) - (s.cast[a].comp.mental + rng.normal(0, 25)))[0];
    const lines = [A(`${g.map(x => n(s, x)).join(', ')} are playing ${game} at the table.`), P(s, rng, loudest(s, g), 'tease', { n: n(s, rng.pick(g.filter(x => x !== loudest(s, g)))) })];
    if (cheater && rng.chance(0.45)) { const acc = rng.pick(g.filter(x => x !== cheater)); lines.push(L(s, rng, acc, `${n(s, cheater)}, I SAW that. Put the card back.`), P(s, rng, cheater, 'defend'), A('Everyone laughs. Nobody believes the defense.')); (s.memory[acc].annoy ||= {})[cheater] = ((s.memory[acc].annoy[cheater]) || 0) + 1; }
    lines.push(...drift(s, rng, ctx, g));
    lines.push(A(`${n(s, w)} wins the game.`), P(s, rng, w, 'winGame'), P(s, rng, rng.pick(g.filter(x => x !== w)), 'loseGame'));
    return { lines, summary: `${g.map(x => n(s, x)).join(', ')} play ${game}; ${n(s, w)} wins${cheater && lines.some(l => l.t.includes('SAW')) ? `, and ${n(s, cheater)} gets caught cheating` : ''}.`, fun: 4, winner: w };
  } };
ACT.boardGames = { size: [3, 6], where: ['the living room floor', 'the kitchen table'], interest: 'boardGames',
  play(s, rng, ctx, g) {
    const game = rng.pick(['a homemade version of Clue using the house\'s rooms', 'Monopoly with half the money missing', 'a camp-themed board game from the storage room', 'Pictionary on the back of a cereal box', 'a trivia board game where nobody knows the answers']);
    const sore = g.find(x => s.cast[x].social.temperament < 35);
    const lines = [A(`${g.map(x => n(s, x)).join(', ')} are playing ${game}.`), P(s, rng, loudest(s, g), 'tease', { n: n(s, quietest(s, g)) }), P(s, rng, quietest(s, g), 'laugh')];
    if (sore && rng.chance(0.4)) lines.push(L(s, rng, sore, `That's not even how the rules work!`), P(s, rng, rng.pick(g.filter(x => x !== sore)), 'annoyed'), A(`It takes five minutes to agree on the rules.`));
    lines.push(...drift(s, rng, ctx, g));
    const w = rng.pick(g); lines.push(A(`${n(s, w)} wins.`), P(s, rng, w, 'winGame'));
    return { lines, summary: `${g.map(x => n(s, x)).join(', ')} play ${game}. ${sore && lines.some(l => l.t.includes('rules')) ? `${n(s, sore)} disputes the rules. ` : ''}${n(s, w)} wins.`, fun: 5 };
  } };
ACT.pool = { size: [2, 4], where: ['the pool table'], interest: 'pool',
  play(s, rng, ctx, g) {
    const [a, b] = g;
    const w = (s.cast[a].comp.skill + rng.normal(0, 20)) > (s.cast[b].comp.skill + rng.normal(0, 20)) ? a : b;
    const trick = rng.chance(0.35);
    const lines = [A(`${g.map(x => n(s, x)).join(' and ')} are shooting pool.`), trick ? L(s, rng, w, `Watch this. Bank shot, corner pocket, off the eight.`) : P(s, rng, a, 'tease', { n: n(s, b) }), trick ? A(`It actually goes in. ${g.length > 2 ? 'The others' : n(s, w === a ? b : a)} groans.`) : P(s, rng, b, 'laugh'), A(`${n(s, w)} sinks the eight ball.`), P(s, rng, w, 'winGame')];
    return { lines, summary: `${g.map(x => n(s, x)).join(' and ')} shoot pool${trick ? `; ${n(s, w)} pulls off a ridiculous trick shot` : ''}. ${n(s, w)} wins.`, fun: 4 };
  } };
ACT.wordGames = { size: [3, 6], where: ['the living room', 'the backyard couches', 'the Campfire room'], interest: 'wordGames',
  play(s, rng, ctx, g) {
    const kind = rng.int(0, 3);
    const host = loudest(s, g);
    if (kind === 0) {
      const q = rng.pick(['fight one bear-sized raccoon or fifty raccoon-sized bears', 'only eat slop for a week or never eat pizza again', 'be Have-Not all summer or never win a comp', 'have the Nightmare Power or the Panic Power', 'live in Camp Comeback or the HOH room with no shower']);
      const [x, y] = rng.sample(g.filter(i => i !== host), 2);
      return { lines: [L(s, rng, host, `Would you rather ${q}?`), L(s, rng, x, rng.pick(['The first one. Easy.', 'Second one, obviously.', "That's a horrible question. The first one."])), P(s, rng, y || x, 'disagree'), A('This turns into a twenty-minute debate.'), P(s, rng, host, 'laugh')], summary: `${n(s, host)} starts a round of Would You Rather (${q}) with ${g.filter(i => i !== host).map(i => n(s, i)).join(', ')}; it turns into a twenty-minute debate.`, fun: 5 };
    }
    if (kind === 1) {
      const target = rng.pick(g);
      const word = n(s, rng.pick(ctx.people));
      return { lines: [A(`They're playing Heads Up with sticky notes. ${n(s, target)} has "${word}" stuck to ${pr(s, target, 1)} forehead.`), L(s, rng, target, `Am I... a person in this house?`), L(s, rng, host, `Yes!`), L(s, rng, target, `Am I annoying?`), A('Total silence, then the whole group loses it.'), P(s, rng, target, 'laugh')], summary: `${g.map(i => n(s, i)).join(', ')} play Heads Up with sticky notes; ${n(s, target)} has to guess "${word}" and asks if they're annoying.`, fun: 6 };
    }
    if (kind === 2) {
      const reveal = rng.pick(g);
      const stmt = rng.pick(['been kicked out of a restaurant', 'cried at a commercial this month', 'lied about my age', 'gotten a tattoo I regret', 'texted the wrong person something really bad', 'pretended to be sick to skip a wedding']);
      return { lines: [L(s, rng, host, `Never have I ever ${stmt}.`), A(`${n(s, reveal)} slowly puts a finger down.`), P(s, rng, rng.pick(g.filter(i => i !== reveal)) || host, 'question'), L(s, rng, reveal, `Okay, so — it's a long story.`), A(`It is, in fact, a long story. Everyone is crying laughing by the end.`)], summary: `During Never Have I Ever, ${n(s, reveal)} admits to having ${stmt} and has to tell the whole story.`, fun: 6, intimacyTo: reveal };
    }
    return { lines: [A(`${g.map(i => n(s, i)).join(', ')} play Contact — a word game where ${n(s, host)} gives the first letter and everyone else races to guess the word.`), L(s, rng, host, `My word starts with "S."`), L(s, rng, rng.pick(g.filter(i => i !== host)), `Is it... something you eat as a Have-Not?`), L(s, rng, host, `It is NOT slop.`), A(`It was slop.`)], summary: `${g.map(i => n(s, i)).join(', ')} play a word game called Contact; the word was, inevitably, "slop."`, fun: 4 };
  } };
ACT.trivia = { size: [2, 5], where: ['the kitchen counter', 'the backyard couches'], interest: 'trivia',
  play(s, rng, ctx, g) {
    const host = g.slice().sort((a, b) => s.cast[b].comp.mental - s.cast[a].comp.mental)[0];
    const others = g.filter(x => x !== host);
    // Quiz each other on what they've learned about each other in the house.
    const told = [];
    for (const x of ctx.people) for (const st of (s.disclosures?.[x] || [])) if (st.to.some(t => g.includes(t))) told.push({ x, st });
    if (told.length && rng.chance(0.6)) {
      const { x, st } = rng.pick(told);
      const knower = others.find(o => st.to.includes(o));
      return { lines: [L(s, rng, host, `New game: how well do you know the house. ${n(s, x)} — what's ${pr(s, x, 1)} story about ${st.topic}?`), knower ? L(s, rng, knower, `Oh, I know this one! ${st.text.slice(0, 80)}${st.text.length > 80 ? '…' : ''}`) : P(s, rng, others[0], 'unsure'), P(s, rng, host, knower ? 'agree' : 'tease', { n: n(s, others[0]) })], summary: `${n(s, host)} quizzes ${others.map(o => n(s, o)).join(', ')} on how well they know the other houseguests${knower ? `; ${n(s, knower)} remembers ${n(s, x)}'s story` : ''}.`, fun: 5 };
    }
    return { lines: [L(s, rng, host, `Okay, I'm quizzing you for the next memory comp. What day did ${ctx.lastEvicted ? n(s, ctx.lastEvicted) + ' leave' : 'we move in'}?`), P(s, rng, others[0], 'unsure'), L(s, rng, host, `Wrong. You'd be out. Study.`), P(s, rng, others[0], 'annoyed')], summary: `${n(s, host)} drills ${others.map(o => n(s, o)).join(', ')} on house timeline trivia to prep for a memory competition.`, fun: 3, strategic: 2 };
  } };
ACT.cooking = { size: [2, 4], where: ['the kitchen'], interest: 'cooking',
  play(s, rng, ctx, g) {
    const cook = g[0];
    const p = prof(s, cook);
    const signature = (p?.stories || []).find(x => /jollof|enchilada|cook|kitchen/i.test(x.text));
    const dish = signature ? (/jollof/i.test(signature.text) ? 'jollof rice "like my mom\'s — almost"' : /enchilada/i.test(signature.text) ? 'enchiladas for the whole house' : rng.pick(['a giant pot of chili', 'breakfast tacos'])) : rng.pick(['chicken stir fry', 'a pasta bake', 'breakfast tacos', 'turkey burgers', 'fried rice with whatever was left in the fridge', 'pancakes in the shape of every houseguest\'s initial', 'a mystery casserole']);
    const disaster = rng.chance(0.2);
    const hn = ctx.people.filter(x => ctx.haveNots.includes(x));
    const lines = [A(`${n(s, cook)} is making ${dish}${g.length > 1 ? `, with ${g.slice(1).map(x => n(s, x)).join(' and ')} helping (mostly taste-testing)` : ''}.`)];
    if (disaster) lines.push(A('Smoke. The fire alarm goes off.'), P(s, rng, g[1] || cook, 'laugh'), L(s, rng, cook, `It's fine! It's charred. That's a flavor.`));
    else lines.push(L(s, rng, g[1] || cook, `Okay, that smells incredible.`), L(s, rng, cook, rng.pick([`Five more minutes. Nobody touch anything.`, `Wait till you taste it.`, `I made extra. Don't tell anyone.`])));
    if (hn.length) lines.push(L(s, rng, hn[0], `Some of us are eating slop and smelling that. Just so everyone knows.`), L(s, rng, cook, `I'm saving you a plate for Thursday. Promise.`));
    for (const x of g.slice(1)) bondEvent(s, x, cook, { fun: 3 }, ctx.day, null);
    if (hn.length) bondEvent(s, hn[0], cook, { intimacy: 2, fun: 2 }, ctx.day, `${n(s, cook)} saved a plate for ${n(s, hn[0])}`);
    bump(s, cook, 0.25, 'Cooked for the house');
    return { lines, summary: `${n(s, cook)} cooks ${dish}${disaster ? ' and sets off the fire alarm' : ''}${hn.length ? `; Have-Not ${n(s, hn[0])} suffers through the smell` : ''}.`, fun: 3 };
  } };
ACT.baking = { size: [1, 3], where: ['the kitchen'], interest: 'baking',
  play(s, rng, ctx, g) {
    const b = g[0];
    const what = rng.pick(['banana bread', 'cookies from a recipe written on a cereal box', 'a birthday cake for someone\'s family member back home', 'brownies that are 40% chocolate chips']);
    return { lines: [A(`${n(s, b)} is baking ${what}.`), L(s, rng, g[1] || b, `Is that for everyone or just for people you like?`), L(s, rng, b, rng.pick([`Depends how the next vote goes.`, `Everyone. Even you.`, `Mostly for me.`]))], summary: `${n(s, b)} bakes ${what}${g.length > 1 ? ` and ${n(s, g[1])} hovers waiting for the first piece` : ''}.`, fun: 3 };
  } };
ACT.workout = { size: [2, 4], where: ['the backyard gym', 'the backyard'], interest: 'workout',
  play(s, rng, ctx, g) {
    const challenge = rng.pick(['a plank contest', 'a push-up challenge', 'backyard sprints', 'a wall-sit to "train for endurance comps"', 'a sandbag circuit']);
    const w = g.slice().sort((a, b) => (s.cast[b].comp.endurance + rng.normal(0, 15)) - (s.cast[a].comp.endurance + rng.normal(0, 15)))[0];
    const quit = g.find(x => x !== w);
    const lines = [A(`${g.map(x => n(s, x)).join(', ')} are doing ${challenge}.`), L(s, rng, quit, rng.pick([`My legs are shaking. Is that normal?`, `I'm done. I'm dead. Bury me by the pool.`, `This is what the endurance comp is going to feel like, isn't it?`])), P(s, rng, w, 'winGame')];
    if (g.length > 2 && rng.chance(0.4)) lines.push(L(s, rng, g[2], `Everybody watching us right now is writing our names down as comp threats.`), P(s, rng, w, 'deflect'));
    return { lines, summary: `${g.map(x => n(s, x)).join(', ')} do ${challenge} in the backyard; ${n(s, w)} outlasts everyone${g.length > 2 ? ' — which does not go unnoticed' : ''}.`, fun: 3, threat: w };
  } };
ACT.yoga = { size: [2, 4], where: ['the backyard'], interest: 'yoga',
  play(s, rng, ctx, g) {
    const teacher = g.find(x => likes(s, x, 'yoga')) || g[0];
    const fall = rng.pick(g.filter(x => x !== teacher));
    return { lines: [A(`${n(s, teacher)} is leading a sunrise yoga session for ${g.filter(x => x !== teacher).map(x => n(s, x)).join(', ')}.`), L(s, rng, teacher, `And breathe in... and let go of the eviction vote...`), A(`${n(s, fall)} topples over during tree pose.`), P(s, rng, fall, 'laugh')], summary: `${n(s, teacher)} leads a yoga session; ${n(s, fall)} falls over during tree pose.`, fun: 4 };
  } };
ACT.swimming = { size: [2, 5], where: ['the pool'], interest: 'swimming',
  play(s, rng, ctx, g) {
    const [a, b] = g;
    const bit = rng.int(0, 2);
    if (bit === 0 && g.length >= 4) return { lines: [A(`A chicken fight breaks out in the pool: ${n(s, g[0])} on ${n(s, g[1])}'s shoulders versus ${n(s, g[2])} on ${n(s, g[3])}'s.`), A(`${n(s, g[2])} and ${n(s, g[3])} go under.`), P(s, rng, g[0], 'winGame'), P(s, rng, g[2], 'loseGame')], summary: `${g.map(x => n(s, x)).join(', ')} have a chicken fight in the pool; ${n(s, g[0])} and ${n(s, g[1])} win.`, fun: 6 };
    return { lines: [A(`${n(s, a)} and ${n(s, b)} float in the pool on the same inflatable.`), L(s, rng, a, `If you could swim out of here right now, would you?`), L(s, rng, b, rng.pick(['No. Maybe. On a slop day, yes.', 'Only for a cheeseburger.', 'Not until I win something.'])), P(s, rng, a, 'laugh')], summary: `${n(s, a)} and ${n(s, b)} float in the pool talking about whether they'd escape.`, fun: 4 };
  } };
ACT.sunbathing = { size: [2, 4], where: ['the backyard loungers'], interest: 'sunbathing',
  play(s, rng, ctx, g) {
    const burnt = rng.pick(g);
    return { lines: [A(`${g.map(x => n(s, x)).join(', ')} are tanning on the loungers.`), L(s, rng, g[1], `${n(s, burnt)}, you're turning the color of the HOH room carpet.`), P(s, rng, burnt, 'annoyed'), A('Nobody moves. Nobody reapplies.')], summary: `${g.map(x => n(s, x)).join(', ')} tan in the backyard; ${n(s, burnt)} is getting badly sunburned.`, fun: 3 };
  } };
ACT.singing = { size: [2, 5], where: ['the backyard', 'the Campfire room', 'the bathroom (best acoustics)'], interest: 'singing',
  play(s, rng, ctx, g) {
    const lead = g.find(x => likes(s, x, 'singing')) || g[0];
    const subject = ctx.lastEvicted ? `${n(s, ctx.lastEvicted)}'s exit` : ctx.haveNots.length ? 'the Have-Nots and their slop' : 'the snoring in the Lakeside room';
    return { lines: [A(`${n(s, lead)} is making up a camp song about ${subject}. ${g.filter(x => x !== lead).map(x => n(s, x)).join(' and ')} join in on harmonies.`), L(s, rng, lead, `"Oh, Camp BB, where the slop runs free..."`), P(s, rng, rng.pick(g), 'laugh'), A('The song gets a second verse, then a third. Big Brother tells them to stop singing.')], summary: `${n(s, lead)} leads an original camp song about ${subject}; Big Brother eventually tells them to stop singing.`, fun: 5 };
  } };
ACT.dancing = { size: [2, 5], where: ['the living room', 'the backyard'], interest: 'dancing',
  play(s, rng, ctx, g) {
    const chore = g.find(x => likes(s, x, 'dancing')) || g[0];
    return { lines: [A(`${n(s, chore)} is choreographing a dance with ${g.filter(x => x !== chore).map(x => n(s, x)).join(', ')} — "for when one of us wins HOH."`), L(s, rng, chore, `Five, six, seven, eight — no, the OTHER left!`), P(s, rng, rng.pick(g.filter(x => x !== chore)), 'laugh')], summary: `${n(s, chore)} choreographs an HOH victory dance with ${g.filter(x => x !== chore).map(x => n(s, x)).join(', ')}.`, fun: 5 };
  } };
ACT.crafts = { size: [2, 4], where: ['the Campfire room', 'the kitchen table'], interest: 'crafts',
  play(s, rng, ctx, g) {
    const craft = rng.int(0, 2);
    const maker = g.find(x => likes(s, x, 'crafts')) || g[0];
    const other = g.find(x => x !== maker);
    if (craft === 0) return { lines: [A(`${n(s, maker)} is making friendship bracelets out of yarn from the storage room, very summer camp.`), L(s, rng, maker, `${n(s, other)}, this one's yours. Don't lose it.`), P(s, rng, other, 'laugh'), A(`${n(s, other)} puts it on immediately.`)], summary: `${n(s, maker)} makes friendship bracelets and gives one to ${n(s, other)}.`, fun: 4, intimacy: 4, pair: [maker, other] };
    if (craft === 1) {
      const badge = rng.pick(['Most Likely to Cry at a Veto Meeting', 'Best Slop Chef', 'Loudest Snorer', 'Certified Floater', 'Camp Gossip', 'Lights-Out Rebel']);
      const rec = rng.pick(ctx.people.filter(x => x !== maker));
      return { lines: [A(`${n(s, maker)} is drawing merit badges for everyone.`), L(s, rng, maker, `${n(s, rec)} gets "${badge}."`), P(s, rng, g.find(x => x !== maker) || maker, 'laugh')], summary: `${n(s, maker)} hands out homemade merit badges; ${n(s, rec)} gets "${badge}."`, fun: 4 };
    }
    return { lines: [A(`${n(s, maker)} is sketching a portrait of ${n(s, other)} on a paper plate.`), L(s, rng, other, `Do I really look like that?`), L(s, rng, maker, `Artistic interpretation.`), P(s, rng, other, 'laugh')], summary: `${n(s, maker)} draws a portrait of ${n(s, other)} on a paper plate.`, fun: 4, intimacy: 2, pair: [maker, other] };
  } };
ACT.storytelling = { size: [3, 6], where: ['the Campfire room (lights off)'], interest: 'storytelling',
  play(s, rng, ctx, g) {
    const teller = g.find(x => likes(s, x, 'storytelling')) || loudest(s, g);
    const story = rng.pick(['the counselor who never left Camp BB', 'the hook-handed raccoon of the Lakeside room', 'the houseguest who was evicted in 1997 and still haunts the storage room', 'the Have-Not who ate the slop and became the slop']);
    const scared = quietest(s, g.filter(x => x !== teller));
    return { lines: [A(`Lights off in the Campfire room. ${n(s, teller)} is telling a ghost story about ${story}.`), L(s, rng, teller, `...and that's why you never, EVER go into the storage room alone after midnight.`), A(`Someone bangs on the wall. ${n(s, scared)} screams.`), P(s, rng, scared, 'annoyed'), P(s, rng, teller, 'laugh')], summary: `${n(s, teller)} tells a ghost story about ${story} in the Campfire room; ${n(s, scared)} screams when someone bangs the wall.`, fun: 6 };
  } };
ACT.pranks = { size: [2, 3], where: ['the bedrooms'], interest: 'pranks',
  play(s, rng, ctx, g) {
    const pr0 = g.find(x => likes(s, x, 'pranks')) || g[0];
    const victim = rng.pick(ctx.people.filter(x => !g.includes(x))) || g[1];
    const prank = rng.pick(['short-sheet their bed', 'hide every one of their left shoes', 'replace their pillow with a bag of slop', 'put googly eyes on everything they own']);
    const mad = s.cast[victim].social.temperament < 40;
    const lines = [A(`${g.map(x => n(s, x)).join(' and ')} sneak into the bedroom to ${prank} — target: ${n(s, victim)}.`), A(`Later, ${n(s, victim)} finds it.`), mad ? P(s, rng, victim, 'annoyed') : P(s, rng, victim, 'laugh')];
    if (mad) { (s.memory[victim].annoy ||= {})[pr0] = ((s.memory[victim].annoy[pr0]) || 0) + 4; } else bondEvent(s, victim, pr0, { fun: 3 }, ctx.day, null);
    return { lines, summary: `${g.map(x => n(s, x)).join(' and ')} prank ${n(s, victim)} (they ${prank}). ${mad ? `${n(s, victim)} is not amused.` : `${n(s, victim)} thinks it's hilarious.`}`, fun: 5 };
  } };
ACT.basketball = { size: [2, 4], where: ['the backyard court'], interest: 'basketball',
  play(s, rng, ctx, g) {
    const w = g.slice().sort((a, b) => (s.cast[b].comp.skill + rng.normal(0, 20)) - (s.cast[a].comp.skill + rng.normal(0, 20)))[0];
    return { lines: [A(`${g.map(x => n(s, x)).join(', ')} play H-O-R-S-E on the backyard hoop.`), L(s, rng, w, `Off the HOH window, nothing but net.`), A(`It hits the window. Big Brother is not happy.`), P(s, rng, w, 'winGame')], summary: `${g.map(x => n(s, x)).join(', ')} play H-O-R-S-E; ${n(s, w)} wins after nearly hitting the HOH window.`, fun: 4 };
  } };
ACT.makeovers = { size: [2, 3], where: ['the bathroom', 'the HOH bathroom'], interest: 'makeovers',
  play(s, rng, ctx, g) {
    const artist = g.find(x => likes(s, x, 'makeovers')) || g[0];
    const sub = g.find(x => x !== artist);
    return { lines: [A(`${n(s, artist)} is giving ${n(s, sub)} a full makeover.`), L(s, rng, artist, `Hold still. I'm doing a cut crease. You don't know what that is. Hold still.`), L(s, rng, sub, `Will I look like a winner?`), L(s, rng, artist, `You'll look like a jury member. A hot one.`), P(s, rng, sub, 'laugh')], summary: `${n(s, artist)} gives ${n(s, sub)} a full makeover in the bathroom.`, fun: 4, intimacy: 3, pair: [artist, sub] };
  } };

// ------------------------------------------------------------------ Personal storytelling
function storyResponse(s, rng, listener, teller, st) {
  const style = s.cast[listener];
  if (st.depth >= 3) {
    if (has(s, listener, 'friendly') || has(s, listener, 'loyal') || style.social.likability > 60) return [P(s, rng, listener, 'sympathy'), L(s, rng, listener, `Thank you for telling me that. I mean it.`)];
    if (has(s, listener, 'shy') || has(s, listener, 'introverted') || has(s, listener, 'awkward')) return [P(s, rng, listener, 'sympathy'), { sp: null, t: `${n(s, listener)} doesn't say much — just stays.` }];
    return [P(s, rng, listener, 'sympathy'), P(s, rng, listener, 'question')];
  }
  const funnyTopic = ['embarrassing', 'childhood', 'dating', 'hobby'].includes(st.topic);
  if (funnyTopic && (has(s, listener, 'funny') || has(s, listener, 'playful'))) return [P(s, rng, listener, 'laugh'), P(s, rng, listener, 'question')];
  if (funnyTopic) return [P(s, rng, listener, rng.chance(0.6) ? 'laugh' : 'question')];
  return [P(s, rng, listener, st.depth >= 2 ? 'sympathy' : 'question')];
}

export function personalTalk(s, rng, ctx, opts = {}) {
  const pool = ctx.people;
  const teller = opts.teller || rng.weighted(pool, x => 0.5 + s.cast[x].social.social / 60 + (has(s, x, 'outgoing') ? 0.6 : 0));
  const stories = prof(s, teller)?.stories || [];
  const listeners = opts.listeners || [rng.weighted(pool.filter(x => x !== teller), x => Math.max(0.2, 1 + getRel(s, teller, x).aff / 25 + bond(s, teller, x).intimacy / 15))].filter(Boolean);
  if (!listeners.length || !stories.length) return null;
  const closeness = Math.min(...listeners.map(l => bond(s, teller, l).intimacy + getRel(s, teller, l).aff / 3));
  const maxDepth = closeness > 40 || (ctx.lateNight && closeness > 25) ? 3 : closeness > 15 || ctx.day <= 4 ? 2 : 1;
  const told = (s.disclosures ||= {})[teller] || [];
  const fresh = stories.filter(st => st.depth <= maxDepth && !told.some(t => t.id === st.id && listeners.every(l => t.to.includes(l))));
  if (!fresh.length) return null;
  const st = rng.weighted(fresh, x => (x.depth === 3 ? 0.6 : 1) * (ctx.day <= 5 && x.depth === 1 ? 2 : 1));
  const opener = { childhood: 'When I was a kid', family: 'So my family', career: 'Back home, at work', embarrassing: 'Okay, embarrassing story', dating: 'My dating life is a disaster', insecurity: 'Can I tell you something I don\'t really talk about?', hardship: 'I don\'t tell a lot of people this', ambition: 'You want to know what I actually want?', hobby: 'Okay, nerd confession' }[st.topic] || 'Can I tell you something?';
  const lines = [A(listeners.length > 1 ? `${n(s, teller)} is telling ${listeners.map(l => n(s, l)).join(', ')} a story ${ctx.lateNight ? 'late at night' : ''}.` : `${n(s, teller)} and ${n(s, listeners[0])} are talking ${ctx.lateNight ? 'in the dark' : 'one-on-one'}.`)];
  lines.push(L(s, rng, teller, `${opener}... ${st.text.charAt(0).toLowerCase() === st.text.charAt(0) || /^I\b|^My\b/.test(st.text) ? st.text : st.text}`, { mood: st.depth >= 3 ? 'sad' : 'neutral' }));
  for (const l of listeners.slice(0, 3)) lines.push(...storyResponse(s, rng, l, teller, st));
  // Listener may relate with their own story (conversations go both ways).
  const relater = listeners.find(l => (prof(s, l)?.stories || []).some(x => x.topic === st.topic && x.id !== st.id));
  if (relater && rng.chance(0.5)) {
    const mine = prof(s, relater).stories.find(x => x.topic === st.topic);
    if (mine && mine.depth <= maxDepth) {
      lines.push(L(s, rng, relater, `I get that. ${mine.text}`));
      record(s, relater, mine, [teller], ctx.day);
      bondEvent(s, teller, relater, { intimacy: 3 * mine.depth }, ctx.day, `${n(s, relater)} shared their own ${mine.topic} story with ${n(s, teller)}`);
    }
  }
  if (rng.chance(0.3)) lines.push(P(s, rng, rng.pick([teller, ...listeners]), st.depth >= 3 ? 'comfort' : 'topicChange'));
  record(s, teller, st, listeners, ctx.day);
  for (const l of listeners) bondEvent(s, teller, l, { intimacy: 3 + st.depth * 4, fun: st.depth === 1 ? 2 : 0 }, ctx.day, `${n(s, teller)} told ${n(s, l)} about ${st.topic === 'hardship' || st.topic === 'insecurity' ? 'something personal' : 'their ' + st.topic}`, true, st.depth >= 3 ? 0.8 : 0.6);
  if (st.depth >= 3) bump(s, teller, 0.6, 'Opened up about something personal');
  return { type: 'personal', topic: st.topic, who: [teller, ...listeners], where: ctx.lateNight ? 'late night' : 'house', summary: `${n(s, teller)} ${st.depth >= 3 ? 'opens up to' : 'tells'} ${listeners.map(l => n(s, l)).join(', ')} ${st.depth >= 3 ? 'about something personal' : `a story about ${st.topic === 'embarrassing' ? 'an embarrassing moment' : `${pr(s, teller, 1)} ${st.topic}`}`}: "${st.text.slice(0, 140)}${st.text.length > 140 ? '…' : ''}"`, lines, drama: st.depth >= 3 ? 1.9 : 0.8, tags: st.depth >= 3 ? ['emotional', 'personal'] : ['personal'] };
}
function record(s, id, st, to, day) {
  const list = ((s.disclosures ||= {})[id] ||= []);
  const ex = list.find(x => x.id === st.id);
  if (ex) ex.to = [...new Set([...ex.to, ...to])]; else list.push({ id: st.id, topic: st.topic, text: st.text, depth: st.depth, to: to.slice(), day });
}

// ------------------------------------------------------------------ Group scenes
function groupBanter(s, rng, ctx) {
  const k = Math.min(ctx.people.length, rng.int(3, 4));
  const g = rng.sample(ctx.people, k, x => 1 + s.cast[x].social.social / 40);
  if (g.length < 3) return null;
  const debate = rng.pick(['whether cereal is a soup', 'which cabin name is the best — Lakeside, Canoe or Campfire', 'who in the house would survive the longest in the actual woods', 'what the next luxury comp prize should be', 'whether it is acceptable to eat the last pudding cup without asking', 'which past Big Brother twist was the most evil', 'whose snoring is worst']);
  const lead = loudest(s, g), quiet = quietest(s, g), rest = g.filter(x => x !== lead && x !== quiet);
  const lines = [A(`${g.map(x => n(s, x)).join(', ')} are hanging around the kitchen island arguing about ${debate}.`), L(s, rng, lead, rng.pick(['Okay, I need everyone to hear me out.', 'This is the hill I die on.', 'I am not losing this argument.'])), P(s, rng, rest[0] || quiet, 'disagree'), P(s, rng, lead, 'disagree')];
  if (rest[1]) lines.push(P(s, rng, rest[1], rng.chance(0.5) ? 'laugh' : 'agree'));
  lines.push(L(s, rng, quiet, rng.pick(['Can I say something?', 'I actually have an opinion.', 'Um—']), {}), A(rng.chance(0.5) ? `Nobody hears ${n(s, quiet)} over ${n(s, lead)}.` : `${n(s, quiet)} settles it with one line and everybody loses it.`));
  for (const a of g) for (const b of g) if (a !== b) bondEvent(s, a, b, { fun: 1.5 }, ctx.day, null, false);
  return { type: 'group', who: g, where: 'the kitchen', summary: `${g.map(x => n(s, x)).join(', ')} get into a loud kitchen debate about ${debate}; ${n(s, lead)} dominates the conversation.`, lines, drama: 0.7, tags: ['group'] };
}

function backyardHang(s, rng, ctx) {
  const k = Math.min(ctx.people.length, rng.int(5, 8));
  const g = rng.sample(ctx.people, k, x => 1 + s.cast[x].social.social / 50);
  if (g.length < 5) return null;
  // Split into sub-groups by who they gravitate toward.
  const sorted = g.slice();
  const a = sorted.shift();
  const clusterA = [a, ...sorted.sort((p, q) => getRel(s, a, q).aff - getRel(s, a, p).aff).slice(0, Math.floor(sorted.length / 2))];
  const clusterB = g.filter(x => !clusterA.includes(x));
  const TOPICS_A = [
    ['what they will eat first when they get out', ['First thing I\'m eating is a whole pizza. By myself. In the car.', 'Tacos. Twelve of them. Do not talk to me until I\'m done.']],
    ['their worst jobs ever', ['My worst job was dressing up as a hot dog for a car dealership.', 'I worked at a water park and had to fish things out of the lazy river. THINGS.']],
    ['what they thought of each other on Day 1', ['Day 1, I thought you were going to be my enemy. Now look at us.', 'On Day 1 I thought you were a superfan robot. I was half right.']],
    ['which houseguest they would want on a deserted island', ['Deserted island? I\'m taking whoever can cook. Not you.', 'I\'d bring the person who never sleeps. Somebody has to watch for boats.']],
  ];
  const TOPICS_B = [
    ['the pool float that keeps deflating', ['That float has been deflating for three days. It\'s a metaphor for my game.', 'Someone stabbed that float. I have suspects.']],
    ['whether the cameras can hear whispers', ['I swear they can hear everything. Even this.', 'They can hear you whisper. They can hear you THINK.']],
    ['how many days until jury', ['We\'re like twenty days from jury. Twenty.', 'Jury\'s coming fast. You can feel everyone get weird.']],
    ['who is secretly the funniest person in the house', ['Honestly? The funniest person here is the quietest one.', 'Nobody\'s funnier than whoever narrates the ants in the kitchen.']],
  ];
  const [topicA, linesA] = rng.pick(TOPICS_A), [topicB, linesB] = rng.pick(TOPICS_B);
  const when = { morning: 'with their coffee', afternoon: 'in the afternoon sun', evening: 'after dinner', late: 'under the backyard lights' }[ctx.slotName] || 'together';
  const lines = [A(`A big group is out in the backyard ${when}: ${g.map(x => n(s, x)).join(', ')}.`), A(`On the couches, ${clusterA.map(x => n(s, x)).join(', ')} are talking about ${topicA}.`), L(s, rng, clusterA[1] || a, rng.pick(linesA)), P(s, rng, a, 'laugh'),
    A(`By the pool, ${clusterB.map(x => n(s, x)).join(', ')} are on ${topicB}.`), L(s, rng, clusterB[0], rng.pick(linesB)), P(s, rng, clusterB[1] || clusterB[0], rng.chance(0.5) ? 'agree' : 'laugh')];
  for (const c of [clusterA, clusterB]) for (const x of c) for (const y of c) if (x !== y) bondEvent(s, x, y, { fun: 1.5 }, ctx.day, null, false);
  return { type: 'group', who: g, where: 'the backyard', summary: `A big backyard hang splits into two groups: ${clusterA.map(x => n(s, x)).join(', ')} talk about ${topicA}, while ${clusterB.map(x => n(s, x)).join(', ')} talk about ${topicB}.`, lines, drama: 0.7, tags: ['group'] };
}

function behindBack(s, rng, ctx) {
  const pool = ctx.people;
  if (pool.length < 4) return null;
  const leaver = rng.weighted(pool, x => 1 + Math.max(0, -avgAff(s, x, pool)) / 10);
  const g = rng.sample(pool.filter(x => x !== leaver), Math.min(3, pool.length - 1), x => 1 + Math.max(0, -getRel(s, x, leaver).aff) / 15);
  if (g.length < 2) return null;
  const [gBase, gripe] = rng.pick([['talk about the game every five minutes', 'talks about the game every five minutes'], ['act different depending on who is in the room', 'acts different depending on who is in the room'], ['laugh at everything the HOH says', 'laughs at everything the HOH says'], ['never help with dishes', 'never helps with dishes'], ['make every conversation about themselves', 'makes every conversation about themselves'], ['whisper with a different person every hour', 'whispers with a different person every hour']]);
  const defender = g.slice(1).find(x => getRel(s, x, leaver).aff > 35);
  const lines = [A(`${n(s, leaver)} leaves the kitchen. The second the door closes, ${n(s, g[0])} leans in.`), L(s, rng, g[0], rng.pick([`Okay, is it just me or does ${n(s, leaver)} ${gBase}?`, `Can I say something about ${n(s, leaver)}? ${n(s, leaver)} ${gripe}.`])), P(s, rng, g[1], defender === g[1] ? 'disagree' : 'agree')];
  if (defender && defender !== g[1]) lines.push(L(s, rng, defender, `Come on. ${n(s, leaver)}'s my friend. Don't do that.`), A('Awkward silence.'));
  const overheard = rng.chance(0.15);
  if (overheard) {
    lines.push(A(`${n(s, leaver)} walks back in to grab a water bottle — and clearly heard the end of that.`), P(s, rng, leaver, 'annoyed'));
    (s.memory[leaver].annoy ||= {})[g[0]] = ((s.memory[leaver].annoy[g[0]]) || 0) + 6;
    bondEvent(s, leaver, g[0], { betrayal: 6 }, ctx.day, `overheard ${n(s, g[0])} talking about them`, false);
  }
  for (const x of g) if (x !== defender) bondEvent(s, x, leaver, { fun: -2 }, ctx.day, null, false);
  if (defender) bondEvent(s, leaver, defender, { strategic: 2, intimacy: 1 }, ctx.day, `${n(s, defender)} defended ${n(s, leaver)} when others talked behind their back`, false);
  return { type: 'gossip', who: g, about: leaver, where: 'the kitchen', summary: `As soon as ${n(s, leaver)} leaves the room, ${n(s, g[0])} complains that ${n(s, leaver)} ${gripe}.${defender ? ` ${n(s, defender)} defends ${n(s, leaver)}.` : ''}${overheard ? ` ${n(s, leaver)} walks back in and overhears.` : ''}`, lines, drama: overheard ? 2 : 1.1, tags: ['group', 'gossip'] };
}
const avgAff = (s, id, pool) => { const o = pool.filter(x => x !== id); return o.reduce((a, x) => a + getRel(s, x, id).aff, 0) / Math.max(1, o.length); };

function choresFight(s, rng, ctx) {
  const g = rng.sample(ctx.people, Math.min(ctx.people.length, rng.int(3, 4)));
  if (g.length < 3) return null;
  const issue = rng.pick(['a sink full of dishes nobody will claim', 'someone eating the last of the eggs', 'the thermostat', 'lights-out noise in the bedrooms', 'who keeps leaving wet towels on the floor']);
  const blamed = g.find(x => has(s, x, 'lazy')) || rng.pick(g);
  const accuser = g.find(x => x !== blamed && (s.cast[x].social.temperament < 50 || has(s, x, 'confrontational'))) || g.find(x => x !== blamed);
  const third = g.find(x => x !== blamed && x !== accuser);
  const lines = [A(`It's about ${issue}.`), L(s, rng, accuser, `I'm not trying to be the house mom, but ${issue} is getting ridiculous.`), P(s, rng, blamed, 'defend'), P(s, rng, accuser, 'annoyed'), P(s, rng, third, rng.chance(0.5) ? 'topicChange' : 'agree')];
  (s.memory[accuser].annoy ||= {})[blamed] = ((s.memory[accuser].annoy[blamed]) || 0) + 3;
  return { type: 'group', who: g, where: 'the kitchen', summary: `A small house dispute about ${issue}: ${n(s, accuser)} calls out ${n(s, blamed)}, and ${n(s, third)} tries to defuse it.`, lines, drama: 1.2, tags: ['group', 'friction'] };
}

// ------------------------------------------------------------------ Emotional moments
function homesick(s, rng, ctx) {
  const pool = ctx.people.filter(x => !seen(s, `home:${x}`, ctx.day, 7));
  if (!pool.length) return null;
  const a = rng.weighted(pool, x => (has(s, x, 'emotional') ? 2 : 0.6) * novelty(s, 'homesick', [x], ctx.day) * (s.memory[x].mood < 0 ? 1.5 : 1));
  note(s, `home:${a}`, ctx.day);
  const famRaw = prof(s, a)?.family || 'my family';
  const fam = famRaw.replace(/\b(his|her|their)\b/g, 'my').replace(/\b(him|them)\b/g, 'me').replace(/^(a|an) /, 'my ').replace(/; (a|an) /g, '; my ');
  const b = rng.weighted(ctx.people.filter(x => x !== a), x => Math.max(0.1, 1 + bond(s, x, a).intimacy / 15 + getRel(s, x, a).aff / 30));
  if (!b) return null;
  mark(s, 'homesick', [a], ctx.day);
  const lines = [A(`${n(s, a)} is quiet at the kitchen counter, staring at nothing.`), P(s, rng, b, 'checkIn'), L(s, rng, a, rng.pick([`I just miss home. I keep thinking about ${myFamily(fam)}.`, `It's dumb. I just miss ${myFamily(fam)}. I don't even know what day it is out there.`, `Today's one of those days. I miss ${myFamily(fam)} so much it hurts.`]), { mood: 'sad' }), P(s, rng, b, 'comfort')];
  bondEvent(s, a, b, { intimacy: 6 }, ctx.day, `${n(s, b)} was there when ${n(s, a)} was homesick`);
  s.memory[a].mood = clamp(s.memory[a].mood + 8, -100, 100);
  return { type: 'emotional', who: [a, b], where: 'the kitchen', summary: `${n(s, a)} gets homesick for ${pr(s, a, 1)} family back home; ${n(s, b)} sits with ${pr(s, a, 0)}.`, lines, drama: 1.2, tags: ['emotional'] };
}

function overwhelmed(s, rng, ctx) {
  const pressured = ctx.people.filter(x => s.memory[x].mood < -30 && novelty(s, 'overwhelmed', [x], ctx.day) > 0.5);
  if (!pressured.length) return null;
  const a = rng.pick(pressured);
  mark(s, 'overwhelmed', [a], ctx.day);
  const nominated = ctx.noms.includes(a);
  const friends = ctx.people.filter(x => x !== a && (getRel(s, x, a).aff > 30 || bond(s, x, a).intimacy > 25));
  const lines = [A(`${n(s, a)} is crying in ${rng.pick(['the storage room', 'the bathroom', 'the Have-Not room'])}.`), L(s, rng, a, nominated ? `I can't go home this early. I just can't.` : rng.pick([`Everybody's smiling at me and I don't know who's lying.`, `I'm so tired of being "fine."`, `I thought I'd be better at this.`]), { mood: 'sad' })];
  const group = friends.slice(0, rng.int(1, 3));
  if (group.length) {
    lines.push(A(`${group.map(x => n(s, x)).join(' and ')} ${group.length > 1 ? 'come in and sit' : 'comes in and sits'} on the floor with ${pr(s, a, 0)}.`));
    for (const f of group) { lines.push(P(s, rng, f, 'comfort')); bondEvent(s, a, f, { intimacy: 8 }, ctx.day, `${n(s, f)} comforted ${n(s, a)} when ${pr(s, a, 2)} broke down`); }
    const unexpected = group.find(f => getRel(s, a, f).aff < 15);
    if (unexpected) { lines.push(L(s, rng, a, `${n(s, unexpected)}... I didn't think you'd come.`, { mood: 'sad' })); bondEvent(s, a, unexpected, { intimacy: 10, fun: 4 }, ctx.day, `${n(s, unexpected)} showed up for ${n(s, a)} unexpectedly`); }
    s.memory[a].mood = clamp(s.memory[a].mood + 25, -100, 100);
    for (const f of group) bump(s, f, 0.5, 'Comforted a struggling houseguest');
  }
  if (s.cast[a].social.likability > 45) bump(s, a, 0.8, 'Vulnerable moment');
  return { type: 'emotional', who: [a, ...group], where: 'private', summary: `${n(s, a)} breaks down${nominated ? ' about being on the block' : ' under the pressure'}${group.length ? `; ${group.map(x => n(s, x)).join(' and ')} ${group.length > 1 ? 'come' : 'comes'} to comfort ${pr(s, a, 0)}` : ', alone'}.`, lines, drama: 2, tags: ['emotional'] };
}

function friendshipMoment(s, rng, ctx) {
  const pairs = [];
  for (const a of ctx.people) for (const b of ctx.people) if (a < b) {
    const x = bond(s, a, b), y = bond(s, b, a);
    const w = Math.min(x.fun + x.intimacy, y.fun + y.intimacy);
    if (w > 70 && !seen(s, `fr:${a}|${b}`, ctx.day, 4)) pairs.push({ a, b, w });
  }
  if (!pairs.length) return null;
  const { a, b } = rng.weighted(pairs, p => p.w * novelty(s, 'friendTalk', [p.a, p.b], ctx.day));
  note(s, `fr:${a < b ? a + '|' + b : b + '|' + a}`, ctx.day);
  mark(s, 'friendTalk', [a, b], ctx.day);
  const kindA = classify(s, a, b).kind;
  const opposite = ctx.active.includes(a) && ctx.active.includes(b) && !alliancesOf(s, a).some(al => al.members.includes(b)) && alliancesOf(s, a).length && alliancesOf(s, b).length;
  const lines = [A(`${n(s, a)} and ${n(s, b)} are lying on the HOH stairs at 2 a.m.`)];
  let summary;
  if (opposite) {
    lines.push(L(s, rng, a, `Can we be honest? Our people don't trust each other. What happens to us if it comes down to it?`), L(s, rng, b, `I don't know. I hate that I don't know.`, { mood: 'sad' }), L(s, rng, a, `Whatever happens in the game, after this, you're stuck with me.`));
    summary = `${n(s, a)} and ${n(s, b)} — close friends on opposite sides of the house — talk about what happens to their friendship if the game forces them apart.`;
    bondEvent(s, a, b, { intimacy: 5 }, ctx.day, 'talked about the game threatening their friendship');
  } else if (rng.chance(0.5) && ctx.day > 30) {
    lines.push(L(s, rng, a, `After this, we're doing a road trip. ${prof(s, a)?.hometown?.split(',')[0] || 'My town'} to ${prof(s, b)?.hometown?.split(',')[0] || 'yours'}.`), L(s, rng, b, `Only if I control the music.`), P(s, rng, a, 'laugh'));
    summary = `${n(s, a)} and ${n(s, b)} plan a road trip for after the show, from ${prof(s, a)?.hometown || 'one hometown'} to ${prof(s, b)?.hometown || 'the other'}.`;
    bondEvent(s, a, b, { fun: 4, intimacy: 3 }, ctx.day, 'made plans for after the show');
  } else {
    lines.push(L(s, rng, a, kindA === 'fun' ? `You know you're the only reason I've laughed this week, right?` : `I don't say this a lot, but you're the person I trust most in here.`), L(s, rng, b, `Stop. You're going to make me cry on camera.`), A('They sit there a while longer.'));
    summary = `Late at night, ${n(s, a)} tells ${n(s, b)} how much their friendship means — ${kindA === 'fun' ? "they're the person who keeps them laughing" : "they're the person they trust most"}.`;
    bondEvent(s, a, b, { intimacy: 5, fun: 2 }, ctx.day, 'told each other what the friendship means');
  }
  const x = bond(s, a, b);
  if (x.fun > 50 && !x.jokes.length && rng.chance(0.5)) {
    const joke = rng.pick([`"the raccoon"`, `"Have-Not Hotel"`, `"Captain Canoe"`, `"the slop sommelier"`, `the secret handshake`, `"lights out, losers"`]);
    addInsideJoke(s, a, b, joke, ctx.day);
    lines.push(A(`They end with ${joke} — an inside joke nobody else understands.`));
  }
  return { type: 'friendship', who: [a, b], where: 'the HOH stairs', summary, lines, drama: 1.5, tags: ['emotional', 'friendship'] };
}

function guilt(s, rng, ctx) {
  // Someone who recently voted out or nominated a person they care about.
  const recent = (s.guiltQueue ||= []).filter(g => ctx.day - g.day <= 3 && s.hg[g.who]?.status === 'active');
  if (!recent.length) return null;
  const g0 = recent.shift();
  s.guiltQueue = s.guiltQueue.filter(x => x !== g0);
  const confidant = rng.weighted(ctx.people.filter(x => x !== g0.who && x !== g0.victim), x => Math.max(0.1, bond(s, g0.who, x).intimacy + 10));
  if (!confidant) return null;
  const act = g0.what === 'replacement' ? `put ${n(s, g0.victim)} on the block as the replacement` : `${g0.what} ${n(s, g0.victim)}`;
  const lines = [A(`${n(s, g0.who)} can't sleep.`), L(s, rng, g0.who, `I ${act}. And I'd probably do it again. I just feel sick about it.`, { mood: 'sad' }), P(s, rng, confidant, 'comfort'), L(s, rng, confidant, `If you didn't care, it wouldn't hurt. That's not nothing.`)];
  bondEvent(s, g0.who, confidant, { intimacy: 5 }, ctx.day, `${n(s, g0.who)} confided guilt to ${n(s, confidant)}`);
  return { type: 'emotional', who: [g0.who, confidant], where: 'late night', summary: `${n(s, g0.who)} confides in ${n(s, confidant)} that ${pr(s, g0.who, 2)} feels guilty about having ${act.replace(/^put/, 'put')}, someone ${pr(s, g0.who, 2)} genuinely cared about.`, lines, drama: 1.8, tags: ['emotional'] };
}

// ------------------------------------------------------------------ Romance
function romance(s, rng, ctx) {
  const pool = ctx.people;
  const cands = [];
  for (const a of pool) for (const b of pool) if (a !== b) {
    const r = bond(s, a, b).romance;
    const pull = r + (has(s, a, 'flirtatious') ? 15 : 0) + (getRel(s, a, b).aff > 30 ? 10 : 0) - (bond(s, a, b).betrayal);
    if (pull > 18 && !seen(s, `rom:${pairKey(a, b)}`, ctx.day, 4)) cands.push({ a, b, pull });
  }
  if (!cands.length) return null;
  const { a, b } = rng.weighted(cands, c => c.pull * novelty(s, 'flirt', [c.a, c.b], ctx.day));
  note(s, `rom:${pairKey(a, b)}`, ctx.day);
  mark(s, 'flirt', [a, b], ctx.day);
  const back = bond(s, b, a).romance + (has(s, b, 'flirtatious') ? 15 : 0) + getRel(s, b, a).aff / 3 + rng.normal(0, 10);
  const lines = [A(`${n(s, a)} and ${n(s, b)} are ${rng.pick(['sharing a lounger by the pool', 'doing dishes side by side', 'lying on the hammock', 'sitting on the HOH stairs'])}.`), L(s, rng, a, rng.pick([`I saved you the good spoon. Don't make it weird.`, `You've been on my mind more than the game, which is a problem.`, `Is it just me or do you always end up next to me?`]))];
  let summary;
  if (back > 30) {
    lines.push(L(s, rng, b, rng.pick([`It's not just you.`, `Maybe I like that you do that.`, `You're trouble. I know you're trouble.`])), A('They lean in. Long pause. Then laughter.'));
    bondEvent(s, a, b, { romance: 10, fun: 3 }, ctx.day, 'flirted and it was mutual');
    summary = `${n(s, a)} and ${n(s, b)} flirt, and it's clearly mutual.`;
    if (bond(s, a, b).romance > 45 && bond(s, b, a).romance > 45 && s.rel[a][b].type !== 'showmance') {
      s.rel[a][b].type = 'showmance'; s.rel[b][a].type = 'showmance';
      lines.push(A('They kiss. The house officially has a showmance.'));
      summary = `${n(s, a)} and ${n(s, b)} kiss — it's officially a showmance.`;
      bump(s, a, 0.8, 'Showmance'); bump(s, b, 0.8, 'Showmance');
      // Jealousy: someone else who had feelings for either.
      for (const x of pool) if (x !== a && x !== b && (bond(s, x, a).romance > 35 || bond(s, x, b).romance > 35)) {
        const crush = bond(s, x, a).romance > 35 ? a : b;
        raiseConflict(s, x, crush === a ? b : a, 'jealousy', ctx.day, { severity: 20 });
        s.memory[x].mood = clamp(s.memory[x].mood - 25, -100, 100);
      }
    }
  } else {
    lines.push(L(s, rng, b, rng.pick([`Ha. You're sweet.`, `Okay, buddy.`, `I think you're reading into it.`])), A(`${n(s, b)} changes the subject. ${n(s, a)} doesn't seem to notice — or pretends not to.`));
    bondEvent(s, a, b, { romance: 5 }, ctx.day, 'flirted; it was not returned', false);
    bondEvent(s, b, a, { fun: 2 }, ctx.day, null, false);
    summary = `${n(s, a)} flirts with ${n(s, b)}, who gently deflects. The feelings look one-sided.`;
  }
  return { type: 'flirt', who: [a, b], where: 'house', summary, lines, drama: 1.3, tags: ['showmance'] };
}

// ------------------------------------------------------------------ Solo moments
function solo(s, rng, ctx) {
  const intro = ctx.people.filter(x => has(s, x, 'introverted') || has(s, x, 'shy') || s.memory[x].mood < -20 || (prof(s, x)?.interests || []).includes('napping'));
  if (!intro.length) return null;
  const a = rng.weighted(intro, x => novelty(s, 'solo', [x], ctx.day));
  mark(s, 'solo', [a], ctx.day);
  const what = rng.pick(['is lying alone on the hammock, staring at the sky', 'is playing solitaire in the lounge', 'is napping through the afternoon', 'is doing laps in the pool by themself', 'is sitting alone in the storage room eating cereal', 'is pacing the backyard, talking quietly to themself']).replace('themself', pr(s, a, 0) === 'them' ? 'themself' : pr(s, a, 0) + 'self').replace('herself', 'herself').replace('himself', 'himself');
  return { type: 'solo', who: [a], where: 'alone', summary: `${n(s, a)} ${what}.`, lines: [A(`${n(s, a)} ${what}.`)], drama: 0.2, tags: ['everyday'] };
}

// ------------------------------------------------------------------ Selection
export function lifeScene(s, rng, ctx, slot) {
  const late = slot === 'late';
  ctx.lateNight = late;
  const kinds = {
    activity: late ? 0.6 : 3.2, personal: late ? 3 : 1.6, group: late ? 0.6 : 1.6, groupStory: late ? 1.2 : 0.3,
    emotional: 1.1 + ctx.sad.length * 0.4, friendship: late ? 1.4 : 0.4, romance: late ? 1.3 : 0.6, solo: late ? 0.2 : 0.7, guilt: (s.guiltQueue || []).length ? 1.5 : 0,
  };
  const CAP = { activity: 14, personal: 5, group: 3, groupStory: 1, emotional: 2, friendship: 2, romance: 3, solo: 3, guilt: 1 };
  const used = (ctx.lifeUsed ||= {});
  for (const k of Object.keys(kinds)) if ((used[k] || 0) >= CAP[k]) kinds[k] = 0;
  if (!Object.values(kinds).some(v => v > 0)) return null;
  const kind = rng.weighted(Object.keys(kinds), k => kinds[k]);
  used[kind] = (used[kind] || 0) + 1;
  if (kind === 'activity') return activityScene(s, rng, ctx, slot);
  if (kind === 'personal') return personalTalk(s, rng, ctx);
  if (kind === 'groupStory') {
    const teller = rng.weighted(ctx.people, x => 1 + s.cast[x].social.social / 40);
    const listeners = rng.sample(ctx.people.filter(x => x !== teller), Math.min(3, ctx.people.length - 1), x => 1 + getRel(s, teller, x).aff / 30);
    return personalTalk(s, rng, ctx, { teller, listeners });
  }
  if (kind === 'group') {
    const gu = (ctx.groupUsed ||= {});
    const opts = [['banter', groupBanter, 2], ['hang', backyardHang, 1], ['behind', behindBack, 1], ['chores', choresFight, rng.chance(0.2) ? 1 : 0]].filter(([k, , c]) => (gu[k] || 0) < c);
    if (!opts.length) return null;
    const [k, fn] = rng.pick(opts); gu[k] = (gu[k] || 0) + 1;
    return fn(s, rng, ctx);
  }
  if (kind === 'emotional') {
    const eu = (ctx.emoUsed ||= {});
    if (!eu.over && rng.chance(0.55)) { const e = overwhelmed(s, rng, ctx); if (e) { eu.over = 1; return e; } }
    if (!eu.home) { eu.home = 1; return homesick(s, rng, ctx); }
    return null;
  }
  if (kind === 'friendship') return friendshipMoment(s, rng, ctx);
  if (kind === 'romance') return romance(s, rng, ctx);
  if (kind === 'guilt') return guilt(s, rng, ctx);
  return solo(s, rng, ctx);
}

function activityScene(s, rng, ctx, slot) {
  const pool = ctx.people;
  // Choose who starts something, then what they'd actually want to do.
  const host = rng.weighted(pool, x => 0.6 + s.cast[x].social.social / 80 + (s.memory[x].mood < -40 ? -0.3 : 0));
  const ints = (prof(s, host)?.interests || []).filter(k => ACT[k] && (slot !== 'late' || ['cards', 'storytelling', 'wordGames', 'chess', 'boardGames'].includes(k)));
  const keys = ints.length ? ints : Object.keys(ACT).filter(k => slot !== 'late' || ['cards', 'storytelling', 'wordGames'].includes(k));
  const key = rng.weighted(keys, k => novelty(s, k, [host], ctx.day) * (ints.includes(k) ? 2 : 1));
  const act = ACT[key];
  if (!act) return null;
  // The same game doesn't get played over and over in one day.
  ctx.actCount ||= {};
  if ((ctx.actCount[key] || 0) >= 1) return null;
  ctx.actCount[key] = (ctx.actCount[key] || 0) + 1;
  const size = rng.int(act.size[0], Math.min(act.size[1], pool.length));
  const g = [host, ...companions(s, rng, host, pool, size - 1, key)];
  if (g.length < act.size[0]) return null;
  const out = act.play(s, rng, ctx, g);
  if (!out) return null;
  mark(s, key, g, ctx.day);
  for (const a of g) for (const b of g) if (a !== b) bondEvent(s, a, b, { fun: out.fun || 2 }, ctx.day, null, false);
  if (out.pair && out.intimacy) bondEvent(s, out.pair[0], out.pair[1], { intimacy: out.intimacy }, ctx.day, `shared a moment over ${key}`);
  if (out.intimacyTo) for (const b of g) if (b !== out.intimacyTo) bondEvent(s, b, out.intimacyTo, { intimacy: 2 }, ctx.day, null, false);
  // Repeated fun together becomes a named friendship history entry occasionally.
  if (g.length === 2 && bond(s, g[0], g[1]).fun > 40 && rng.chance(0.25)) bondEvent(s, g[0], g[1], { fun: 2 }, ctx.day, `${key} is becoming their thing`);
  return { type: 'activity', activity: key, who: g, where: rng.pick(act.where), summary: out.summary, lines: out.lines, drama: 0.5, winner: out.winner, fun: out.fun, tags: ['everyday'] };
}
