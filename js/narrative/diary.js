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
import { validateDiary } from '../game/continuity.js';
import { checkLine, registerLine, noteRejection, pruneLine } from './registry.js';
import { recallEntry, relationshipNote, relationshipNotes, grievanceNote, voiceLength } from './recall.js';
import { caseAgainst, voicedReason } from '../game/case.js';
import { currentPlan, momentsBetween, memoryOf, bestMemory } from '../social/history.js';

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
const IRREG = { has: 'have', is: 'am', does: 'do', "doesn't": "don't", "isn't": "am not", "hasn't": "haven't", "can't": "can't", worries: 'worry' };
const firstPerson = (r) => { const m = r.match(/^(\S+)(.*)$/); if (!m) return r; const v = m[1]; const fv = IRREG[v] || (/ies$/.test(v) ? v.slice(0, -3) + 'y' : /(ch|sh|x|ss)es$/.test(v) ? v.slice(0, -2) : /s$/.test(v) ? v.slice(0, -1) : v); return 'I ' + fv + m[2]; };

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

const ACT_WORD = { chess: ['play chess', 'chess'], cards: ['play cards', 'cards'], boardGames: ['play board games', 'board games'], pool: ['shoot pool', 'pool'], wordGames: ['play word games', 'word games'], trivia: ['quiz each other', 'trivia'], cooking: ['cook', 'cooking'], baking: ['bake', 'baking'], workout: ['work out', 'workouts'], yoga: ['do yoga', 'yoga'], swimming: ['swim', 'the pool'], sunbathing: ['lay out', 'tanning'], singing: ['sing', 'singing'], dancing: ['dance', 'dance parties'], crafts: ['do crafts', 'crafts'], storytelling: ['tell stories', 'stories'], pranks: ['prank people', 'pranks'], basketball: ['play basketball', 'basketball'], makeovers: ['do makeovers', 'makeovers'], napping: ['nap', 'naps'] };
const PRO = { M: ['he', 'him', 'his'], F: ['she', 'her', 'her'], NB: ['they', 'them', 'their'] };
const pro = (s, id, i) => (PRO[s.cast[id]?.gender] || PRO.NB)[i];

function bondSentence(s, rng, id, x) {
  const k = classify(s, id, x).kind, X = n(s, x);
  const b = bond(s, id, x);
  const jokes = b.jokes;
  const shared = (s.profiles?.[id]?.interests || []).find(i => (s.profiles?.[x]?.interests || []).includes(i));
  const sw = shared && ACT_WORD[shared];
  const toldMe = (s.disclosures?.[x] || []).filter(d => d.to.includes(id)).pop();
  const iTold = (s.disclosures?.[id] || []).filter(d => d.to.includes(x)).pop();
  const al = s.alliances.find(a => a.active && a.members.includes(id) && a.members.includes(x));
  const promise = s.facts.find(f => !f.retired && f.kind === 'promise' && f.holder === x && f.target === id && f.truth !== false);
  const days = b.history.length;
  const f = (arr) => fresh(s, rng, id, arr.filter(Boolean));
  switch (k) {
    case 'fun': return f([
      sw && `${X} and I ${sw[0]} pretty much every day. It's the only time I forget there's a vote on Thursday.`,
      sw && `If you can't find me, I'm probably doing ${sw[1]} with ${X}.`,
      jokes.length && `${X} and I have this running joke about ${jokes[jokes.length - 1]}. Nobody else gets it, and that's the point.`,
      `${X} is my favorite person to just hang out with. Half of it isn't even about the game.`,
      `${X} keeps me sane in here.`,
      `I don't even talk game with ${X}. We just laugh, which might be a mistake.`,
      `${X} could make me laugh during a nomination ceremony.`,
      `Some days the best part of this house is sitting on the couch roasting people with ${X}.`]);
    case 'confidant': return f([
      toldMe && `${X} told me about ${toldMe.topic === 'family' ? `${pro(s, x, 2)} family` : toldMe.topic === 'hardship' ? 'the hardest thing ' + pro(s, x, 0) + "'s ever been through" : toldMe.topic === 'insecurity' ? 'something ' + pro(s, x, 0) + "'s really insecure about" : pro(s, x, 2) + ' ' + toldMe.topic}. You don't tell just anybody that.`,
      iTold && `I told ${X} about ${iTold.topic === 'family' ? 'my family' : iTold.topic === 'hardship' ? 'the worst year of my life' : 'my ' + iTold.topic}. I've never said that out loud in this house.`,
      `${X} is the person I tell everything to — real stuff, not game stuff.`,
      `When I'm falling apart, it's ${X} who finds me.`,
      `${X} knows things about my life nobody else in here knows.`,
      `Telling ${X} things doesn't feel like a risk. That scares me a little.`,
      `${X} is the first person I look for when something goes wrong.`]);
    case 'strategic': return f([
      al && `${X} and I are both in ${al.name}, but honestly? ${X} is the only one in it I'd bet on.`,
      promise && `${X} promised me ${promise.what === 'safety' ? 'safety' : promise.what === 'their vote' ? 'a vote' : 'information'}, and so far ${pro(s, x, 0)} has kept it.`,
      `${X} and I have a deal, and so far ${X} has kept every single promise.`,
      `I don't know if ${X} and I would be friends outside, but in this game ${X} is my number one.`,
      `${X} and I don't hang out much. When it's time to vote, we vote together.`,
      `${X} has my back in the game, and I have ${X}'s. It's business.`,
      days > 6 && `${X} and I have been through ${Math.min(days, 30)} different conversations about this game, and we've never once been on opposite sides.`]);
    case 'romantic': return f([
      `${X}... I didn't come in here looking for this. But it's real.`,
      `I'm falling for ${X}, which is the dumbest thing I could do in this game.`,
      `Everyone keeps calling ${X} and me a showmance. I keep saying no. I'm lying.`,
      `If ${X} goes home before me, I don't know how I play this game.`,
      `${X} and I are a target now. I know it. I'd still do it again.`]);
    case 'unrequited': return f([
      `I think I have feelings for ${X}. I can't tell if ${X} feels the same.`,
      `Every time ${X} laughs at something I say, I lose a whole night of sleep.`,
      `${X} hugged me goodnight and I've been thinking about it for three hours. This is a problem.`]);
    case 'wounded': {
      const c = (s.conflicts || []).filter(c0 => (c0.a === id && c0.b === x)).pop();
      return f([
        c && `${X} ${c.aSays}. I forgave ${pro(s, x, 1)}. Forgiving isn't the same as trusting.`,
        `I love ${X}. But after what happened, I can't fully trust ${pro(s, x, 1)} anymore.`,
        `${X} and I made up — emotionally. Strategically? I'm watching ${pro(s, x, 1)}.`,
        `We hugged it out. I still sleep with one eye open around ${X}.`]);
    }
    default: return f([
      `${X} is probably the closest thing I have to an ally right now.`,
      `If I had to trust one person tonight, it would be ${X}. That's not saying much in this house.`,
      `${X} and I check in every day. It's not a deal yet, but it's something.`,
      `I'm starting to think ${X} could be somebody I work with.`,
      `${X} hasn't lied to me yet, which in here makes ${pro(s, x, 1)} a best friend.`]);
  }
}

function distrustSentence(s, rng, id, x) {
  const X = n(s, x);
  const f = (arr) => fresh(s, rng, id, arr.filter(Boolean));
  const c = openConflicts(s).find(c0 => (c0.a === id && c0.b === x) || (c0.b === id && c0.a === x));
  if (c) {
    if (c.a === id) return f([
      `${X} ${c.aSays}. I haven't forgotten.`, `${X} ${c.aSays}. You don't come back from that with me.`,
      `Day ${c.cause.day}. That's when ${X} showed me who ${pro(s, x, 0)} really is.`,
      c.witnesses?.length && `The whole house saw what happened with ${X}. I'm not the crazy one here.`,
      c.apologies?.length && `${X} apologized. I heard it. I just didn't believe it.`,
      `Every time ${X} smiles at me I remember Day ${c.cause.day}.`]);
    return f([
      `${X} is still mad at me about Day ${c.cause.day}. My side? ${cap(c.bSays)}.`,
      `${X} hasn't let go of Day ${c.cause.day}. I get why. But ${c.bSays}.`,
      `I've tried with ${X}. At some point I have to stop apologizing for playing the game.`,
      `${X} and I are not okay, and everybody in that house knows it.`]);
  }
  if (believesTargeted(s, id, x) > 0.5) return f([`I know ${X} wants me out. I heard it from someone I trust.`, `My name has come out of ${X}'s mouth. I know it has.`, `${X} is coming for me. Fine. I'm coming first.`]);
  const g = s.memory[id].grudges[x] || 0;
  const why = (s.memory[id].log.filter(l => l.other === x && l.type === 'grudge').pop()?.reason || '').replace(/\bthem\b/g, 'me').replace(/\btheir\b/g, 'my');
  if (g > 30 && why) return f([`${X}? I'm still angry about how ${X} ${why}.`, `I don't forget things like how ${X} ${why}.`, `${X} ${why}. Remember that, because I do.`]);
  if ((ws(s).day || 99) < 10) return f([`I can't read ${X} yet, and that makes me nervous.`, `${X} is hard to figure out. Very friendly, very vague.`, `${X} asks a lot of questions and doesn't answer many.`]);
  return f([`I don't trust ${X}. Every time I talk to ${X}, I walk away knowing less than I did before.`, `${X} tells everybody what they want to hear. I've noticed.`, `${X} is always in the room when a plan gets made. Always.`, `${X} has been way too nice to me lately. That's how I know something's up.`, `I can't put my finger on it with ${X}, but something's off.`]);
}

// What happened today, in the houseguest's own words — built from the actual feed moment, so the
// Diary Room talks about this day's events rather than general feelings.
const TOPIC_WORD = { childhood: 'growing up', family: 'my family', embarrassing: 'the most embarrassing thing I ever did', career: 'my job back home', hardship: 'the hardest time in my life', insecurity: 'something I am really insecure about', dating: 'my dating life', ambition: 'what I want to do with my life', hobby: 'my hobbies' };
function todayLine(s, rng, id, e) {
  const who = e.who || [];
  const other = who.find(x => x !== id);
  const O = other ? n(s, other) : 'somebody';
  const first = who[0] === id;
  const T = e.target && s.cast[e.target] ? n(s, e.target) : null;
  const pick = (arr) => fresh(s, rng, id, arr);
  switch (e.type) {
    case 'gossip': { const C = e.about && s.cast[e.about] ? n(s, e.about) : null; return first ? pick([`I told ${O} what I think about ${C || 'certain people'} today. Maybe I said too much.`, `I had to vent to ${O} about ${C || 'somebody'}. I trust ${O} not to repeat it. I hope.`]) : pick([`${O} pulled me aside today about ${C || 'someone'}. Now I can't stop watching ${C || 'them'}.`, `So ${O} tells me ${C ? `${C} has been` : 'people are'} up to something. I don't know if ${O} is helping me or using me.`]); }
    case 'strategy': return first ? pick([`I sat down with ${O} today and said it out loud: ${T || 'somebody'} has to go.`, `${O} and I went through the whole house today. ${T ? `I put ${T}'s name on the table.` : ''}`]) : pick([`${O} came to me today with ${T ? T + "'s name" : 'a name'}. I nodded. Whether I meant it is my business.`, `${O} wants ${T || 'somebody'} gone. I'm filing that away.`]);
    case 'campaign': return first ? pick([`I talked to ${O} today and laid it all out. I think I got through.`, `I begged ${O} for a vote today. I hate begging.`]) : pick([`${O} came to me today asking for my vote. I didn't give a straight answer.`, `${O} campaigned to me for twenty minutes today. Hard to say no to a face like that.`]);
    case 'hohPitch': return first ? pick([`I went up to the HOH room today. ${T ? `I put ${T}'s name in ${O}'s head.` : 'I just needed to know where I stand.'}`, `I knocked on the HOH door today. Everybody's doing it, so I'd better be doing it better.`]) : pick([`${O} came up to my room today${T ? ` pushing ${T}` : ''}. Everyone has a suggestion when you have the key.`, `${O} visited the HOH room today. I listened. I didn't promise anything.`]);
    case 'conflict': {
      if (e.beat === 'publicFight') return pick([`${O} and I got into it in front of the whole house today. I'm not sorry.`, `Today blew up. ${O} and I said things we can't take back.`]);
      if (e.beat === 'privateConfrontation') return pick([`I finally sat ${O} down today and had it out. It didn't go the way I wanted.`, `${O} and I had the talk today. I'm still shaking.`]);
      if (e.beat === 'apology') return pick([`${O} and I tried to make peace today.`, `There was an apology today. I'm still deciding what it's worth.`]);
      if (e.beat === 'coldShoulder') return `I'm not talking to ${O}. ${O} knows why.`;
      return pick([`I can't stop thinking about this thing with ${O}.`, `Everybody's talking about me and ${O}. Great.`]);
    }
    case 'flirt': return pick([`${O} and I had a moment today. I'm trying not to read into it. I'm reading into it.`, `I don't know what's happening with ${O}, but I like it.`]);
    case 'friendship': return pick([`${O} said something to me today I'm going to remember for a long time.`, `${O} and I had a real talk today. Not game. Just us.`]);
    case 'personal': return first ? pick([`I told ${O} about ${TOPIC_WORD[e.topic] || 'my life back home'} today. I don't open up like that a lot.`, `Today I let ${O} in a little. That's scary in this house.`]) : pick([`${O} told me about ${e.topic && TOPIC_WORD[e.topic] ? TOPIC_WORD[e.topic].replace(/\bmy\b/, 'their').replace(/\bI\b/, 'they') : 'their life back home'} today. I didn't expect that.`, `${O} opened up to me today. I feel like I know ${O} now.`]);
    case 'emotional': return first ? pick([`I had a rough moment today. ${other ? `${O} was there for me.` : 'I needed to be alone.'}`, `I broke down a little today. This house gets to you.`]) : pick([`${O} was having a hard time today, so I sat with them.`, `I found ${O} crying today. It reminded me we're all real people in here.`]);
    case 'alliance': case 'allianceForm': return pick([`We had an alliance meeting today. Everybody said the right things. Now we find out who meant it.`, `My alliance got together today. ${T ? `${T} is the name.` : ''}`]);
    case 'final2': return `${O} and I made a final two today. I mean it. I think ${O} means it too.`;
    case 'leak': return first ? `I told ${O} something today I probably shouldn't have. It had to be done.` : `${O} told me today who's coming after me. Now I know.`;
    case 'paranoia': return first ? pick([`I walked in on ${O} whispering today. Everything went quiet. That's never good.`, `Something's going on behind my back. I saw it today.`]) : `${O} caught me whispering today and freaked out. ${O} is not wrong to be nervous.`;
    case 'update': return pick([`Today was all about counting votes and reading faces.`, `Today I spent the whole afternoon figuring out where everybody stands.`, `The house got loud today. Everybody's scrambling.`]);
    case 'activity': return e.winner === id ? pick([`I won ${e.activity === 'chess' ? 'at chess' : 'our game'} today. I needed a win, even a tiny one.`, `Small victory today: I beat ${O}. I'll take it.`]) : pick([`${O} and I just played games all afternoon. It was the first time I forgot about the vote.`, `We had fun today. That matters in here.`]);
    default: return null;
  }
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
  // Every sentence goes through the season-wide registry (js/narrative/registry.js): nothing
  // said anywhere this season — feeds, other Diary Rooms, episodes, ceremonies — is said again,
  // by anyone, with names or synonyms swapped. Short sentences (under five words) are exempt.
  const day0 = s.socialDay || ws.day || 1;
  const uid = `${day0}.${(s._drUid = (s._drUid || 0) + 1)}`;
  // A session about a feed scene may quote what was said in it: that's the same event.
  const refs = extra.today?.uid ? (extra.today.lines || []).map((l, j) => `feed:${extra.today.uid}#${j}`) : undefined;
  const prov = () => ({ src: 'diary', event: `dr:${uid}#${out.length}`, speaker: id, day: day0, week: s.weekIndex, moment, refs });
  const names = Object.values(s.cast).map(c => c.nickname).filter(Boolean).sort((a, b) => b.length - a.length);
  const norm = (x) => names.reduce((acc, nm) => acc.split(nm).join('X'), x).toLowerCase().replace(/\d+/g, 'n').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const registered = new Set();
  const ok = (x, log) => {
    if (!x || /\bnull\b|\bundefined\b/.test(x) || out.some(o => norm(o) === norm(x))) return false;
    const r = checkLine(s, x, prov());
    if (r && log) noteRejection(s, x, r, prov());
    return !r;
  };
  const take = (x) => { registerLine(s, x, prov()); registered.add(out.length); out.push(x); };
  // A line with one stale sentence keeps the rest if the rest still says something.
  const trim = (x) => { if (!x || typeof x !== 'string' || /\bnull\b|\bundefined\b/.test(x)) return null; const p = pruneLine(s, x, prov()); return p && !out.some(o => norm(o) === norm(p.text)) ? p.text : null; };
  const add = (t) => {
    if (Array.isArray(t)) { t.forEach(add); return; }
    if (t && t.alt) { const opts = t.alt.filter(Boolean); const pick = opts.find((x, i) => ok(x, i === 0)) || trim(opts[0]); if (pick) take(pick); return; }
    if (ok(t, false)) take(t); else { const p = trim(t); if (p) take(p); }
  };
  const day = s.socialDay || ws.day || 1;
  // A recalled scene is one unit: if its opening can't be said (already said this season), the
  // rest of it would have no context, so the whole unit is skipped.
  const addUnit = (arr) => {
    if (!arr || !arr.length) return;
    const before = out.length;
    add(arr[0]);
    if (out.length === before) return;
    for (const x of arr.slice(1)) add(x);
  };
  const mentions = (id2) => out.some(l => l.includes(n(s, id2)));

  // 1) The moment itself
  switch (moment) {
    case 'hoh': add(fresh(s, rng, id, [`I am the Head of Household! This is my camp now.`, `HOH. I needed this so badly. My whole body is shaking.`, `Winning HOH feels unreal. And now I actually have to make decisions.`])); break;
    case 'nominator': {
      // The real reasons — the same motives the ceremony was built from (js/game/motives.js).
      const plan = extra.plan, motives = extra.motives || {};
      if (plan?.backdoor) add(fresh(s, rng, id, [`Here's the secret: neither of my nominees is my target. If the Veto gets used, ${n(s, plan.target)} goes up.`, `My nominees are pawns. The person I actually want out is ${n(s, plan.target)}, and ${n(s, plan.target)} has no idea.`]));
      if (plan?.motive?.priv && plan.backdoor) out.push(plan.motive.priv);
      for (const x of Object.keys(motives)) {
        const m = motives[x];
        if (!m?.priv || !s.cast[x]) continue;
        // The decision itself is always said, even if the reason was said before.
        if (m.role === 'target' && !plan?.backdoor) out.push((fresh(s, rng, id, [`${n(s, x)} is my target.`, `The one I want gone is ${n(s, x)}.`, `${n(s, x)} is going home if I have anything to say about it.`]) || `${n(s, x)} is my target.`) + ' ' + m.priv);
        else out.push(m.priv);
        if (m.hidden) add(fresh(s, rng, id, [`I told ${n(s, x)} it wasn't personal. It was.`, `Out there I said "strategic." In here? It's personal, and ${n(s, x)} knows why.`, `I'm not going to say the real reason to ${n(s, x)}'s face. Not this week.`]));
      }
      for (const line of (plan?.motive?.story || []).slice(0, 3)) add(line);
      const friend = (extra.nominees || []).find(x => getRel(s, id, x).aff > 30 && motives[x]?.role !== 'target');
      if (friend) add(`Putting ${n(s, friend)} up hurt. ${bond(s, id, friend).intimacy > 30 ? `${n(s, friend)} has told me things I'll never repeat to anyone, and I just put ${n(s, friend)} on the block.` : `I hope ${n(s, friend)} understands.`}`);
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
      add(friends.length ? fresh(s, rng, id, [`I'm counting on ${listNames(friends.slice(0, 3).map(x => n(s, x)))}. If they're with me, I'm staying.`, `${listNames(friends.slice(0, 3).map(x => n(s, x)))} looked me in the eye and said they've got me.`, `My votes are ${listNames(friends.slice(0, 3).map(x => n(s, x)))}. I need one more, and I'll find it.`]) : fresh(s, rng, id, [`I honestly don't know if I have a single vote locked.`, `Nobody will give me a straight answer. That's an answer.`]));
      if (other) add(getRel(s, id, other).aff > 30 ? `And if I go, I hope ${n(s, other)} wins this whole thing. I mean that.` : `If the house keeps ${n(s, other)} over me, they're making a huge mistake.`);
      break;
    }
    case 'comp': {
      const { rank, total, winner, title } = extra;
      const W = n(s, winner), won = winner === id;
      const kind = /PoV/.test(title) ? 'Veto' : /HoH/.test(title) ? 'HOH' : 'competition';
      const rel = won ? 0 : getRel(s, id, winner).aff;
      const fears = !won && (believesTargeted(s, id, winner) > 0.4 || rel < -10);
      if (won) add(fresh(s, rng, id, [`I won. I actually won the ${kind}. I don't think I've breathed since.`, `Winning that ${kind} was everything. Everybody saw what I can do.`, `I needed that win more than anybody in that backyard.`]));
      else if (rank === total) add(fresh(s, rng, id, [`I came in dead last. Not my proudest moment.`, `Last place. I'm going to pretend that didn't happen.`, `I was the first one out, and I could feel everyone watching me walk off.`]));
      else if (rank === 2) add(fresh(s, rng, id, [`Second place. I was THIS close.`, `I came in second to ${W}. Second is just the first loser.`, `${W} beat me by a hair, and I'm going to be thinking about that all night.`]));
      else add(fresh(s, rng, id, [`I finished somewhere in the middle. Not great, not terrible.`, `I did okay. Okay doesn't win you anything in here.`, `I came in ${['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'][rank] || rank + 'th'}, which means nothing except that somebody else has the power.`]));
      if (!won) add(fears ? fresh(s, rng, id, [`And ${W} winning? That's bad for me. Really bad.`, `${W} has the power now, and I'm pretty sure my name is on ${W}'s list.`, `Of all the people who could've won, ${W} is the worst one for me.`]) : rel > 35 ? fresh(s, rng, id, [`At least ${W} won. ${W} is my person. I can breathe this week.`, `${W} winning is the next best thing to me winning.`, `I'm happy for ${W}. That's a win for me too.`]) : fresh(s, rng, id, [`${W} winning... I don't know what that means for me yet.`, `I have no idea where I stand with ${W}. Time to find out.`, `Now I have to go make friends with ${W}, fast.`]));
      return { id, week: s.weekIndex, day: ws.day, moment, lines: out, compPage: extra.compPage };
    }
    case 'rankings': {
      // Going through the house, person by person — from this houseguest's own relationships and knowledge.
      const others = act.slice().sort((a, b) => (getRel(s, id, b).aff + bond(s, id, b).strategic) - (getRel(s, id, a).aff + bond(s, id, a).strategic));
      for (const x of others) {
        const k = classify(s, id, x).kind;
        const neg = ['rival', 'wounded'].includes(k) || getRel(s, id, x).aff < 0 || openConflicts(s).some(c => (c.a === id && c.b === x));
        const cs = caseAgainst(s, id, x, day)[0];
        const vr = cs && cs.kind !== 'numbers' ? voicedReason(s, rng, id, cs) : null;
        const opts = neg ? [grievanceNote(s, rng, id, x, day), ...(vr ? [vr.t, ...vr.alts] : [])] : [...relationshipNotes(s, rng, id, x, day), ...(vr && getRel(s, id, x).aff < 30 ? [vr.t, ...vr.alts] : [])];
        add({ alt: opts.filter(Boolean).map(line => `${n(s, x)}: ${line}`) });
      }
      const f2 = others[0], tgt = others[others.length - 1];
      if (f2 && tgt && f2 !== tgt) add(fresh(s, rng, id, [`If I could pick my final two today, it's ${n(s, f2)}. And if I win the next HOH, ${n(s, tgt)} goes up.`, `${n(s, f2)} at the end with me. ${n(s, tgt)} out the door first.`, `Top of my list: ${n(s, f2)}. Bottom: ${n(s, tgt)}. That's honest.`]));
      return { id, week: s.weekIndex, day: ws.day, moment, lines: out };
    }
    case 'arc': {
      // One relationship across the whole season: the first real moment, what changed it, and now.
      const y = extra.about, Y = n(s, y);
      const evs = (s.hist?.events || []).filter(e => e.who.includes(id) && e.who.includes(y) || (e.actor === y && e.subject === id) || (e.actor === id && e.subject === y));
      const firstPos = evs.find(e => e.tone === 'pos' && memoryOf(s, e, id, y));
      if (firstPos) add({ alt: [`${Y} and me? It started on Day ${firstPos.day}. ${cap(memoryOf(s, firstPos, id, y))}.`, `With ${Y}, I always go back to Day ${firstPos.day}: ${memoryOf(s, firstPos, id, y).replace(/ on Day \d+$/, '')}.`] });
      const nomBy = s.pages.filter(p => p.type === 'nominations' && p.data.hoh === y && (p.data.finalNominees || p.data.nominees || []).includes(id)).pop();
      const nomTo = s.pages.filter(p => p.type === 'nominations' && p.data.hoh === id && (p.data.finalNominees || p.data.nominees || []).includes(y)).pop();
      if (nomBy) add(`Then Week ${nomBy.week}, ${Y} put me on the block.${getRel(s, id, y).aff > 20 ? ' We got past it. Mostly.' : ' I never really got past it.'}`);
      if (nomTo) add(`And in Week ${nomTo.week}, I put ${Y} up. ${getRel(s, y, id).aff > 20 ? `${Y} forgave me faster than I deserved.` : `${Y} hasn't forgotten.`}`);
      const fight = (s.conflicts || []).find(c => (c.a === id && c.b === y) || (c.a === y && c.b === id));
      if (fight) add(fight.a === id ? `Day ${fight.startedDay} is the one I can't shake: ${Y} ${fight.aSays}.` : `${Y} has been angry at me since Day ${fight.startedDay}, and honestly, I get it.`);
      const lastPos = evs.filter(e => e.tone === 'pos' && memoryOf(s, e, id, y)).pop();
      if (lastPos && lastPos !== firstPos) add({ alt: [`Most recently? ${cap(memoryOf(s, lastPos, id, y))}.`, `And just the other day: ${memoryOf(s, lastPos, id, y)}.`] });
      const c = caseAgainst(s, id, y)[0];
      add(getRel(s, id, y).aff > 40 ? `Now? I'd love to sit next to ${Y} at the end. I just don't know if I can beat ${Y} there.` : c && c.kind !== 'numbers' ? { alt: [c.first, ...(c.alts || [])].map(f => `Now? ${f}`) } : `Now? ${Y} is in my way, and that's all it is.`);
      return { id, week: s.weekIndex, day: ws.day, moment, lines: out };
    }
    case 'resume': {
      // Their case for winning, from their actual record — and how they think each juror sees them.
      const T = (x) => n(s, x);
      const comps = s.pages.filter(p => p.type === 'competition' && p.data?.result?.winner === id);
      const label = (p) => `the Week ${p.week} ${(p.data.heading || p.title).replace('HoH', 'HOH').replace(' Competition', '')}${s.config.competitions?.[p.data.comp]?.name ? ` ("${s.config.competitions[p.data.comp].name}")` : ''}`;
      if (comps.length) add({ alt: [`I won ${listNames(comps.slice(-3).map(label))}.${comps.length > 3 ? ` That's ${comps.length} wins.` : ''}`, `${comps.length === 1 ? 'One win' : `${comps.length} wins`}: ${listNames(comps.slice(-3).map(label))}. Nobody can take those away.`] });
      else add({ alt: [`I never won a competition. I survived anyway, and that's a skill too.`, `No HOH, no Veto. I'm still here, and that has to count for something.`] });
      const noms = s.pages.filter(p => p.type === 'nominations' && (p.data.finalNominees || p.data.nominees || []).includes(id));
      for (const p of noms.slice(-2)) add({ alt: [`Week ${p.week}, ${T(p.data.hoh)} put me on the block, and I'm still standing.`, `I sat on the block in Week ${p.week}. ${T(p.data.hoh)} put me there. I walked off it.`] });
      const myNoms = s.pages.filter(p => p.type === 'nominations' && p.data.hoh === id);
      for (const p of myNoms.slice(-2)) { const ev = s.pages.find(q => q.type === 'eviction' && q.week === p.week); if (ev) add({ alt: [`When I had HOH in Week ${p.week}, ${T(ev.data.evicted)} went home. That was my move.`, `Week ${p.week} was mine: I held the key, and ${T(ev.data.evicted)} left.`] }); }
      const jurors = Object.keys(s.hg).filter(j => s.hg[j].status === 'jury');
      for (const j of jurors.slice(-4)) {
        const nominated = s.pages.some(p => p.type === 'nominations' && p.data.hoh === id && (p.data.finalNominees || p.data.nominees || []).includes(j));
        const mem = bestMemory(s, id, j, 999);
        if (nominated) add({ alt: [`${T(j)} won't vote for me. I nominated ${T(j)}, and ${T(j)} knows it.`, `${T(j)} is a lost vote for me. I put ${T(j)} up.`] });
        else if (mem) add({ alt: [`${T(j)} — I think I have ${T(j)}. ${cap(memoryOf(s, mem, id, j))}.`, `On the jury, ${T(j)} is probably mine. ${cap(memoryOf(s, mem, id, j))}.`] });
      }
      return { id, week: s.weekIndex, day: ws.day, moment, lines: out };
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
      if (extra.today) addUnit(recallEntry(s, rng, id, extra.today, day));
      // What was actually said in the scene, quoted — the words are the scene's own.
      if (extra.today && refs) {
        const said = (extra.today.lines || []).filter(l => l.sp && l.t.split(' ').length >= 6 && !/"/.test(l.t) && !/\?$/.test(l.t));
        const theirs = said.filter(l => l.sp !== id), mine = said.filter(l => l.sp === id);
        const best = (arr) => arr.slice().sort((x, y) => y.t.length - x.t.length)[0];
        const q = theirs.length && rng.chance(0.65) ? best(theirs) : best(mine) || best(theirs);
        if (q) {
          const O = q.sp === id ? null : n(s, q.sp), aff = O ? getRel(s, id, q.sp).aff : 0;
          const before = out.length;
          add(O ? `${O} said, "${q.t}"` : `I said, "${q.t}"`);
          if (out.length > before) add(O ? (aff > 35 ? rng.pick(['I believe that.', 'That got me.', 'I love that.', 'That stuck with me.']) : aff < -5 ? rng.pick(['Sure.', 'Okay.', 'Interesting choice.', 'We\'ll see.']) : rng.pick(['Noted.', 'Huh.', 'Good to know.', 'Filing it.'])) : rng.pick(['And I meant it.', 'Maybe too much.', 'I stand by it.', 'No regrets.']));
        }
      }
      // After the scene itself: what it means for where they stand with that person.
      if (x && s.cast[x] && (out.length === 0 || voiceLength(s, id) >= 2)) {
        const c = openConflicts(s).find(c0 => (c0.a === id && c0.b === x) || (c0.b === id && c0.a === x));
        const k = classify(s, id, x).kind;
        const cs = caseAgainst(s, id, x, day)[0];
        const vr = cs && cs.kind !== 'numbers' ? voicedReason(s, rng, id, cs) : null;
        if (c || ['rival', 'wounded'].includes(k) || getRel(s, id, x).aff < -10) add({ alt: [grievanceNote(s, rng, id, x, day), ...(vr ? [vr.t, ...vr.alts] : [])] });
        else add({ alt: [...relationshipNotes(s, rng, id, x, day), ...(vr && getRel(s, id, x).aff < 35 ? [vr.t, ...vr.alts].map(v => `Game-wise, though? ${v}`) : [])] });
      }
      if (!out.length) return { id, week: s.weekIndex, day: ws.day, moment, lines: [] };
      break;
    }
    default: {
      // What actually happened to them most recently (no generic mood filler).
      const recent = s.feeds.slice(-2).flatMap(f => f.entries.map(e => ({ e, day: f.day }))).filter(x => (x.e.who || []).includes(id) && x.e.type !== 'update').sort((a, b) => (b.e.drama || 0) - (a.e.drama || 0))[0];
      if (recent) addUnit(recallEntry(s, rng, id, recent.e, recent.day));
      if (!out.length && mood < -40) add(`I'm running on nothing. ${s.memory[id].mood < -60 ? 'I cried in the storage room today.' : 'This week has taken everything out of me.'}`);
    }
  }

  // 2) Their read of the house — only from what they know.
  const knownPlan = s.facts.find(f => !f.retired && f.kind === 'hohPlan' && f.week === s.weekIndex && knows(f, id) && f.holder !== id && f.target !== id);
  const knownAlliance = s.facts.find(f => !f.retired && f.kind === 'alliance' && knows(f, id) && !s.alliances.find(a => a.id === f.allianceId)?.members.includes(id) && s.alliances.find(a => a.id === f.allianceId)?.active);
  if (knownPlan && rng.chance(0.8)) add(`What ${n(s, knownPlan.target)} doesn't know is that ${n(s, knownPlan.target)} is the real target this week. ${n(s, knownPlan.holder)} told me.`);
  else if (knownAlliance && rng.chance(0.35)) { const al = s.alliances.find(a => a.id === knownAlliance.allianceId); const src = knownAlliance.knownBy[id]?.source; add(`I know ${listNames(al.members.filter(m => s.hg[m]?.status === 'active').map(m => n(s, m)))} are working together${src && s.cast[src] ? ` — ${n(s, src)} told me on Day ${knownAlliance.knownBy[id].day}` : ''}. They don't know I know.`); }
  else if (ws.hoh && ws.hoh !== id && moment === 'general') add(getRel(s, ws.hoh, id).aff > 30 ? `I think I'm safe with ${n(s, ws.hoh)} this week. I think.` : `I have no idea where I stand with ${n(s, ws.hoh)}, and that scares me.`);

  // 3) Trust — with the kind of bond
  const ally = act.filter(x => x !== about).sort((a, b) => (protectOf(s, id, b) + getRel(s, id, b).aff / 100) - (protectOf(s, id, a) + getRel(s, id, a).aff / 100))[0];
  if (ally && moment !== 'storyline' && moment !== 'nominator' && rng.chance(0.6)) add({ alt: relationshipNotes(s, rng, id, ally, day) });

  // 4) Distrust
  const enemy = act.filter(x => x !== about).sort((a, b) => ((s.memory[id].grudges[b] || 0) - getRel(s, id, b).aff + bond(s, id, b).betrayal) - ((s.memory[id].grudges[a] || 0) - getRel(s, id, a).aff + bond(s, id, a).betrayal))[0];
  if (enemy && enemy !== ally && moment !== 'storyline' && moment !== 'nominator' && !mentions(enemy) && rng.chance(0.6)) add(grievanceNote(s, rng, id, enemy, day));

  // 5) Worry
  const show = act.find(x => classify(s, id, x).kind === 'romantic');
  const threat = act.find(x => believesTargeted(s, id, x) > 0.5);
  if (ws.nominees?.includes(id) && moment !== 'nominated' && act.length >= 2 && moment !== 'finalist') {
    const fr = act.filter(x => !(ws.nominees || []).includes(x) && x !== ws.hoh && getRel(s, x, id).aff > 25).map(x => n(s, x));
    const voters = act.filter(x => !(ws.nominees || []).includes(x) && x !== ws.hoh).length;
    add(fresh(s, rng, id, [`I'm on the block, and I need ${Math.floor(voters / 2) + 1} votes. Right now I can count ${fr.length}.`, fr.length ? `If ${fr.slice(0, 2).join(' and ')} ${fr.length > 1 ? 'stick' : 'sticks'} with me, I might survive this.` : `I don't have a single vote I'd bet my life on.`, `Sitting on the block is the loneliest feeling in this house.`, `Everybody's nice to you when you're on the block. Nobody tells you the truth.`]));
  }
  else if (show && rng.chance(0.45)) add(fresh(s, rng, id, [`My biggest worry is that ${n(s, show)} and I are seen as a pair. Pairs go home.`, `Every time ${n(s, show)} and I sit together, I can feel the house counting.`, `If anyone splits ${n(s, show)} and me up, it'll be this week.`, `I need to stop cuddling ${n(s, show)} in the hammock in front of everybody.`]));
  else if (threat && !mentions(threat) && !['awareTarget'].includes(moment) && rng.chance(0.5)) { const ev = caseAgainst(s, id, threat, day).find(c => c.kind === 'targetingMe'); if (ev) add({ alt: [ev.first, ...(ev.alts || [])] }); }

  // 6) Strategy and next move
  const pool = act.filter(x => x !== ws.hoh);
  // The target they talk about is the one they've actually settled on (their plan, or the HOH's
  // deliberation this week), so the Diary Room and the feeds never disagree.
  const dl = ws.deliberation && ws.deliberation.hoh === id && ws.deliberation.week === s.weekIndex ? ws.deliberation.lean : null;
  const cp = currentPlan(s, id);
  const target = dl && pool.concat(ws.hoh === id ? act : []).includes(dl) ? dl : cp && !cp.closed && pool.includes(cp.target) ? cp.target : pool.length ? rankTargets(s, rng, id, pool)[0]?.id : null;
  const secretPower = s.powers.find(p => p.holder === id && !p.used && !p.expired && !['campDirector', 'prankster'].includes(p.type));
  if (secretPower && rng.chance(0.6)) add(`Nobody knows I'm sitting on the ${cap(secretPower.type)} Power. I just have to pick the right moment.`);
  if (target && moment !== 'nominator' && !(ws.nominees || []).length && s.weekIndex === 1) add(fresh(s, rng, id, [`It's way too early to have a target. Right now I just need people to like me.`, `My plan for now: be everyone's friend, find two people I can actually trust, and stay off the radar.`, `I'm watching who's pairing off. Pairs are dangerous, even on day one.`]));
  else if (target && !mentions(target) && moment !== 'nominator' && (moment !== 'storyline' || out.length < 2) && rng.chance(moment === 'storyline' ? 0.35 : 0.7)) {
    const c = caseAgainst(s, id, target, day)[0];
    if (c && c.kind !== 'numbers') {
      const T = n(s, target);
      const plan = currentPlan(s, id);
      const lead = fresh(s, rng, id, [`If I had the key tomorrow, it's ${T}.`, `The name in my head right now is ${T}.`, `${T} is my target.`, `Long term? ${T}.`, `Right now, it's ${T}.`]);
      const talked = plan && plan.target === target && !plan.closed ? plan.consulted.filter(x => x.response === 'agree').map(x => n(s, x.who)) : [];
      add({ alt: [c.first, ...(c.alts || [])].map(f => `${lead} ${f}${talked.length ? ` ${listNames(talked)} ${talked.length > 1 ? 'are' : 'is'} with me on it.` : ''}`) });
    }
  }
  // 7) The vote, if there is one — with the actual reason.
  {
    const noms = (ws.nominees || []).filter(x => s.hg[x]?.status === 'active');
    if (noms.length === 2 && !noms.includes(id) && id !== ws.hoh && rng.chance(0.6)) {
      const [a, b] = noms;
      const lean = (getRel(s, id, a).aff + protectOf(s, id, a) * 50) - (getRel(s, id, b).aff + protectOf(s, id, b) * 50);
      const outId = lean > 0 ? b : a, keep = lean > 0 ? a : b;
      const why = caseAgainst(s, id, outId, day)[0];
      if (why && why.kind !== 'numbers' && !mentions(outId)) add({ alt: [why.first, ...(why.alts || [])].map(f => `If the vote were today, I'd evict ${n(s, outId)}. ${f}`) });
      else { const mem = relationshipNote(s, rng, id, keep, day); if (mem) add(`If the vote were today, I'm keeping ${n(s, keep)}. ${mem}`); }
    }
  }
  if (out.length && rng.chance(0.2)) add(fresh(s, rng, id, COLOR[style] || COLOR.chill));
  // Lines pushed directly (decisions, plan reasons) are checked here, in order.
  const lines = [];
  out.forEach((x, i) => {
    if (registered.has(i)) { lines.push(x); return; }
    const p = { src: 'diary', event: `dr:${uid}#${i}`, speaker: id, day: day0, week: s.weekIndex, moment, refs };
    const r = checkLine(s, x, p);
    const y = r ? pruneLine(s, x, p)?.text : x;
    if (!y) return;
    registerLine(s, y, p); lines.push(y);
  });
  return { id, uid, refs, week: s.weekIndex, day: ws.day, moment, lines: lines.map(t => t.replace(/(\b[A-Z])\.\.(?!\.)/g, '$1.')) };
}

export function recordDiary(s, rng, id, moment, extra) {
  if (s.fast || !s.hg[id]) return;
  const d = diarySession(s, rng, id, moment, extra);
  d.pageIdx = s.pages.length;
  if (extra?.about) d.about = extra.about;
  if (extra?.voteDay) d.voteDay = true;
  if (d.lines.length && !validateDiary(s, d).length) s.diaries.push(d);
}
