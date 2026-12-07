// Open-ended conversation and activity engine.
//
// Conversations are not picked from a list of finished scenes. They are assembled, beat by beat,
// from what the people in them actually have to talk about:
//   - each houseguest's life outside (their profile: hometown, job, family, why they're here,
//     their stories, their interests, plus a set of everyday particulars — a pet, a first job,
//     a fear, a comfort food, what they miss — fixed per person, so it's always the same dog);
//   - their opinions (house debates: is a hot dog a sandwich), held consistently;
//   - the house itself today (the heat, the Have-Nots, the comp that just happened);
//   - their history with each other (what they've already told each other, inside jokes,
//     an argument they haven't settled, whether they're allies).
// A conversation moves the way real ones do: someone shares, the other relates or asks, a
// detail sends it somewhere else, people walk in and drift off, an opinion turns into an
// argument, and sometimes two people left alone slide into the game.
//
// Continuity: s.talk records who has learned what about whom, which topics each pair has
// covered and which follow-ups have been used. The next time a pair talks, a topic they've
// already covered comes back only with something new (a follow-up question, a development,
// a callback), never as the same conversation again.
//
// Every candidate line is checked against the season-wide registry before it's used; a beat
// that has nothing new to say is skipped rather than reworded.
import { getRel, adjust } from './relationships.js';
import { bond, bondEvent, addInsideJoke } from './bonds.js';
import { raiseConflict, conflictBetween } from './conflicts.js';
import { logEvent, irritate } from './history.js';
import { caseAgainst } from '../game/case.js';
import { alliancesOf } from './alliances.js';
import { checkLine, registerLine, purgeScope } from '../narrative/registry.js';
import { styleOf } from '../narrative/phrases.js';
import { myFamily, personalityOf, items, TOPIC_INTERESTS, PARTIES, OUTLOOKS } from './profile.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const prof = (s, id) => s.profiles?.[id] || {};
const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
// "Ha. " + "my first job..." -> "Ha. My first job..."; "Okay, " + "my..." stays lower-case.
const dot = (t) => /[.!?]$/.test(t) ? t : t + '.';
const lead = (l, t) => !l ? cap(t) : /[.!?—-]\s*$/.test(l) ? l + cap(t) : l + t;
const PRON = { M: ['him', 'his', 'he', "he's"], F: ['her', 'her', 'she', "she's"], NB: ['them', 'their', 'they', "they're"] };
const pr = (s, id, i) => (PRON[s.cast[id]?.gender] || PRON.NB)[i];
const has = (s, id, t) => s.cast[id]?.traits?.includes(t);
const hash = (str) => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const pickH = (arr, key) => arr[hash(key) % arr.length];
const their = (s, id, v) => String(v).replace(/\bmy\b/g, (PRON[s.cast[id]?.gender] || PRON.NB)[1]);

// ------------------------------------------------------------------ Who each person is
// Everyday particulars. Fixed per person (derived from who they are), so a houseguest's dog has
// one name all season and a fear mentioned in Week 2 is the same fear in Week 9.
const POOL = {
  petKind: ['beagle', 'rescue pit bull', 'orange tabby', 'bearded dragon', 'one-eyed cat', 'corgi', 'parakeet', 'senior chihuahua', 'pair of lop-eared rabbits', 'golden retriever', 'tortoise', 'three-legged greyhound'],
  petName: ['Biscuit', 'Pickles', 'Moose', 'Tater', 'Nugget', 'Gus', 'Waffles', 'Pepper', 'Sir Reginald', 'Beans', 'Ziggy', 'Noodle', 'Dolly', 'Meatball', 'Pancake', 'Otis'],
  firstJob: ['scooping ice cream at a boardwalk stand', 'bagging groceries at a Piggly Wiggly', 'washing cars at a car wash', 'selling popcorn at a movie theater', 'mowing lawns for the whole block', 'washing dishes at a summer camp', 'cold-calling people about extended warranties', 'tossing dough at a pizza place', 'cleaning fish tanks at a pet store', 'lifeguarding at a community pool', 'changing oil at a tire shop', 'folding sweaters at a mall store'],
  trip: ['Japan', 'Iceland', 'Greece', 'Peru', 'New Zealand', 'Morocco', 'the Amalfi Coast', 'Ghana', 'Portugal', 'Thailand', 'Alaska', 'Croatia'],
  fear: ['heights', 'deep water', 'birds', 'clowns', 'the dark', 'needles', 'spiders', 'elevators', 'frogs', 'balloons popping', 'escalators', 'moths'],
  talent: ['juggling', 'whistling with two fingers', "solving a Rubik's cube", 'impressions', 'a perfect cartwheel', 'folding a fitted sheet', 'naming every state capital', 'balancing a spoon on my nose', 'card tricks', 'yodeling', 'tying cherry stems with my tongue', 'parallel parking on the first try'],
  comfort: ['gumbo', 'pho', 'grilled cheese with tomato soup', 'tamales', 'baked mac and cheese', 'chicken and dumplings', 'shoyu ramen', 'biscuits and gravy', 'arroz con pollo', 'my aunt\'s lasagna', 'potato pierogi', 'red beans and rice'],
  miss: ['my own pillow', 'driving with the windows down', 'coffee that tastes like coffee', 'five minutes completely alone', 'a shower with real water pressure', 'knowing what time it is', 'sleeping in actual darkness', 'my car', 'Sunday dinner', 'my gym', 'music I picked myself', 'texting my best friend'],
  peeve: ['loud chewing', 'dishes left in the sink overnight', 'somebody finishing something and putting the empty box back', 'wet towels on the floor', 'whistling', 'people who reply "k"', 'someone touching my food', 'cabinet doors left open'],
  plan: ['a cheeseburger the size of my head', 'sleeping for two straight days', 'hugging my grandma', 'a road trip with my best friend', 'going right back to work', 'getting a tattoo from this summer', 'a hot bath and silence', 'watching every episode back'],
  guilty: ['dating shows', 'true crime podcasts', 'gas station snacks', 'singing alone in the car', 'romance novels', 'Saturday-morning cartoons', 'online shopping at 3 a.m.', 'fantasy football'],
};
// Things that keep a person busy in their head while they're cut off from home.
const OUTSIDE = [
  (s, id, L) => ({ key: 'pet', mine: `${L.petName} is probably sleeping on my side of the bed right now`, third: `${L.petName} is probably on ${pr(s, id, 1)} side of the bed` }),
  (s, id, L) => ({ key: 'plan', mine: `I've already decided my first night out is ${L.plan}`, third: `${pr(s, id, 1)} first night out is ${their(s, id, L.plan)}` }),
  (s, id, L) => ({ key: 'miss', mine: `I didn't know I'd miss ${L.miss} this much`, third: `${pr(s, id, 2)} misses ${their(s, id, L.miss)}` }),
];

// Values are dealt out across the cast so no two houseguests share a dog's name or a fear.
const LIFE = new WeakMap();
export function lifeOf(s, id) {
  let all = LIFE.get(s);
  if (!all || !all[id]) {
    all = {};
    const ids = Object.keys(s.cast).sort((a, b) => hash(s.cast[a].name) - hash(s.cast[b].name));
    for (const [k, arr] of Object.entries(POOL)) {
      const order = arr.slice().sort((x, y) => hash(x + k + ids.length) - hash(y + k + ids.length));
      ids.forEach((x, i) => { (all[x] ||= {})[k] = order[(i + hash(s.cast[x].name + k)) % order.length]; });
      // resolve collisions by walking forward
      const taken = new Set();
      for (const x of ids) { let j = order.indexOf(all[x][k]); while (taken.has(order[j % order.length]) && taken.size < order.length) j++; all[x][k] = order[j % order.length]; taken.add(all[x][k]); }
    }
    for (const x of ids) all[x].morning = hash(s.cast[x].name + 'chrono') % 2 === 0;
    LIFE.set(s, all);
  }
  return all[id];
}

// What a person can say about themselves, by topic: first-person (said), third-person (what a
// listener now knows), and the follow-ups a later conversation can come back with.
// Facets are fixed for a person (built from their profile), so they're built once per season.
const FACETS = new WeakMap();
function facets(s, id) {
  let m = FACETS.get(s); if (!m) FACETS.set(s, (m = {}));
  return (m[id] ||= buildFacets(s, id));
}
function buildFacets(s, id) {
  const L = lifeOf(s, id), P = prof(s, id);
  const out = [
    { k: 'pet', topic: 'pets', mine: `I have a ${L.petKind} named ${L.petName}`, third: `${pr(s, id, 2)} has a ${L.petKind} named ${L.petName}`, val: L.petName,
      tease: `You named a ${L.petKind} ${L.petName}?`, dev: [`I keep picturing ${L.petName} waiting by the door`, `Whoever's feeding ${L.petName} better not be overdoing the treats`, `${L.petName} turns ${hash(L.petName) % 9 + 3} while I'm in here and I'm missing it`] },
    { k: 'firstJob', topic: 'work', mine: `my first job was ${L.firstJob}`, third: `${pr(s, id, 1)} first job was ${L.firstJob}`, val: L.firstJob, dev: [`I still have a scar from ${L.firstJob.split(' ').slice(0, 2).join(' ')}`, `My manager at that job was the meanest woman alive and I'd still work for her again`] },
    { k: 'trip', topic: 'travel', mine: `first trip after this: ${L.trip}`, third: `${pr(s, id, 2)} wants to go to ${L.trip}`, val: L.trip, dev: [`I've had a ${L.trip} folder on my laptop for six years`, `I was halfway through saving for ${L.trip} when I got the call for this show`] },
    { k: 'fear', topic: 'fears', mine: `I'm terrified of ${L.fear}`, third: `${pr(s, id, 3)} terrified of ${L.fear}`, val: L.fear, comp: true,
      tease: `${cap(L.fear)}? Seriously?`, dev: [`If there's a competition with ${L.fear} in it, I'm finished`, `I had a dream about ${L.fear} last night and woke up sweating`] },
    { k: 'talent', topic: 'talents', mine: `my secret talent is ${L.talent}`, third: `${pr(s, id, 2)} has a secret talent: ${their(s, id, L.talent)}`, val: L.talent, show: true, dev: [`I've been practicing ${L.talent} in the bathroom when nobody's looking`] },
    { k: 'comfort', topic: 'food', mine: `first meal home: ${L.comfort}`, third: `${pr(s, id, 1)} comfort food is ${their(s, id, L.comfort)}`, val: L.comfort, dev: [`I can smell ${L.comfort} when I close my eyes`, `Slop tastes worse when you've been thinking about ${L.comfort} all day`] },
    { k: 'miss', topic: 'home', mine: `what I miss most is ${L.miss}`, third: `${pr(s, id, 2)} misses ${their(s, id, L.miss)}`, val: L.miss, dev: [`It's not even the big stuff. It's ${L.miss}.`] },
    { k: 'peeve', topic: 'house', mine: `my biggest pet peeve is ${L.peeve}`, third: `${pr(s, id, 1)} pet peeve is ${L.peeve}`, val: L.peeve, irritant: true },
    { k: 'guilty', topic: 'tv', mine: `my guilty pleasure is ${L.guilty}`, third: `${pr(s, id, 2)} is into ${L.guilty}`, val: L.guilty, tease: `${cap(L.guilty)}? I would not have guessed that.` },
    { k: 'chrono', topic: 'sleep', mine: pickH(L.morning ? [`I'm up before the lights, every single day`, `mornings are my whole personality`, `I wake up at six without an alarm`, `I'm the annoying morning person`] : [`I don't feel human until noon`, `I come alive after midnight`, `don't talk to me before coffee and lunch`, `my brain turns on at eleven p.m.`], (s.cast[id]?.name || id) + 'chr'), third: L.morning ? `${pr(s, id, 3)} a morning person` : `${pr(s, id, 3)} a night owl`, val: L.morning ? 'mornings' : 'nights' },
  ];
  if (P.hometown) out.push({ k: 'hometown', topic: 'home', mine: `I'm from ${P.hometown}`, third: `${pr(s, id, 2)} is from ${P.hometown}`, val: P.hometown, dev: [`Nobody in ${P.hometown.split(',')[0]} is going to believe I made it this far`] });
  if (P.occupation) { const field = /^(sales|marketing|retail|tech|finance|real estate|construction|hospitality|insurance|nursing|education|politics|music|fashion)$/i.test(P.occupation); const job = /^(a|an|the) /.test(P.occupation) ? P.occupation : /^[aeiou]/i.test(P.occupation) ? 'an ' + P.occupation : 'a ' + P.occupation; out.push({ k: 'job', topic: 'work', mine: field ? `back home I work in ${P.occupation}` : `back home I'm ${job}`, third: field ? `${pr(s, id, 2)} works in ${P.occupation}` : `${pr(s, id, 3)} ${job}`, val: P.occupation }); }
  if (P.family) { const f = String(P.family).split(';')[0].trim(); out.push({ k: 'family', topic: 'family', mine: `at home it's ${myFamily(f)}`, third: `${pr(s, id, 2)} has ${f}`, val: f, deep: true }); }
  if (P.whyWin) out.push({ k: 'why', topic: 'money', mine: `I'm here ${P.whyWin}`, third: `${pr(s, id, 3)} here ${P.whyWin.replace(/\bmy\b/g, pr(s, id, 1)).replace(/\bI\b/g, pr(s, id, 2)).replace(/\bme\b/g, pr(s, id, 0))}`, val: P.whyWin });
  for (const st of P.stories || []) out.push({ k: 'story:' + st.id, topic: st.topic, story: st.text, depth: st.depth, mine: st.text.replace(/\.$/, ''), third: `the story about "${st.text.split(' ').slice(0, 8).join(' ').replace(/[.,;]$/, '')}…"`, val: st.text, deep: st.depth >= 3 });
  // Everything the user wrote in the expanded profile takes the place of the invented
  // particulars (their own fear replaces the generated one, and so on), and adds more to say.
  const fromProfile = profileFacets(s, id);
  for (const f of fromProfile) f.user = true;
  for (const f of out) if (f.story && !(P.stories || []).find(x => x.text === f.story)?.generic) f.user = true;
  const replaced = new Set(fromProfile.map(f => f.replaces).filter(Boolean));
  return out.filter(f => !replaced.has(f.k)).concat(fromProfile);
}

const lc1 = (t) => t.charAt(0).toLowerCase() + t.slice(1);
const firstPerson = (t) => /^(I|I'm|I've|My|We|We're|Me|When|At|In|Growing|Back|Once|Last|One)\b/.test(t);
const LIFE_LEAD = { background: 'Quick background on me:', childhood: 'Growing up,', hometownLife: 'Back home,', school: 'In school,', careerStory: 'At work,', friendships: 'My friends back home —', milestones: 'Big moment for me:', memorable: 'Best story I have:', accomplishments: 'Proudest thing I\'ve done:', challenges: 'Hardest thing I\'ve been through:', ambitions: 'Someday,' };
const LIFE_TOPIC = { background: 'home', childhood: 'childhood', hometownLife: 'home', school: 'school', careerStory: 'work', friendships: 'friends', milestones: 'family', memorable: 'embarrassing', accomplishments: 'pride', challenges: 'hardship', ambitions: 'future' };
function profileFacets(s, id) {
  const P = prof(s, id), out = [];
  const third = (x) => their(s, id, x).replace(/\bI'm\b/g, pr(s, id, 3)).replace(/\bI\b/g, pr(s, id, 2)).replace(/\bme\b/g, pr(s, id, 0));
  for (const x of items(P.favFoods).slice(0, 2)) out.push({ k: 'favFood:' + x, topic: 'food', mine: `nothing beats ${x}`, third: `${pr(s, id, 2)} loves ${third(x)}`, val: x, common: 'food', replaces: 'comfort', dev: [`I'd trade the veto for a plate of ${x} right now`] });
  for (const x of items(P.favMusic).slice(0, 2)) out.push({ k: 'favMusic:' + x, topic: 'music', mine: `I could listen to ${x} all day`, third: `${pr(s, id, 2)} loves ${x}`, val: x, common: 'music', tease: `${cap(x)}? Okay, I see you.` });
  for (const x of items(P.favShows).slice(0, 2)) out.push({ k: 'favShow:' + x, topic: 'tv', mine: `I've rewatched ${x} more times than I'd admit`, third: `${pr(s, id, 2)} loves ${x}`, val: x, common: 'tv' });
  for (const x of items(P.favSports).slice(0, 2)) out.push({ k: 'favSport:' + x, topic: 'sports', mine: `I'm a die-hard ${x.replace(/^the /i, '')} fan`, third: `${pr(s, id, 3)} a ${x.replace(/^the /i, '')} fan`, val: x, common: 'sports', rival: true,
    dev: [`I have no idea how ${x} is doing and it's killing me`, `The last ${x} game I watched before I came in still makes me mad`] });
  for (const x of items(P.favActivities).slice(0, 2)) out.push({ k: 'favAct:' + x, topic: 'hobby', mine: `give me ${x} and I'm happy`, third: `${pr(s, id, 1)} happy place is ${third(x)}`, val: x });
  for (const x of items(P.peeves).slice(0, 1)) out.push({ k: 'peeve:' + x, topic: 'house', mine: `my biggest pet peeve is ${x}`, third: `${pr(s, id, 1)} pet peeve is ${third(x)}`, val: x, irritant: true, replaces: 'peeve' });
  for (const x of items(P.dislikes).slice(0, 2)) out.push({ k: 'dislike:' + x, topic: 'house', mine: `I can't stand ${x}`.replace("can't stand", 'have no patience for'), third: `${pr(s, id, 2)} hates ${third(x)}`, val: x });
  for (const x of items(P.laughs).slice(0, 1)) out.push({ k: 'laughs:' + x, topic: 'humor', mine: `${x} gets me every single time`, third: `${third(x)} makes ${pr(s, id, 0)} laugh`, val: x });
  for (const x of items(P.socialPref).slice(0, 1)) out.push({ k: 'social:' + x, topic: 'friends', mine: `honestly, I'm at my best in ${x}`, third: `${pr(s, id, 2)} prefers ${x}`, val: x });
  for (const x of items(P.freeTime).slice(0, 1)) out.push({ k: 'free:' + x, topic: 'hobby', mine: `my perfect day off: ${x}`, third: `${pr(s, id, 1)} perfect day off is ${third(x)}`, val: x });
  if (P.education) out.push({ k: 'education', topic: 'school', mine: `for school: ${P.education}`, third: `${pr(s, id, 2)} has ${third(P.education)}`, val: P.education });
  if (P.age) out.push({ k: 'age', topic: 'age', mine: `I'm ${P.age}, for the record`, third: `${pr(s, id, 3)} ${P.age}`, val: String(P.age), tease: `${P.age}? No way.` });
  for (const t of P.topics || []) out.push({ k: 'topic:' + t, topic: t === 'tv' || t === 'movies' || t === 'entertainment' ? 'tv' : t === 'fitness' || t === 'outdoors' ? 'hobby' : t, mine: `I'm really into ${(TOPIC_INTERESTS[t] || t).toLowerCase()}`, third: `${pr(s, id, 3)} into ${(TOPIC_INTERESTS[t] || t).toLowerCase()}`, val: TOPIC_INTERESTS[t] || t, common: t });
  for (const x of items(P.customInterests).slice(0, 3)) out.push({ k: 'custom:' + x, topic: 'hobby', mine: `I'm really into ${x}`, third: `${pr(s, id, 3)} into ${x}`, val: x, common: 'custom:' + x.toLowerCase() });
  for (const [k, lead] of Object.entries(LIFE_LEAD)) items(P[k]).slice(0, 3).forEach((x, i) => out.push({ k: `${k}:${i}`, topic: LIFE_TOPIC[k], story: firstPerson(x) ? x : `${lead} ${lc1(x)}`, mine: firstPerson(x) ? x : `${lead} ${lc1(x)}`, third: `${pr(s, id, 2)} told me about ${k === 'challenges' ? 'something hard' : k === 'childhood' ? 'growing up' : 'their life'}: "${x.split(' ').slice(0, 9).join(' ')}${x.split(' ').length > 9 ? '…' : ''}"`, val: x, depth: k === 'challenges' ? 3 : k === 'milestones' || k === 'friendships' ? 2 : 1, deep: k === 'challenges' }));
  const VAL = { values: (x) => `something I live by: ${x}`, goals: (x) => `my big goal is ${x}`, careerGoals: (x) => `career-wise, I want ${x}`, motivations: (x) => `what keeps me going is ${x}`, passions: (x) => `I'm passionate about ${x}` };
  for (const [k, f] of Object.entries(VAL)) for (const x of items(P[k]).slice(0, 2)) out.push({ k: `${k}:${x}`, topic: k === 'careerGoals' ? 'career' : 'values', mine: f(x), third: `${pr(s, id, 1)} ${k === 'values' ? 'rule to live by' : k === 'passions' ? 'passion' : 'goal'} is ${third(x)}`, val: x, depth: 2 });
  for (const x of items(P.fears).slice(0, 1)) out.push({ k: 'fear', topic: 'fears', mine: `I'm terrified of ${x}`, third: `${pr(s, id, 3)} terrified of ${third(x)}`, val: x, comp: true, replaces: 'fear', tease: `${cap(x)}? Seriously?` });
  // Private: insecurities and regrets come out only with someone they're close to.
  for (const x of items(P.insecurities).slice(0, 1)) out.push({ k: 'insecure', topic: 'insecurity', mine: /^that\b/.test(x) ? `I worry ${x}` : `I worry about ${x}`, third: `${pr(s, id, 2)} worries ${/^that\b/.test(x) ? third(x) : 'about ' + third(x)}`, val: x, depth: 3, deep: true, private: true });
  for (const x of items(P.regrets).slice(0, 1)) out.push({ k: 'regret', topic: 'hardship', mine: `my biggest regret is ${x}`, third: `${pr(s, id, 1)} biggest regret is ${third(x)}`, val: x, depth: 3, deep: true, private: true });
  // Politics and religion: only from someone who is comfortable sharing, and only rarely.
  const pol = P.politics || {};
  if (pol.discloses && pol.enjoys && pol.party && pol.party !== 'undisclosed') {
    const party = { unaffiliated: 'not affiliated with any party', independent: 'an independent', democrat: 'a Democrat', republican: 'a Republican', libertarian: 'a libertarian', green: 'with the Green Party', other: pol.views || 'my own thing' }[pol.party] || pol.party;
    let look = pol.outlook && !['undisclosed', 'other', ''].includes(pol.outlook) ? (OUTLOOKS[pol.outlook] || pol.outlook).toLowerCase() : null;
    if (look && look.slice(0, 6) === String(party).replace(/^(a|an) /, '').toLowerCase().slice(0, 6)) look = null;
    out.push({ k: 'politics', topic: 'politics', politics: true, mine: `politically I'm ${party}${look && pol.party !== 'other' ? `, pretty ${look}` : ''}${pol.views && pol.party !== 'other' ? `. ${cap(pol.views)}` : ''}`, third: `${pr(s, id, 3)} ${party}`, val: pol.outlook || pol.party, rare: true });
  }
  const rel = P.religion || {};
  if (rel.comfortable && rel.tradition && !/^(undisclosed|prefers? not)/i.test(rel.tradition)) {
    const t = rel.tradition.trim(), none = /^(none|no religion|not religious)$/i.test(t);
    const what = none ? 'not religious' : /^(agnostic|atheist)$/i.test(t) ? t.toLowerCase() : /^spiritual/i.test(t) || rel.spiritual ? 'spiritual, not really religious' : `${t}${rel.denomination ? ` (${rel.denomination})` : ''}`;
    const miss = pickH([', and I miss my community back home on the weekends', ', and I really miss going to services', ', and my faith is getting me through this house', ', and I pray more in here than I do at home'], (s.cast[id]?.name || id) + 'faith');
    out.push({ k: 'faith', topic: 'faith', faith: true, mine: `I'm ${what}${rel.practicing && !none ? miss : ''}`, third: `${pr(s, id, 3)} ${what}`, val: t, rare: true });
  }
  return out;
}

// Opinions people hold and will argue about. Each person's side is fixed (and how hard they hold
// it depends on how stubborn they are).
const DEBATES = [
  { k: 'hotdog', yv: 'Sandwich. Obviously.', nv: 'Not a sandwich.', label: 'the hot dog thing', q: 'is a hot dog a sandwich', yes: 'meat in bread is a sandwich, end of story', no: "a hot dog is its own category and you know it" },
  { k: 'cereal', yv: 'Milk first.', nv: 'Cereal first.', label: 'cereal before milk', q: 'milk first or cereal first', yes: 'milk first so the cereal stays crunchy', no: 'cereal first like a normal person' },
  { k: 'pineapple', yv: 'Pineapple, yes.', nv: 'Absolutely not.', label: 'pineapple on pizza', q: 'does pineapple belong on pizza', yes: 'sweet and salty is the whole point', no: 'fruit on pizza is a crime' },
  { k: 'socks', yv: 'Socks on.', nv: 'Socks off.', label: 'socks in bed', q: 'socks in bed, yes or no', yes: "cold feet are the worst feeling on earth", no: 'socks in bed is how you overheat at 3 a.m.' },
  { k: 'tp', yv: 'Over.', nv: 'Under.', label: 'the toilet paper thing', q: 'toilet paper over or under', yes: 'over, like the patent drawing', no: 'under, because cats can\'t unroll it' },
  { k: 'pets', yv: 'Dogs.', nv: 'Cats.', label: 'dogs versus cats', q: 'dogs or cats', yes: 'dogs, because a dog is happy to see you', no: 'cats, because a cat respects your space' },
  { k: 'beach', yv: 'Beach.', nv: 'Mountains.', label: 'beach versus mountains', q: 'beach or mountains', yes: 'beach, give me salt water', no: 'mountains, give me a cabin and a fire' },
  { k: 'calls', yv: 'Calling.', nv: 'Texting.', label: 'phone calls', q: 'texting or calling', yes: 'calling, because tone matters', no: 'texting, phone calls are an ambush' },
  { k: 'water', yv: 'Wet.', nv: 'Not wet.', label: 'whether water is wet', q: 'is water wet', yes: 'water makes things wet so it has to be wet', no: "water isn't wet, it makes other things wet" },
  { k: 'ghosts', yv: 'Real.', nv: 'Not real.', label: 'the ghost thing', q: 'are ghosts real', yes: "I've seen one, so yes", no: "it's drafts and old pipes, every time" },
  { k: 'aliens', yv: 'Not alone.', nv: 'Just us.', label: 'the alien thing', q: 'are we alone in the universe', yes: "there's no way it's just us", no: "if they were out there they'd have called" },
  { k: 'shower', yv: 'Night.', nv: 'Morning.', label: 'night showers', q: 'shower at night or in the morning', yes: 'night, you go to bed clean', no: 'morning, it wakes you up' },
];
const stance = (s, id, d) => hash((s.cast[id]?.name || id) + d.k) % 2 === 0;
const stubborn = (s, id) => { const p = persona(s, id); return (100 - p.patience) / 2.4 + (100 - p.temperament) / 2.4 + p.assertiveness / 4 + (has(s, id, 'stubborn') ? 15 : 0); };

// Topic associations: what a conversation about X tends to wander into.
const LINKS = { politics: ['money', 'family', 'work'], faith: ['family', 'home', 'values'], values: ['faith', 'family', 'future'], future: ['career', 'money', 'values'], music: ['tv', 'childhood', 'hobby'], sports: ['childhood', 'hobby', 'tv'], school: ['childhood', 'work', 'friends'], friends: ['home', 'childhood'], humor: ['tv', 'embarrassing'], age: ['childhood', 'future'], pride: ['work', 'family'], pets: ['home', 'family'], work: ['money', 'home', 'travel'], travel: ['food', 'money', 'fears'], fears: ['house', 'talents'], talents: ['tv', 'work'], food: ['home', 'family', 'house'], home: ['family', 'food', 'sleep'], house: ['sleep', 'food', 'fears'], tv: ['dating', 'sleep'], sleep: ['house', 'home'], family: ['childhood', 'home', 'money', 'faith'], money: ['family', 'travel', 'politics'], childhood: ['family', 'embarrassing'], dating: ['embarrassing', 'tv'], embarrassing: ['childhood', 'work'], career: ['work', 'money'], hobby: ['talents', 'tv'], hardship: ['family'], insecurity: ['childhood'] };
const SAY = { fears: 'Fears', talents: 'Talents', house: 'House stuff', money: 'The money', tv: 'Guilty pleasures', home: 'Home', work: 'Jobs', food: 'Food', family: 'Family', pets: 'Pets', travel: 'Travel', sleep: 'Sleep', childhood: 'Growing up', dating: 'Dating', embarrassing: 'Embarrassing stories', career: 'Work', hobby: 'Hobbies', hardship: 'Serious stuff', insecurity: 'Serious stuff', politics: 'Politics, somehow', faith: 'Faith', values: 'Life stuff', future: 'The future', music: 'Music', sports: 'Sports', school: 'School', friends: 'Friends back home', humor: 'What\'s funny', age: 'Ages', pride: 'Proud moments', videoGames: 'Video games', technology: 'Tech', reading: 'Books', fashion: 'Fashion', art: 'Art', photography: 'Photography', animals: 'Animals', collecting: 'Collecting', cooking: 'Cooking' };
const TOPIC_WORD = { pets: 'pets', work: 'jobs', travel: 'travel', fears: 'what scares them', talents: 'hidden talents', food: 'food from home', home: 'home', house: 'life in the house', tv: 'guilty pleasures', sleep: 'sleep', family: 'family', money: 'what the money would mean', childhood: 'growing up', dating: 'dating', embarrassing: 'embarrassing moments', career: 'careers', hobby: 'hobbies', hardship: 'the hard years', insecurity: 'insecurities', politics: 'politics', faith: 'faith', values: 'what they live by', future: 'the future', music: 'music', sports: 'sports', school: 'school', friends: 'friends back home', humor: 'what makes them laugh', age: 'how old everyone is', pride: 'proudest moments', videoGames: 'video games', technology: 'tech', reading: 'books', fashion: 'fashion', art: 'art', photography: 'photography', animals: 'animals', collecting: 'collecting', cooking: 'cooking', career: 'careers' };

// "I have a beagle named Biscuit" -> "you have a beagle named Biscuit"
function youForm(mine) {
  return mine.replace(/^back home /, '').replace(/^if I win, /, 'if you win, ').replace(/\bI'm\b/g, "you're").replace(/\bI've\b/g, "you've").replace(/\bI\b/g, 'you').replace(/\bmy\b/g, 'your').replace(/\bmyself\b/g, 'yourself').replace(/\bme\b/g, 'you');
}

// Personality (0–100 dimensions plus communication and conflict styles), from the profile.
const PERS = new WeakMap();
export function persona(s, id) {
  let m = PERS.get(s); if (!m) PERS.set(s, (m = {}));
  return (m[id] ||= personalityOf(s.cast[id] || {}));
}
const LEADS = { storyteller: ['Okay, so ', 'Okay, listen. ', '', ''], analytical: ['Objectively, ', '', '', ''], blunt: ['', ''], diplomatic: ['Honestly, ', ''], playful: ['Okay, fun fact, ', 'Random, but ', ''], reserved: ['', '', 'Um, '], direct: ['So ', ''] };
const REACT_BY = {
  sarcastic: ['Groundbreaking.', 'Riveting.', 'Wow. Shocking.', 'Fascinating.', 'Bold.'],
  warm: ['Okay, I love that.', 'Stop, that\'s cute.', 'Aw.', 'I love that for you.'],
  reserved: ['Huh.', 'Oh.', 'Okay.', 'Interesting.'],
};
function reactFor(s, rng, id, notes) {
  const p = persona(s, id);
  if (p.humor > 75 && rng.chance((p.humor - 60) / 60)) { notes?.push({ joke: id }); return rng.pick(['Iconic.', 'That\'s a sitcom.', 'I\'m screaming.', 'Put that on a shirt.', 'Oh, that\'s going in my standup.', 'Chef\'s kiss.']); }
  if (p.sarcasm > 65 && rng.chance(0.6)) return rng.pick(REACT_BY.sarcastic);
  if (p.extroversion < 35 && rng.chance(0.6)) return rng.pick(REACT_BY.reserved);
  if (p.empathy > 65 && rng.chance(0.4)) return rng.pick(REACT_BY.warm);
  return fill(rng, 'react');
}
// May this person tell this listener this thing yet? Private and deep things need closeness or a
// very open personality; politics and religion only come up rarely.
function shareable(s, rng, a, b, f) {
  const p = persona(s, a), close = bond(s, a, b).intimacy || 0;
  if (f.private) return close >= 30 || (p.openness > 75 && close >= 15);
  if (f.depth >= 2 || f.deep) return close >= 12 || p.openness >= 55 || rng.chance(p.openness / 160);
  if (f.rare) return rng.chance(0.5);
  return true;
}

// ------------------------------------------------------------------ Memory
function T(s) { return (s.talk ||= { known: {}, pairs: {}, devs: {}, debates: {}, told: {} }); }
const pkey = (a, b) => [a, b].sort().join('|');
const knowsAbout = (s, who, about, k) => !!T(s).known[who]?.[about + ':' + k];
function learnAbout(s, who, about, k, day) { if (who !== about) (T(s).known[who] ||= {})[about + ':' + k] = day; }
export function whatKnows(s, who, about) {
  const m = T(s).known[who] || {}, out = [];
  for (const [key, day] of Object.entries(m)) { const [a, k] = key.split(':'); if (a === about) { const f = facets(s, about).find(x => x.k === k || x.k === key.slice(a.length + 1)); if (f) out.push({ ...f, day }); } }
  return out;
}

// ------------------------------------------------------------------ Building a conversation
let DRAFT = 0;
function speaker(s, rng, ctxLines, used, day) {
  // Returns a function that adds the first candidate that is new — season-wide and within this
  // conversation (lines already drafted here are registered under a draft scope, so two people
  // can't use the same frame in one scene) — and returns it. Short conversational lines are always
  // allowed. The draft scope is cleared when the scene is finished; the feed gate then checks and
  // records the scene's lines for real.
  const scope = `draft:${++DRAFT}`;
  let k0 = 0;
  const can = (id, t) => !checkLine(s, t, { src: 'feed', event: 'draft', speaker: id, day });
  const add = (id, ...cands) => {
    for (const c of cands.flat()) {
      if (!c) continue;
      const t = cap(String(c).replace(/\s+/g, ' ').trim());
      const k = t.toLowerCase().replace(/[^a-z ]/g, '');
      if (used.has(k)) continue;
      if (!can(id, t)) continue;
      used.add(k); ctxLines.push({ sp: id, t });
      registerLine(s, t, { src: 'draft', event: `${scope}#${k0++}`, scope, speaker: id, day });
      return t;
    }
    return null;
  };
  add.can = can;
  add.done = () => purgeScope(s, scope);
  return add;
}
// Every scene builder clears its drafts on the way out, whatever it returns.
const drafting = (fn) => (...args) => { const box = []; try { return fn(...args, box); } finally { for (const a of box) a.done(); } };

const FILL = {
  react: ['No way.', 'Wait, really?', 'Stop.', 'Okay, I love that.', 'That tracks.', 'Huh.', 'Oh, I believe it.', 'Are you serious?', 'Okay, wow.', 'That explains a lot.', 'I need details.', 'Hold on.'],
  ask: ['What about you?', 'You?', 'Your turn.', 'And you?', 'Okay, what about you?'],
  agree: ['Same, honestly.', 'Thank you.', 'Exactly.', 'Correct answer.', 'See? Normal.'],
  push: ['Absolutely not.', 'You\'re wrong.', 'I can\'t agree.', 'Nope.', 'Hard no.', 'That\'s insane.'],
};
const fill = (rng, k) => rng.pick(FILL[k]);

const SETTINGS = {
  morning: [['the kitchen', 'over coffee'], ['the backyard', 'on the loungers'], ['the bathroom', 'doing their hair at the mirror']],
  afternoon: [['the backyard', 'in the shade'], ['the pool', 'floating around'], ['the kitchen', 'making lunch'], ['the hammock', 'swinging slowly']],
  evening: [['the living room', 'after dinner'], ['the kitchen', 'doing dishes'], ['the backyard', 'under the patio lights']],
  late: [['the bedroom', 'in the dark'], ['the backyard', 'on the couches past midnight'], ['the kitchen', 'raiding the pantry']],
};

// One person shares something about themselves; the other reacts, relates or asks more.
function exchange(s, rng, add, a, b, topic, day, notes) {
  const fa = facets(s, a).filter(f => (!topic || f.topic === topic) && !knowsAbout(s, b, a, f.k) && shareable(s, rng, a, b, f));
  if (!fa.length) return false;
  // What the user wrote about this person comes first; invented particulars fill in.
  const f = rng.weighted(fa, x => x.user ? 4 : 1);
  const pa = persona(s, a), pb = persona(s, b);
  const l0 = f.story ? null : rng.pick(LEADS[pa.communication] || ['', 'Okay, ', 'So ']);
  const said = add(a, f.story ? [dot(f.story)] : [dot(lead(l0, f.mine)), `${cap(f.mine.replace(/\.$/, ''))}, by the way.`, `Did I tell you ${f.mine.replace(/\.$/, '')}?`]);
  if (!said) return false;
  learnAbout(s, b, a, f.k, day);
  notes.push({ teller: a, to: [b], k: f.k, third: f.third, mine: f.mine, topic: f.topic, depth: f.depth || (f.deep ? 2 : 1), private: !!f.private, close: Math.round(bond(s, a, b).intimacy || 0), open: persona(s, a).openness });
  // Politics and religion: the listener engages only if they're comfortable; nobody argues
  // about faith.
  if (f.politics || f.faith) {
    const lp = prof(s, b)[f.politics ? 'politics' : 'religion'] || {};
    const willing = f.politics ? lp.enjoys && lp.discloses : lp.comfortable;
    const own = facets(s, b).find(x => x.k === (f.politics ? 'politics' : 'faith'));
    if (!willing || !own) { add(b, rng.pick(f.politics ? ['I don\'t really do politics.', 'Not touching that one.', 'Pass. Next topic.', 'I keep that private.'] : ['That\'s really nice.', 'I respect that.', 'Good for you.', 'That makes sense.'])); notes.push({ declined: b, topic: f.topic }); return f; }
    if (!add(b, [dot(cap(own.mine)), dot(cap(own.mine.split(',')[0]))])) return f;
    learnAbout(s, a, b, own.k, day); notes.push({ teller: b, to: [a], k: own.k, third: own.third, mine: own.mine, topic: own.topic, depth: 1 });
    if (f.politics && own.val !== f.val) add(a, rng.pick(pa.patience > 50 && pb.patience > 40 ? ['We\'d disagree on a lot.', 'Fair enough.', 'Respect.', 'Different worlds.'] : ['Oh, here we go.', 'Okay, we\'re not doing this.', 'Agree to disagree.']));
    else if (f.faith && own.val !== f.val) add(a, rng.pick(['I love that.', 'That\'s beautiful.', 'I respect that a lot.', 'We should compare notes sometime.']));
    else add(a, rng.pick(['Same here.', 'Look at us.', 'That\'s nice to hear.']));
    if (f.politics && own.val !== f.val) notes.push({ disagreeCivil: [a, b], topic: 'politics' });
    return f;
  }
  // The listener's response depends on who they are and what it was.
  const tp = (pb.humor * 0.7 + pb.sarcasm * 0.5) / 100;
  if (f.tease && rng.chance(0.08 + tp * 0.85)) {
    if (add(b, f.tease)) {
      notes.push({ tease: b, about: a });
      // A sarcastic tease to someone who takes things literally lands wrong.
      if (pb.sarcasm > 60 && pa.sarcasm < 35 && pa.humor < 50 && rng.chance(0.6)) { add(a, rng.pick(['Wait, are you making fun of me?', 'Is that bad?', 'Why are you saying it like that?'])); add(b, rng.pick(['No! Joking.', 'I was kidding.', 'It\'s a joke, babe.'])); notes.push({ misread: a, by: b }); }
    }
  }
  else if (f.deep || f.depth >= 3) add(b, pb.empathy > 60 ? rng.pick(['Come here.', 'I\'m so sorry.', 'Thank you. Really.', 'That\'s so much.']) : rng.pick(['Oh. Wow.', 'That\'s heavy.', 'Damn.', 'I had no idea.']));
  else add(b, reactFor(s, rng, b, notes));
  // Something they turn out to have in common.
  const saidHere = (id, k) => notes.some(q => q.teller === id && q.k === k);
  const shared = f.common && facets(s, b).find(x => x.common === f.common && !knowsAbout(s, a, b, x.k) && !saidHere(b, x.k));
  if (shared && rng.chance(0.8)) {
    const ok = add(b, [`Wait. ${dot(cap(shared.mine))}`, `${cap(shared.mine)} too.`]);
    if (ok) {
      learnAbout(s, a, b, shared.k, day);
      notes.push({ teller: b, to: [a], k: shared.k, third: shared.third, mine: shared.mine, topic: shared.topic, depth: 1 }, { common: f.common, between: [a, b], vals: [f.val, shared.val] });
      if (f.rival && shared.rival && shared.val !== f.val) add(a, rng.pick([`${shared.val}? We can't be friends.`, `Oh no. ${shared.val}.`]));
      else add(a, rng.pick(['No way.', 'Okay, we\'re friends now.', 'Finally, someone.', 'Stop. Same.']));
      bondEvent(s, a, b, { fun: 4, intimacy: 2 }, day, `Found out they're both into ${f.common.replace(/^custom:/, '')}`);
      return f;
    }
  }
  // Relate with their own version, or ask, or tease.
  const fb = facets(s, b).filter(x => x.topic === f.topic && !knowsAbout(s, a, b, x.k) && !x.story && !saidHere(b, x.k) && shareable(s, rng, b, a, x));
  if (fb.length && rng.chance(0.75)) {
    const g = rng.pick(fb);
    const ok = add(b, [dot(lead(rng.pick(['See, ', 'Okay, well ', 'Ha. ', 'Mine is worse — ', '']), g.mine)), `${cap(g.mine.replace(/\.$/, ''))}, so I get it.`]);
    if (ok) { learnAbout(s, a, b, g.k, day); notes.push({ teller: b, to: [a], k: g.k, third: g.third, mine: g.mine, topic: g.topic, depth: 1 }); if (g.tease && rng.chance(0.5) && add(a, g.tease)) notes.push({ tease: a, about: b }); else add(a, reactFor(s, rng, a, notes)); }
  } else if (f.dev && rng.chance(0.5)) {
    const usedDev = (T(s).devs[a] ||= []);
    const d = (f.dev || []).find(x => !usedDev.includes(x) && add.can(a, `${x}.`));
    if (d && add(b, rng.pick(['Tell me more.', 'Go on.', 'Like what?', 'Meaning?']))) useDev(s, a, { ...f, dev: [d] }, add, rng);
  }
  return f;
}
function useDev(s, id, f, add, rng) {
  const used = (T(s).devs[id] ||= []);
  const left = (f.dev || []).filter(d => !used.includes(d));
  if (!left.length) return null;
  const d = rng.pick(left);
  const t = add(id, `${d}.`.replace(/\.\.$/, '.'));
  if (t) used.push(d);
  return t;
}

// A disagreement about something that doesn't matter — until it does.
function debate(s, rng, add, ids, day, notes, out) {
  const open = DEBATES.filter(d => !T(s).debates[d.k + ':' + pkey(ids[0], ids[1])]);
  if (!open.length) return false;
  const d = rng.pick(open);
  const [a, b] = ids;
  const sa = stance(s, a, d), sb = stance(s, b, d);
  if (!add(a, [`Settle something for me: ${d.q}?`, `Okay, important question. ${cap(d.q)}?`, `${cap(d.q)}? Go.`])) return false;
  T(s).debates[d.k + ':' + pkey(a, b)] = day;
  add(b, [dot(cap(sb ? d.yes : d.no)), sb ? d.yv : d.nv]);
  if (sa === sb) { add(a, fill(rng, 'agree')); notes.push({ debate: d.k, agree: [a, b] }); return true; }
  add(a, [`${fill(rng, 'push')} ${dot(cap(sa ? d.yes : d.no))}`, `${fill(rng, 'push')} ${sa ? d.yv : d.nv}`]);
  for (const x of ids.slice(2)) add(x, [`${stance(s, x, d) ? d.yv : d.nv} Sorry, ${n(s, stance(s, x, d) === sa ? b : a)}.`]);
  const heat = (stubborn(s, a) + stubborn(s, b)) / 2 + (getRel(s, a, b).aff < 0 ? 20 : 0) + rng.int(0, 30) - 10;
  if (heat > 70) {
    // It stops being about the hot dog.
    const loser = stubborn(s, a) > stubborn(s, b) ? b : a, winner = loser === a ? b : a;
    const L = d.label;
    const m0 = out.length;
    const W = rng.shuffle([`You always have to be right about everything in here.`, `This is how every conversation with you goes, ${n(s, loser)}.`, `Why are you yelling about ${L}?`, `It's ${L}. Why is your face red?`, `You do this every time somebody disagrees with you.`]);
    const w1 = add(winner, W);
    const yelled = w1 && /yelling|face red/.test(w1);
    const l1 = w1 && add(loser, rng.shuffle((yelled ? [`I'm not yelling. You're being condescending about ${L}.`] : []).concat([`Wow. Okay. Over ${L}.`, `Don't talk to me like I'm a child over ${L}.`, `I'm done. Enjoy being right about ${L}.`, `That's rich, coming from you.`])));
    if (!l1) { out.length = m0; add(b, rng.pick(['Agree to disagree.', 'Unbelievable.'])); notes.push({ debate: d.k, disagree: [a, b] }); return true; }
    // How it ends depends on how each of them handles conflict.
    const cs = persona(s, loser).conflict, mediator = ids.slice(2).find(x => persona(s, x).conflict === 'mediate');
    if (mediator && add(mediator, [`Okay. Both of you. It's ${L}.`, `We are not doing this over ${L}.`])) { out.push({ sp: null, t: `${n(s, mediator)} steps between them. It cools off, mostly.` }); notes.push({ mediated: mediator }); }
    else if (cs === 'confront' && add(loser, [`No, finish your thought. Say what you actually mean.`, `Say it. Whatever you're really mad about, say it.`])) out.push({ sp: null, t: `${n(s, winner)} doesn't, and ${n(s, loser)} eventually storms off.` });
    else if (cs === 'compromise' && add(loser, ['Fine. You\'re wrong, but fine.', 'Okay. Truce.'])) out.push({ sp: null, t: `They let it drop, a little stiffly.` });
    else out.push({ sp: null, t: `${n(s, loser)} walks off. ${n(s, winner)} keeps going to whoever's left.` });
    irritate(s, loser, winner, cs === 'grudge' ? 14 : cs === 'compromise' ? 4 : 8, day, `got condescending about ${d.q}`, null);
    if (heat > 85) raiseConflict(s, loser, winner, 'squabble', day, { topic: d.label, severity: 12 });
    adjust(s, loser, winner, -5, -2); adjust(s, winner, loser, -3, 0);
    notes.push({ debate: d.k, fight: [loser, winner] });
    return 'fight';
  }
  add(b, rng.pick(['Agree to disagree.', 'We will never speak of this.', 'You\'re lucky I like you.', 'Unbelievable.']));
  if (rng.chance(0.35)) { addInsideJoke(s, a, b, d.label || d.k, day); notes.push({ joke: d.label || d.k, between: [a, b] }); }
  notes.push({ debate: d.k, disagree: [a, b] });
  return true;
}

// A topic the pair already covered comes back with something new.
function callback(s, rng, add, a, b, day, notes, tx) {
  const known = whatKnows(s, a, b).filter(f => f.day < day && f.dev?.length && !f.story && !(T(s).devs[b] || []).length >= f.dev.length);
  if (!known.length) return false;
  const f = rng.pick(known);
  const m = tx.mark();
  const q = add(a, [`You said ${youForm(f.mine)} — I keep thinking about that.`, `Earlier you said ${youForm(f.mine)}. Is that on your mind in here?`, `Wait, go back. ${cap(youForm(f.mine))}?`]);
  if (!q) return false;
  const d = useDev(s, b, f, add, rng);
  if (!d) { tx.undo(m); return false; }
  add(a, fill(rng, 'react'));
  notes.push({ callback: f.k, teller: b, to: [a], third: f.third, dev: d });
  return true;
}

// A real game thought surfacing out of a social moment.
function gameDrift(s, rng, add, a, b, day, notes, out) {
  const allied = alliancesOf(s, a).some(x => x.members.includes(b)) || getRel(s, a, b).trust > 35;
  if (!allied) return false;
  const pool = (s.weekState?.nominees || []).concat(Object.keys(s.hg).filter(x => s.hg[x].status === 'active')).filter(x => x !== a && x !== b && s.hg[x]?.status === 'active');
  for (const t of pool) {
    const c = caseAgainst(s, a, t, day).find(x => x.kind !== 'numbers');
    if (!c) continue;
    out.push({ sp: null, t: `With the others gone, ${n(s, a)} leans in.` });
    if (!add(a, [c.first, ...(c.alts || [])])) { out.pop(); continue; }
    const cb = caseAgainst(s, b, t, day)[0];
    if (!cb || !add(b, [`${rng.pick(['Same, but ', 'For me it\'s different. ', 'Mine\'s simpler. '])}${cb.first.charAt(0).toLowerCase() + cb.first.slice(1)}`, ...(cb.alts || [])])) add(b, rng.pick(['Noted.', 'I hear you.', 'Give me a day.', 'Don\'t say that out loud.']));
    notes.push({ game: t, between: [a, b] });
    return t;
  }
  return false;
}

const sharedTopics = (s, a, b) => { const A = new Set(prof(s, a).topics || []); return (prof(s, b).topics || []).filter(x => A.has(x)).length; };

// ------------------------------------------------------------------ Scenes
function pickPair(s, rng, ctx) {
  const ppl = ctx.people.filter(x => s.hg[x]?.status === 'active');
  if (ppl.length < 2) return null;
  // Talkative, sociable people start more conversations; people with something in common, or
  // who haven't heard each other's stories yet, find each other.
  const a = rng.weighted(ppl, x => { const p = persona(s, x); return 0.4 + p.sociability / 60 + p.extroversion / 80; });
  const pa = persona(s, a);
  const b = rng.weighted(ppl.filter(x => x !== a), x => { const p = persona(s, x); return Math.max(0.2, 1.1 + getRel(s, a, x).aff / 40 + bond(s, a, x).fun / 30 + (facets(s, x).some(f => !knowsAbout(s, a, x, f.k)) ? 1 : 0) + (sharedTopics(s, a, x) * 0.5) + (Math.abs(p.humor - pa.humor) < 20 ? 0.4 : 0) + p.extroversion / 200); });
  return b ? [a, b] : null;
}

// A two-person conversation (with possible arrivals and departures) that wanders.
export const conversation = drafting(function conversation(s, rng, ctx, slot = 'afternoon', box) {
  const pair = pickPair(s, rng, ctx);
  if (!pair) return null;
  const day = ctx.day;
  const [where, how] = rng.pick(SETTINGS[slot] || SETTINGS.afternoon);
  const lines = [], notes = [], used = new Set();
  const add = speaker(s, rng, lines, used, day); box.push(add);
  const tx = { mark: () => [lines.length, [...used]], undo: (m) => { lines.length = m[0]; used.clear(); m[1].forEach(x => used.add(x)); } };
  let who = pair.slice();
  let [a, b] = pair;
  const prior = T(s).pairs[pkey(a, b)] || [];
  const sq = conflictBetween(s, a, b);
  // Something unresolved between them comes first.
  if (sq && sq.type === 'squabble' && !sq.apologized) {
    const sorry = getRel(s, a, b).aff > 10 ? a : b, other = sorry === a ? b : a;
    if (add(sorry, [`About ${sq.cause?.text?.replace(/^snapped at \w+ over /, '') || 'the other day'} — I got way too heated. I'm sorry.`, `Can I say something? The thing about ${sq.cause?.text?.split(' over ').pop() || 'that'} was stupid, and I was a jerk.`])) {
      add(other, rng.pick(['Thank you. Me too.', 'We\'re good.', 'I was annoying too.', 'Okay. Hug it out.']));
      sq.apologized = day; sq.stage = 'resolved'; sq.events?.push({ day, type: 'apology', summary: `${n(s, sorry)} apologizes to ${n(s, other)} over a dumb argument.` });
      adjust(s, a, b, 6, 3); adjust(s, b, a, 6, 3);
      notes.push({ apology: [sorry, other] });
    }
  }
  // Then: a callback to an earlier talk, an inside joke, or something new.
  if (prior.length && rng.chance(0.6)) callback(s, rng, add, b, a, day, notes, tx) || callback(s, rng, add, a, b, day, notes, tx);
  const jokes = bond(s, a, b).jokes || [];
  if (jokes.length && rng.chance(0.25)) { const j = rng.pick(jokes); if (add(a, [`Don't start with me about ${j} again.`, `I'm still right about ${j}.`])) { add(b, rng.pick(['You started it.', 'You know I am.', 'Never.'])); notes.push({ jokeback: j, between: [a, b] }); } }
  // The main thread, wandering through linked topics.
  const seedTopics = [...new Set(facets(s, a).filter(f => !knowsAbout(s, b, a, f.k)).map(f => f.topic))];
  let topic = rng.pick(seedTopics.length ? seedTopics : Object.keys(LINKS));
  const hops = rng.int(1, 3);
  const path = [];
  for (let i = 0; i < hops; i++) {
    const m = tx.mark();
    if (i > 0) {
      const next = (LINKS[topic] || []).filter(t => !path.includes(t));
      if (!next.length) break;
      const t2 = rng.pick(next);
      if (rng.chance(0.6)) lines.push({ sp: null, t: `From ${TOPIC_WORD[topic] || topic}, it wanders to ${TOPIC_WORD[t2] || t2}.` });
      topic = t2;
    }
    const first = rng.chance(0.5) ? a : b, other = first === a ? b : a;
    const f = exchange(s, rng, add, first, other, topic, day, notes) || exchange(s, rng, add, other, first, topic, day, notes);
    if (!f) { tx.undo(m); break; }
    path.push(topic);
    // Someone walks in partway, and gets pulled into the same thread.
    if (i === 0 && rng.chance(0.3)) {
      const c = rng.pick(ctx.people.filter(x => !who.includes(x) && s.hg[x]?.status === 'active'));
      if (c) {
        const m2 = tx.mark();
        const pc = persona(s, c);
        if (pc.assertiveness > 65 && pc.extroversion > 55) { lines.push({ sp: null, t: `${n(s, c)} walks in mid-sentence and cuts right in.` }); add(c, rng.pick(['Sorry — wait, what?', 'Hold on, back up.', 'Okay, I need context.'])); notes.push({ interrupt: c }); }
        else if (persona(s, a).sociability > 65) { lines.push({ sp: null, t: `${n(s, a)} waves ${n(s, c)} over.` }); add(a, rng.pick([`${n(s, c)}, get over here.`, `${n(s, c)}! Come sit.`])); notes.push({ invite: c, by: a }); }
        else { lines.push({ sp: null, t: `${n(s, c)} wanders in${rng.chance(0.5) ? ' with a bowl of cereal' : ''} and sits down.` }); add(c, rng.pick(['What are we talking about?', 'What did I miss?', 'Who are we judging?', 'Is this private?'])); }
        add(rng.pick([a, b]), rng.pick([`${SAY[topic] || cap(topic)}.`, `${SAY[topic] || cap(topic)}. Keep up.`]));
        if (exchange(s, rng, add, c, rng.pick([a, b]), topic, day, notes)) who.push(c);
        else if (rng.chance(0.6) && debate(s, rng, add, [c, a, b], day, notes, lines)) who.push(c);
        else tx.undo(m2);
      }
    }
  }
  if (rng.chance(0.3) && !notes.some(x => x.debate)) debate(s, rng, add, [a, b], day, notes, lines);
  // A promise made, or one called in.
  const owed = (T(s).promises ||= []).find(p => !p.recalled && p.day < day && ((p.from === a && p.to === b) || (p.from === b && p.to === a)));
  if (owed && rng.chance(0.5)) {
    if (add(owed.to, [`You still owe me ${owed.what}, by the way.`, `Don't think I forgot about ${owed.what}.`])) { add(owed.from, rng.pick(['I know. I know.', 'It\'s happening.', 'First week out.'])); owed.recalled = day; notes.push({ promiseRecalled: owed }); }
  } else if (getRel(s, a, b).aff > 35 && rng.chance(0.25)) {
    const f = whatKnows(s, a, b).find(x => x.k === 'comfort' || x.k.startsWith('favFood') || x.k === 'trip');
    if (f && add(a, f.k === 'trip' ? `When this is over, I'm coming with you to ${f.val}.` : `When we get out, I'm buying you ${f.val}.`)) { add(b, rng.pick(['Deal.', 'I\'m holding you to that.', 'You promise?'])); const what = f.k === 'trip' ? `a trip to ${f.val}` : f.val; T(s).promises.push({ from: a, to: b, what, day }); notes.push({ promise: { from: a, to: b, what } }); }
  }
  // Someone leaves; the two left may turn to the game.
  if (who.length > 2 && !notes.some(q => q.fight)) { const l = who.pop(); lines.push({ sp: null, t: `${n(s, l)} heads off ${rng.pick(['to shower', 'to lie down', 'when the Diary Room calls', 'to start dinner'])}.` }); }
  if (rng.chance(ctx.phase === 'campaign' || ctx.phase === 'preNoms' ? 0.45 : 0.2)) gameDrift(s, rng, add, a, b, day, notes, lines);
  const spoken = lines.filter(l => l.sp).length;
  // A real conversation has more than one beat; a three-line swap of facts isn't a scene.
  const beats = notes.filter(x => x.k || x.debate || x.callback || x.apology || x.promise || x.promiseRecalled || x.game || x.common).length;
  if (spoken < 4 || beats < 2) return null;
  return finish(s, ctx, { type: 'convo', who, where, how, lines, notes, path, day });
});

// A big group conversation: several people, a shared question, everyone with their own answer.
export const groupTalk = drafting(function groupTalk(s, rng, ctx, slot = 'evening', box) {
  const ppl = ctx.people.filter(x => s.hg[x]?.status === 'active');
  if (ppl.length < 4) return null;
  const k = Math.min(ppl.length, rng.int(4, 6));
  const host = rng.weighted(ppl, x => 1 + (s.cast[x].social.social || 50) / 30);
  const who = [host, ...rng.sample(ppl.filter(x => x !== host), k - 1, x => Math.max(0.2, 1 + getRel(s, host, x).aff / 50))];
  const day = ctx.day;
  const [where] = rng.pick(SETTINGS[slot] || SETTINGS.evening);
  const lines = [], notes = [], used = new Set();
  const add = speaker(s, rng, lines, used, day); box.push(add);
  // The question is about something everyone has an answer to.
  const qs = [
    { k: 'trip', q: `If you win, where's the first place you go?` }, { k: 'fear', q: `Okay, everybody: what are you actually scared of?` },
    { k: 'firstJob', q: `Worst first job. Go around the room.` }, { k: 'comfort', q: `First meal when we get out. Everybody.` },
    { k: 'talent', q: `Everybody has a weird talent. Prove me wrong.` }, { k: 'miss', q: `What do you miss that you didn't expect to?` },
    { k: 'guilty', q: `Guilty pleasures. No judging.` }, { k: 'plan', q: `What's the first thing you do when you walk out that door?` },
  ].filter(x => !T(s).told[x.k + ':' + day] && who.filter(id => facets(s, id).some(f => f.k === x.k && !who.every(o => o === id || knowsAbout(s, o, id, f.k)))).length >= 3);
  if (!qs.length) return debateGroup(s, rng, ctx, who, where, day, box);
  const Q = rng.pick(qs);
  T(s).told[Q.k + ':' + day] = 1;
  if (!add(host, Q.q)) return null;
  let answered = 0;
  const gone = new Set();
  for (const id of rng.shuffle(who.slice())) {
    if (gone.has(id)) continue;
    const f = facets(s, id).find(x => x.k === Q.k);
    if (!f) continue;
    if (who.every(o => o === id || knowsAbout(s, o, id, f.k))) continue;
    if (!add(id, [dot(lead(rng.pick(['Easy. ', 'Okay, ', 'Mine\'s dumb. ', 'Don\'t laugh. ', '']), f.mine)), dot(cap(f.mine))])) continue;
    answered++;
    for (const o of who) learnAbout(s, o, id, f.k, day);
    notes.push({ teller: id, to: who.filter(x => x !== id), k: f.k, third: f.third, mine: f.mine, topic: f.topic, depth: 1 });
    const r = rng.pick(who.filter(x => x !== id && !gone.has(x)));
    if (f.tease && rng.chance(0.4)) add(r, f.tease); else if (rng.chance(0.5)) add(r, fill(rng, 'react'));
    // People come and go during a long group conversation.
    if (answered === 2 && rng.chance(0.35)) { const c = ppl.find(x => !who.includes(x)); if (c) { who.push(c); lines.push({ sp: null, t: `${n(s, c)} comes out of the bathroom and gets pulled in.` }); add(host, `${n(s, c)}, you too. ${Q.q.split('.').pop() || Q.q}`.trim()); } }
    if (answered === 3 && who.length > 4 && rng.chance(0.4)) { const l = who.find(x => x !== host && !gone.has(x) && notes.some(q => q.teller === x)); if (l) { gone.add(l); lines.push({ sp: null, t: `${n(s, l)} drifts off toward the bedroom halfway through.` }); } }
  }
  if (answered < 3) return null;
  // A detail from the round sends two of them off on their own tangent.
  if (rng.chance(0.5)) { const [x, y] = rng.sample(who.filter(z => !gone.has(z)), 2); if (y) exchange(s, rng, add, x, y, null, day, notes); }
  return finish(s, ctx, { type: 'groupTalk', who, where, how: 'all together', lines, notes, day, question: Q.q });
});
function debateGroup(s, rng, ctx, who, where, day, box) {
  const lines = [], notes = [], used = new Set();
  const add = speaker(s, rng, lines, used, day); box.push(add);
  const r = debate(s, rng, add, who, day, notes, lines);
  if (!r || lines.filter(l => l.sp).length < 3) return null;
  return finish(s, ctx, { type: 'groupTalk', who, where, how: 'all together', lines, notes, day });
}

// An activity invented from the people in it: their interests, combined.
const INVENT = [
  { need: ['trivia'], name: 'a "how well do you know the house" quiz', past: 'ran a quiz about each other', make: knowQuiz },
  { need: ['cooking'], name: "a from-memory attempt at somebody's comfort food", past: "tried to cook each other's comfort food from memory", make: comfortCook },
  { need: ['crafts'], name: 'a homemade board game about the house', past: 'made a board game about the house', make: (s, rng, ctx, ids, add, notes) => made(s, rng, ids, add, notes, 'board game', ['the Have-Not room is a "lose a turn" square', 'landing on the HOH room means you get to steal a snack', 'the Diary Room square makes you confess something']) },
  { need: ['workout', 'dancing'], name: 'a workout set to a routine they choreograph', past: 'choreographed a workout', make: (s, rng, ctx, ids, add, notes) => made(s, rng, ids, add, notes, 'workout routine', ['eight counts of squats, then a spin', 'burpees on the chorus', 'a plank where everyone has to sing']) },
  { need: ['makeovers'], name: 'a makeover for the least willing person in the house', past: 'did a surprise makeover', make: makeover },
  { need: ['pranks'], name: "a prank on somebody's bunk", past: 'pranked a bunk', make: prank },
  { need: ['chess', 'cards', 'boardGames', 'pool'], name: 'a lesson for someone who has never played', past: 'taught a game to someone who had never played', make: lesson },
  { need: ['singing', 'wordGames', 'storytelling'], name: 'a song about the house, written on the spot', past: 'wrote a song about the house', make: song },
  { need: ['napping', 'sunbathing', 'yoga'], name: 'a blanket fort in the living room', past: 'built a blanket fort', make: (s, rng, ctx, ids, add, notes) => made(s, rng, ids, add, notes, 'fort', ['every cushion in the house is in it', 'the couch is one wall', 'there is a strict no-game-talk rule inside']) },
];
export const inventedActivity = drafting(function inventedActivity(s, rng, ctx, slot = 'afternoon', box) {
  const ppl = ctx.people.filter(x => s.hg[x]?.status === 'active');
  if (ppl.length < 2) return null;
  const options = INVENT.filter(x => ppl.some(id => (prof(s, id).interests || []).some(i => x.need.includes(i))) && !(T(s).told['act:' + x.past] >= ctx.day - 4));
  if (!options.length) return null;
  const A = rng.pick(options);
  const hostPool = ppl.filter(id => (prof(s, id).interests || []).some(i => A.need.includes(i)));
  const host = rng.pick(hostPool);
  const others = rng.sample(ppl.filter(x => x !== host), Math.min(ppl.length - 1, rng.int(1, 3)), x => Math.max(0.2, 1 + getRel(s, host, x).aff / 40));
  const ids = [host, ...others];
  const lines = [], notes = [], used = new Set();
  const add = speaker(s, rng, lines, used, ctx.day); box.push(add);
  const r = A.make(s, rng, ctx, ids, add, notes, lines);
  if (!r || lines.filter(l => l.sp).length < 2) return null;
  T(s).told['act:' + A.past] = ctx.day;
  const where = r.where || rng.pick(['the living room', 'the kitchen', 'the backyard']);
  return finish(s, ctx, { type: 'invented', who: r.who || ids, where, how: A.name, lines, notes, day: ctx.day, activityName: A.name, past: A.past, interest: (prof(s, host).interests || []).find(i => A.need.includes(i)) });
});

// Trivia about each other — answered only from what each person has actually learned.
function knowQuiz(s, rng, ctx, ids, add, notes) {
  const [host, ...players] = ids;
  if (!players.length) return null;
  const subjects = ctx.people.filter(x => s.hg[x]?.status === 'active' && x !== host);
  let asked = 0;
  add(host, rng.pick(['Okay, quiz time. How well do you actually know these people?', 'House trivia. Loser does the dishes.', 'Pop quiz on your housemates.']));
  for (const p of players) {
    const subj = rng.pick(subjects.filter(x => x !== p));
    if (!subj) continue;
    const f = rng.pick(facets(s, subj).filter(x => !x.story && x.val && knowsAbout(s, host, subj, x.k)));
    if (!f) continue;
    const label = { pet: 'pet\'s name', firstJob: 'first job', trip: 'dream trip', fear: 'biggest fear', talent: 'secret talent', comfort: 'comfort food', miss: 'thing they miss most', peeve: 'pet peeve', guilty: 'guilty pleasure', hometown: 'hometown', job: 'job back home', favFood: 'favorite food', favMusic: 'favorite music', favSport: 'team', favShow: 'favorite show', age: 'age' }[f.k.split(':')[0]];
    if (!label) continue;
    if (!add(host, `${n(s, p)}: ${n(s, subj)}'s ${label}.`)) continue;
    asked++;
    if (knowsAbout(s, p, subj, f.k)) { add(p, `${cap(f.val)}.`); add(host, rng.pick(['Correct.', 'Point.', 'Okay, smarty.'])); notes.push({ quiz: p, subj, right: true, k: f.k }); }
    else {
      const wrong = POOL[{ pet: 'petName', firstJob: 'firstJob', trip: 'trip', fear: 'fear', talent: 'talent', comfort: 'comfort', favFood: 'comfort', miss: 'miss', peeve: 'peeve', guilty: 'guilty' }[f.k.split(':')[0]]];
      const guess = wrong ? rng.pick(wrong.filter(x => x !== f.val)) : 'no idea';
      add(p, `${cap(guess)}?`); add(subj, `It's ${f.val}. ${rng.pick(['Unbelievable.', 'Nobody listens to me.', 'Wow.', 'I feel so seen.'])}`);
      learnAbout(s, p, subj, f.k, ctx.day);
      notes.push({ quiz: p, subj, right: false, k: f.k });
      return { who: [...ids, subj].filter((x, i, a) => a.indexOf(x) === i) };
    }
  }
  return asked ? { who: ids } : null;
}
function comfortCook(s, rng, ctx, ids, add, notes) {
  const [cook, ...rest] = ids;
  const food = (id) => facets(s, id).find(x => x.k === 'comfort' || x.k.startsWith('favFood:'));
  const target = rest.find(x => food(x) && knowsAbout(s, cook, x, food(x).k)) || rest.find(x => food(x));
  if (!target) return null;
  const f = food(target);
  if (!knowsAbout(s, cook, target, f.k)) { add(cook, rng.pick(['What\'s your comfort food?', 'Homesick food. Go.', 'What do you miss eating?'])); add(target, `${cap(f.val)}. Why?`); learnAbout(s, cook, target, f.k, ctx.day); }
  else add(cook, `${n(s, target)}, sit down. I'm attempting ${f.val} with whatever is in that pantry.`);
  add(target, rng.pick([`You're going to ruin ${f.val} for me.`, `There is no way you can make ${f.val} with what we have.`]));
  lines(add, rng, cook, [`We have no ${rng.pick(['fresh herbs', 'stock', 'butter', 'cream'])}, so I'm improvising.`, `It's ${f.val} in spirit.`]);
  const good = rng.chance(0.6);
  add(target, good ? `Okay. That actually tastes like ${f.val}. I'm emotional.` : `That is not ${f.val}. But I love you for trying.`);
  bondEvent(s, cook, target, { fun: 5, intimacy: good ? 6 : 3 }, ctx.day, `Cooked ${f.val} for ${n(s, target)}`);
  notes.push({ cooked: f.val, for: target, by: cook, good });
  return { who: ids, where: 'the kitchen' };
}
function lines(add, rng, id, opts) { return add(id, rng.shuffle(opts.slice())); }
function made(s, rng, ids, add, notes, thing, rules) {
  const [h, ...o] = ids;
  if (!add(h, rng.shuffle(rules.slice()).map(r => `We're making a ${thing}. Rules: ${r}.`))) return null;
  const x = rng.pick(o);
  const f = rng.pick(facets(s, x).filter(f2 => !f2.story && f2.val && f2.val.length < 40));
  if (f) add(x, `Then I want a part where ${f.k === 'fear' ? `anyone who loses faces ${f.val}` : f.k === 'pet' ? `${f.val} is the mascot` : `everybody has to deal with ${f.val}`}.`);
  add(rng.pick(o), rng.pick(['This is the most fun I\'ve had in here.', 'I\'m in.', 'Who\'s keeping score?']));
  for (const y of o) bondEvent(s, h, y, { fun: 4 }, s.socialDay, `Made a ${thing} together`);
  notes.push({ made: thing, host: h });
  return { who: ids };
}
function makeover(s, rng, ctx, ids, add, notes) {
  const [h] = ids;
  const victim = ctx.people.filter(x => s.hg[x]?.status === 'active' && x !== h && !(prof(s, x).interests || []).includes('makeovers')).sort((a, b) => getRel(s, h, b).aff - getRel(s, h, a).aff)[0];
  if (!victim) return null;
  add(h, `${n(s, victim)}. Chair. Now.`);
  add(victim, rng.pick(['Absolutely not.', 'What are you going to do to me?', 'Fine. Nothing permanent.']));
  const f = facets(s, victim).find(x => x.k === 'job');
  add(h, f ? `You're getting a look nobody at your job would recognize.` : `Trust the process.`);
  add(victim, `Okay. I look like I'm about to host ${rng.pick(['a game show', 'the evening news', 'a cooking competition', 'a telethon'])}.`);
  bondEvent(s, h, victim, { fun: 6 }, ctx.day, 'Got a makeover');
  notes.push({ makeover: victim, by: h });
  return { who: [h, victim, ...ids.slice(1)].filter((x, i, a) => a.indexOf(x) === i) };
}
function prank(s, rng, ctx, ids, add, notes) {
  const [h, ...o] = ids;
  const mark = ctx.people.filter(x => s.hg[x]?.status === 'active' && !ids.includes(x)).sort((a, b) => bond(s, h, b).fun - bond(s, h, a).fun)[0];
  if (!mark) return null;
  const peeve = facets(s, mark).find(x => x.k.startsWith('peeve') && knowsAbout(s, h, mark, x.k));
  const fear = facets(s, mark).find(x => x.k === 'fear' && knowsAbout(s, h, mark, 'fear'));
  const what = fear && !/needles|heights|deep water/.test(fear.val) ? `paper ${fear.val.replace(/s$/, '')} cutouts under ${n(s, mark)}'s pillow` : peeve ? `a monument to ${n(s, mark)}'s pet peeve — ${peeve.val} — right on the bunk` : `every one of ${n(s, mark)}'s socks tied together`;
  add(h, `Okay. ${cap(what)}.`);
  add(rng.pick(o) || h, rng.pick(['You\'re evil.', 'This is going to start a war.', 'I\'m filming this in my head.']));
  const angry = getRel(s, mark, h).aff < 10;
  lines_(add, mark, angry ? `Who did this? I'm serious. Who did this?` : `I know it was you, ${n(s, h)}. I'm getting you back.`);
  if (angry) irritate(s, mark, h, 6, ctx.day, `pranked ${n(s, mark)}'s bunk`, 'the bedroom'); else bondEvent(s, h, mark, { fun: 5 }, ctx.day, 'Prank war');
  notes.push({ prank: mark, by: h, angry });
  return { who: [...ids, mark], where: 'the bedroom' };
}
const lines_ = (add, id, t) => add(id, t);
function lesson(s, rng, ctx, ids, add, notes) {
  const [h] = ids;
  const game = (prof(s, h).interests || []).find(i => ['chess', 'cards', 'boardGames', 'pool'].includes(i));
  const student = ids.slice(1).find(x => !(prof(s, x).interests || []).includes(game)) || ids[1];
  if (!student) return null;
  const G = { chess: 'chess', cards: 'spades', boardGames: 'the board game from the storage room', pool: 'pool' }[game];
  add(h, `${n(s, student)}, you've never played ${G}? Sit.`);
  const own = facets(s, student).find(x => x.k === 'job' || x.k === 'talent');
  add(student, own ? `I'll have you know I'm ${own.k === 'talent' ? `great at ${own.val}` : own.mine.replace(/^back home /, '')}. How hard can ${G} be?` : `How hard can ${G} be?`);
  const quick = (s.cast[student].comp?.mental ?? 50) > 60;
  add(h, quick ? `Wait. You just beat me. Did you lie about never playing?` : `That's the third time you've ${game === 'chess' ? 'lost your queen' : game === 'pool' ? 'scratched' : 'reneged'}.`);
  bondEvent(s, h, student, { fun: 4, intimacy: 2 }, ctx.day, `Taught ${n(s, student)} ${G}`);
  if (quick && s.cast[h].social.strategic > 55) notes.push({ gameNote: `${n(s, student)} picked up ${G} in ten minutes`, by: h, about: student });
  notes.push({ lesson: G, by: h, student, quick });
  return { who: ids };
}
function song(s, rng, ctx, ids, add, notes) {
  const [h, ...o] = ids;
  const subj = rng.pick(ctx.people.filter(x => s.hg[x]?.status === 'active'));
  const f = rng.pick(facets(s, subj).filter(x => !x.story && x.val && x.val.length < 30 && knowsAbout(s, h, subj, x.k)));
  add(h, `New song. It's called "${n(s, subj)} and the ${f ? f.val.split(' ').slice(-1)[0].replace(/[^A-Za-z]/g, '') : 'Missing Spoon'}."`);
  add(rng.pick(o) || h, rng.pick(['Please don\'t.', 'Is there a chorus?', 'I\'ll do harmony.']));
  add(h, f ? `"${cap(f.third.replace(/^(he|she|they)\s/, n(s, subj) + ' ').replace(/^(his|her|their)\s/, n(s, subj) + "'s "))}, oh-oh."` : `"Somebody took the last clean spoon, oh-oh."`);
  if (subj !== h) add(subj, ids.includes(subj) ? 'I hate this. Sing it again.' : rng.pick(['I can hear you!', 'I\'m right here!']));
  notes.push({ song: subj, by: h });
  return { who: [...ids, subj].filter((x, i, a) => a.indexOf(x) === i) };
}

// ------------------------------------------------------------------ Record keeping
function finish(s, ctx, x) {
  const { who, lines, notes, day } = x;
  const tellers = notes.filter(q => q.teller);
  const P = (T(s).pairs[pkey(who[0], who[1])] ||= []);
  P.push({ day, topics: [...new Set(notes.map(q => q.topic).filter(Boolean))], type: x.type });
  if (P.length > 30) P.splice(0, P.length - 30);
  // What happened, for the season history (Diary Rooms and later conversations draw on it).
  for (const q of tellers) for (const to of q.to) {
    logEvent(s, { day, kind: 'talk', actor: q.teller, subject: to, who: [q.teller, to], tone: 'pos', where: x.where, text: `told ${n(s, to)} that ${q.third}`, data: { etype: 'talk', third: q.third, mine: q.mine, topic: q.topic, hour: null } });
    bondEvent(s, q.teller, to, { fun: 2, intimacy: q.depth >= 3 ? 6 : q.depth >= 2 ? 3 : 1 }, day, `Talked about ${TOPIC_WORD[q.topic] || q.topic}`);
  }
  if (x.type === 'invented') logEvent(s, { day, kind: 'activity', actor: who[0], who, tone: 'pos', where: x.where, text: x.past, data: { etype: 'activity', invented: x.past, activity: x.interest } });
  const topics = [...new Set(notes.map(q => TOPIC_WORD[q.topic]).filter(Boolean))];
  const summary = x.type === 'invented'
    ? `${n(s, who[0])} talks ${who.slice(1).map(id => n(s, id)).join(', ').replace(/, ([^,]*)$/, ' and $1')} into ${x.activityName}.`
    : x.type === 'groupTalk'
      ? `${x.question ? `"${x.question}" goes around the ${x.where.replace(/^the /, '')}` : `An argument breaks out in ${x.where}`} — ${who.map(id => n(s, id)).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`
      : `${n(s, who[0])} and ${n(s, who[1])} talk ${x.how} in ${x.where}${topics.length ? `: ${topics.join(', then ')}` : ''}.${notes.some(q => q.fight) ? ' It gets heated.' : notes.some(q => q.game) ? ' It turns into game talk.' : ''}`;
  return { type: x.type, who, where: x.where, summary, lines, notes, shape: x.type, fun: 3 + (notes.some(q => q.fight) ? 2 : 0), drama: notes.some(q => q.fight || q.prank?.angry) ? 3 : 1, beats: describeBeats(s, x) };
}
// For the AI writer: what has to happen, in order, with the facts that change hands.
function describeBeats(s, x) {
  return x.notes.map(q => q.callback ? `follow-up: ${n(s, q.teller)} adds something new about ${q.third}` : q.teller && q.mine ? `${n(s, q.teller)} tells ${q.to.map(t => n(s, t)).join(' and ')} that ${q.mine.replace(/^I\b/, n(s, q.teller))}`
    : q.debate ? `argument about ${DEBATES.find(d => d.k === q.debate)?.q}${q.fight ? ` that gets personal between ${q.fight.map(t => n(s, t)).join(' and ')}` : ''}`
    : q.callback ? `follow-up on ${q.third}` : q.apology ? `${n(s, q.apology[0])} apologizes to ${n(s, q.apology[1])}` : q.game ? `game talk about ${n(s, q.game)}` : q.cooked ? `${n(s, q.by)} cooks ${q.cooked} for ${n(s, q.for)}` : q.tease ? `${n(s, q.tease)} teases ${n(s, q.about)}` : q.joke ? `new inside joke: ${q.joke}` : q.jokeback ? `callback to their inside joke (${q.jokeback})` : q.common ? `they discover a shared interest (${q.common})` : q.promise ? `${n(s, q.promise.from)} promises ${n(s, q.promise.to)} ${q.promise.what}` : q.promiseRecalled ? `${n(s, q.promiseRecalled.to)} reminds ${n(s, q.promiseRecalled.from)} of an earlier promise (${q.promiseRecalled.what})` : q.misread ? `${n(s, q.misread)} takes ${n(s, q.by)}'s joke the wrong way` : q.declined ? `${n(s, q.declined)} politely declines to discuss ${q.topic}` : q.interrupt ? `${n(s, q.interrupt)} interrupts` : q.quiz ? `quiz question for ${n(s, q.quiz)} about ${n(s, q.subj)} (${q.right ? 'right' : 'wrong'})` : '').filter(Boolean).join('; ');
}

// For the Diary Room: what this person took away from a conversation.
export function talkRecall(s, id, e) {
  const out = [];
  for (const q of e.notes || []) {
    if (q.teller && q.teller !== id && q.to.includes(id) && q.depth >= 2) out.push(`${n(s, q.teller)} told me ${q.third}. ${q.depth >= 3 ? 'That stays with me.' : 'I didn\'t know that.'}`);
    else if (q.teller && q.teller !== id && q.to.includes(id) && /fear/.test(q.k || '') && s.cast[id].social.strategic > 55) out.push(`${n(s, q.teller)} is scared of ${lifeOf(s, q.teller).fear}. I'm keeping that for the next competition.`);
    else if (q.fight?.includes(id)) { const o = q.fight.find(x => x !== id); out.push(`${n(s, o)} and I got into it over ${DEBATES.find(d => d.k === q.debate)?.q}. It was never about that.`); }
    else if (q.apology?.includes(id)) out.push(q.apology[0] === id ? `I apologized to ${n(s, q.apology[1])}. I was wrong and it felt good to say it.` : `${n(s, q.apology[0])} apologized to me today. I didn't expect it.`);
    else if (q.game && q.between.includes(id)) out.push(`It started as nothing and ended with ${n(s, q.game)}'s name on the table.`);
    else if (q.cooked && q.for === id) out.push(`${n(s, q.by)} tried to make me ${q.cooked}. ${q.good ? 'It tasted like home.' : 'It did not taste like home. It still meant a lot.'}`);
    else if (q.quiz === id && !q.right) out.push(`I blanked on ${n(s, q.subj)} in the quiz. That's on me; I need to listen better.`);
    else if (q.gameNote && q.by === id) out.push(`${q.gameNote}. Note to self.`);
    else if (q.common && q.between.includes(id)) { const o = q.between.find(x => x !== id); out.push(`Turns out ${n(s, o)} and I are both into ${String(q.common).replace(/^custom:/, '').replace(/^tv$/, 'TV')}. I did not see that coming.`); }
    else if (q.promise && (q.promise.from === id || q.promise.to === id)) out.push(q.promise.from === id ? `I promised ${n(s, q.promise.to)} ${q.promise.what} when we get out. I meant it.` : `${n(s, q.promise.from)} promised me ${q.promise.what}. I'm going to collect.`);
    else if (q.misread === id) out.push(`I think ${n(s, q.by)} was joking. I genuinely could not tell.`);
    else if (q.declined === id) out.push(`I'm not getting into ${q.topic === 'politics' ? 'politics' : 'that'} in this house. Nothing good comes from it.`);
    else if (q.teller && q.teller !== id && q.to.includes(id) && q.private) out.push(`${n(s, q.teller)} told me something I don't think anyone else in here knows. I'm keeping it that way.`);
  }
  // What they still haven't told anyone (the viewers hear it; the house doesn't).
  if (!out.length) { const hidden = facets(s, id).find(f => f.private && !Object.keys(s.cast).some(o => knowsAbout(s, o, id, f.k))); if (hidden) out.push(`Nobody in here knows ${hidden.mine.replace(/^I worry/, 'how much I worry').replace(/^my biggest regret is/, 'that my biggest regret is')}.`); }
  return out.slice(0, 3);
}
