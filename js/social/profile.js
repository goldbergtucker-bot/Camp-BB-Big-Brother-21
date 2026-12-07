// Personal profiles: what a houseguest likes to do, where they come from, and the stories they
// carry. These give each person something individual to talk about and do, so their feed
// presence is shaped by who they are. Everything here is editable in the Cast editor;
// anything left blank is filled in once, deterministically, from the description and traits.
import { makeRng } from '../core/rng.js';

export const INTERESTS = {
  chess: 'Chess', cards: 'Card games', boardGames: 'Board games', pool: 'Pool (billiards)', wordGames: 'Word & party games',
  trivia: 'Trivia', cooking: 'Cooking', baking: 'Baking', workout: 'Working out', yoga: 'Yoga & stretching', swimming: 'Swimming',
  sunbathing: 'Sunbathing', singing: 'Singing', dancing: 'Dancing', crafts: 'Arts & crafts', storytelling: 'Telling stories',
  pranks: 'Pranks', basketball: 'Shooting hoops', makeovers: 'Hair & makeup', napping: 'Napping',
};

const DEFAULTS = {
  'Avery Lennox': { hometown: 'Tampa, Florida', occupation: 'event planner', family: 'two younger sisters she basically raised; a mom who calls her every single night', interests: ['crafts', 'dancing', 'boardGames', 'makeovers'],
    whyWin: 'to buy my mom a house with a yard, because we always rented',
    stories: ['childhood|At eight I organized a neighborhood "wedding" for two dogs, complete with a cake made of dirt.', 'embarrassing|I once planned an entire surprise party for the wrong Jessica.', 'family|When my parents split up I was twelve, and I became the one who packed school lunches for my sisters.|3', 'dating|My last boyfriend proposed at an Applebee\'s and I said "can I think about it" — out loud, in front of the whole restaurant.', 'ambition|I want my own event company with my sisters\' names on the sign.'] },
  'Marcus Hale': { hometown: 'Birmingham, Alabama', occupation: 'former college linebacker, now a high-school football coach', family: 'his grandmother, who raised him; a little brother in the Army', interests: ['workout', 'basketball', 'cards', 'pool'],
    whyWin: 'to fund a weight room for the kids I coach',
    stories: ['career|I blew out my knee senior year two weeks before the draft combine.|3', 'childhood|My grandmother made me read the newspaper sports page out loud every morning so I would "learn words and learn ball."', 'embarrassing|I once ran the wrong way for twenty yards on national television.', 'family|My brother deployed the same week I got cast; we didn\'t get to say goodbye properly.|3', 'ambition|I want to coach college ball and prove I still belong on the field.'] },
  'Priya Desai': { hometown: 'Edison, New Jersey', occupation: 'data analyst', family: 'very traditional parents who think she is "at a work retreat"', interests: ['chess', 'trivia', 'wordGames'],
    whyWin: 'to prove a superfan can actually play the game, not just talk about it',
    stories: ['hobby|I have a spreadsheet ranking every Big Brother HOH competition ever played.', 'family|My parents still don\'t know I applied; I told them I was at a corporate retreat.', 'childhood|I was the kid who read the board game rules out loud before anyone was allowed to touch the pieces.', 'insecurity|In school I was always "the smart one" and never "the fun one," and that still stings.|3'] },
  'Cole Brandt': { hometown: 'Scottsdale, Arizona', occupation: 'bartender', family: 'a dad who owns a car wash; three older brothers', interests: ['pool', 'cards', 'cooking', 'dancing'],
    whyWin: 'to open my own bar and stop working for other people',
    stories: ['career|I have heard every breakup story in Arizona from behind the bar.', 'dating|I dated a girl for a year who turned out to be engaged to someone else the entire time.|2', 'embarrassing|I fell asleep standing up during my own brother\'s wedding toast.', 'family|Being the youngest of four boys means I have never once won an argument at Thanksgiving.'] },
  'Delia Moreno': { hometown: 'San Antonio, Texas', occupation: 'retired schoolteacher', family: 'two grown sons, a husband of thirty years, and a brand-new granddaughter', interests: ['cooking', 'baking', 'crafts', 'storytelling', 'boardGames'],
    whyWin: 'to pay for my granddaughter\'s college before she even starts kindergarten',
    stories: ['career|I taught fourth grade for thirty-one years and I still get wedding invitations from former students.', 'family|My granddaughter was born three weeks before I moved into the house — I have held her exactly twice.|3', 'hardship|I beat breast cancer six years ago and decided right then to stop saying "someday."|3', 'childhood|I grew up the oldest of seven kids in a two-bedroom house and learned to cook for nine people by age ten.'] },
  'Trent Calloway': { hometown: 'Austin, Texas', occupation: 'crypto investor', family: 'parents who "don\'t understand blockchain"', interests: ['chess', 'workout', 'cards', 'pool'],
    whyWin: 'because I think I deserve it, honestly',
    stories: ['career|I made a lot of money in crypto in 2021 and lost most of it in 2022, which I describe as "a learning experience."|2', 'embarrassing|I once gave a TED-style talk at a wedding that nobody asked for.', 'childhood|I sold candy out of my locker in middle school and got suspended for "running an unlicensed business."'] },
  'Simone Achebe': { hometown: 'Atlanta, Georgia', occupation: 'ER nurse and marathon runner', family: 'Nigerian parents, a twin brother who is a doctor, and a lot of opinions at dinner', interests: ['workout', 'yoga', 'swimming', 'cooking'],
    whyWin: 'to pay off nursing school loans and finally take a vacation',
    stories: ['career|I worked the ER through the worst of the pandemic and still can\'t hear a certain alarm sound without flinching.|3', 'family|My parents still introduce my twin as "the doctor" and me as "also in medicine."|2', 'hobby|I have run eleven marathons and threw up at the finish line of nine of them.', 'childhood|My mom made jollof rice every Sunday and I have never found a version that comes close.'] },
  'Jonah Park': { hometown: 'Seattle, Washington', occupation: 'software engineer', family: 'Korean-American parents who run a dry cleaner; a younger sister in college', interests: ['chess', 'wordGames', 'trivia', 'cards'],
    whyWin: 'to retire my parents from the dry cleaner',
    stories: ['family|My parents have worked six days a week at their dry cleaner for twenty-five years.|2', 'insecurity|I came on the show partly because I have spent most of my life feeling invisible in a room.|3', 'embarrassing|I once accidentally sent my entire company a calendar invite titled "cry in the stairwell."', 'hobby|I was ranked in my state for chess at fourteen and quit because I "peaked."'] },
  'Kayla Briggs': { hometown: 'Baton Rouge, Louisiana', occupation: 'pageant queen and salon owner', family: 'a pageant-mom mother and a quiet dad who builds boats', interests: ['makeovers', 'sunbathing', 'dancing', 'singing'],
    whyWin: 'to prove I am more than a sash and a smile',
    stories: ['career|I lost Miss Louisiana by half a point and I still know exactly which judge did it.', 'family|My mom entered me in my first pageant at age three, and I have never fully decided if I loved it.|3', 'embarrassing|During a talent portion my baton flew into the second row and hit a state senator.', 'dating|I am "talking to" three men back home and I have no intention of choosing.'] },
  'Luis Ortega': { hometown: 'Fresno, California', occupation: 'firefighter', family: 'five siblings, a mom who prays for him every shift, and a pit bull named Biscuit', interests: ['pranks', 'cooking', 'basketball', 'storytelling', 'singing'],
    whyWin: 'to put my mom in a house where she can finally retire',
    stories: ['career|In my second year on the job I carried a kid out of a house fire and I still keep in touch with the family.|3', 'embarrassing|I got my head stuck in the fire station railing during a prank and needed my own crew to cut me out.', 'family|Biscuit the pit bull sleeps in my bed and hogs all the blankets.', 'childhood|I was the class clown every single year and I have the detention slips to prove it.'] },
  'Hannah Wilde': { hometown: 'Boulder, Colorado', occupation: 'yoga instructor', family: 'hippie parents who live in a converted school bus', interests: ['yoga', 'sunbathing', 'swimming', 'crafts', 'napping'],
    whyWin: 'to open a yoga retreat in the mountains',
    stories: ['childhood|I grew up partly in a converted school bus that my parents drove around the country.', 'embarrassing|I fell asleep in savasana during my own class and the students quietly left.', 'insecurity|People assume I am "just chill," but I get so anxious before big moments that I can\'t eat.|3'] },
  'Derek Okafor': { hometown: 'Chicago, Illinois', occupation: 'corporate lawyer', family: 'a wife who is "absolutely watching this" and a one-year-old son', interests: ['pool', 'cards', 'trivia', 'chess'],
    whyWin: 'to buy my time back — I have missed too much of my son\'s first year',
    stories: ['family|I missed my son\'s first steps because I was in a deposition, and I still think about it.|3', 'career|I billed 2,400 hours last year and I don\'t remember most of them.', 'childhood|I argued my way out of every punishment as a kid; my mom said "fine, be a lawyer then."'] },
  'Mira Castellano': { hometown: 'Providence, Rhode Island', occupation: 'tattoo artist', family: 'an older brother who is her best friend; a complicated relationship with her dad', interests: ['crafts', 'singing', 'cards', 'storytelling'],
    whyWin: 'to buy the tattoo shop I work in before it closes',
    stories: ['family|My dad and I didn\'t speak for four years; we started talking again a month before I left.|3', 'career|I have tattooed a grandmother\'s first tattoo at age eighty-one and cried more than the client did.', 'embarrassing|I once misspelled "regret" in a tattoo. The client thought it was intentional and loved it.'] },
  'Brody Fisk': { hometown: 'a lake town in northern Minnesota', occupation: 'fishing guide', family: 'his dad and grandpa, both fishing guides; a golden retriever named Walleye', interests: ['storytelling', 'cooking', 'boardGames', 'wordGames'],
    whyWin: 'to buy my family\'s boat launch before a developer does',
    stories: ['childhood|I caught a forty-pound muskie at age nine and my grandpa still tells it like it was a whale.', 'hardship|My mom left when I was seven and I was raised by my dad and grandpa on the lake.|3', 'embarrassing|I fell out of my own boat in front of a client who was a pro bass fisherman.'] },
  'Tessa Novak': { hometown: 'Los Angeles, California', occupation: 'social media influencer', family: 'a mom who manages her accounts; a little brother who thinks she is cringe', interests: ['makeovers', 'dancing', 'sunbathing', 'workout'],
    whyWin: 'to prove I can do something real off camera — which is ironic, I know',
    stories: ['career|I have 900,000 followers and I used to check my phone in my sleep, until I got here.', 'insecurity|I read every mean comment and remember all of them.|3', 'dating|My last breakup happened over a public Instagram post I found out about from my own followers.|2'] },
  'Owen Mercer': { hometown: 'Las Vegas, Nevada', occupation: 'professional poker player', family: 'a single mom who was a casino dealer for twenty years', interests: ['cards', 'chess', 'pool', 'trivia'],
    whyWin: 'because a $500,000 pot is the best table I have ever sat at',
    stories: ['career|I once lost $80,000 in one hand and went to get pancakes afterward.', 'family|My mom dealt blackjack overnight for twenty years so I could go to a good school.|3', 'childhood|I learned to count cards at eleven by watching my mom practice at the kitchen table.'] },
};

const JOBS = ['teacher', 'nurse', 'lawyer', 'bartender', 'engineer', 'firefighter', 'coach', 'artist', 'student', 'chef', 'personal trainer', 'realtor', 'model', 'paramedic', 'accountant', 'dancer', 'musician', 'barista', 'farmer', 'pastor', 'police officer', 'mechanic', 'dentist', 'flight attendant', 'scientist', 'actor', 'actress', 'designer', 'stylist', 'server', 'sales'];
const TOWNS = ['Columbus, Ohio', 'Phoenix, Arizona', 'Denver, Colorado', 'Nashville, Tennessee', 'Charlotte, North Carolina', 'Boise, Idaho', 'Omaha, Nebraska', 'Pittsburgh, Pennsylvania', 'Portland, Oregon', 'Miami, Florida', 'Sacramento, California', 'Tulsa, Oklahoma', 'Richmond, Virginia', 'Madison, Wisconsin', 'Albuquerque, New Mexico', 'Long Island, New York'];
const TRAIT_INTERESTS = {
  competitive: ['workout', 'basketball', 'cards'], strategic: ['chess', 'cards', 'trivia'], superfan: ['trivia', 'wordGames'], funny: ['pranks', 'wordGames', 'storytelling'],
  friendly: ['cooking', 'boardGames', 'baking'], outgoing: ['dancing', 'singing', 'wordGames'], introverted: ['chess', 'crafts', 'napping'], shy: ['crafts', 'chess'],
  lazy: ['napping', 'sunbathing'], flirtatious: ['sunbathing', 'dancing', 'swimming'], charismatic: ['pool', 'cards', 'dancing'], emotional: ['singing', 'crafts'],
  loyal: ['cooking', 'boardGames'], confident: ['workout', 'pool'], deceptive: ['cards'], manipulative: ['cards', 'chess'],
};
const KEY_INTERESTS = { chess: 'chess', poker: 'cards', card: 'cards', cook: 'cooking', chef: 'cooking', bak: 'baking', gym: 'workout', athlete: 'workout', runner: 'workout', yoga: 'yoga', swim: 'swimming', sing: 'singing', music: 'singing', danc: 'dancing', art: 'crafts', draw: 'crafts', tattoo: 'crafts', basketball: 'basketball', trivia: 'trivia', game: 'boardGames', makeup: 'makeovers', hair: 'makeovers', pageant: 'makeovers', prank: 'pranks', comedian: 'storytelling' };
const GENERIC_STORIES = {
  childhood: ['I broke my arm jumping off a shed because my cousin said I could fly.', 'I had an imaginary friend until I was way too old to have an imaginary friend.', 'We had a family road trip where the car broke down in the middle of nowhere and we ate gas-station hot dogs for three days.', 'I got lost at Disney World and the staff found me eating a churro with a stranger\'s grandma.'],
  embarrassing: ['I waved back at someone who was waving at the person behind me. Then I followed them to try to make it less weird.', 'I called my teacher "mom" in front of the whole class. In high school.', 'I walked into a glass door on a first date. Full speed.', 'I sang the wrong lyrics at karaoke for an entire song with total confidence.'],
  dating: ['My last relationship ended over text. A long text. With paragraphs.', 'I went on a date where the guy brought his mom. Not as a joke.', 'I have been single for two years and I am weirdly proud of it.'],
  family: ['My family has a group chat that is ninety percent memes and ten percent arguments about the thermostat.', 'My dad still calls me by my childhood nickname in public on purpose.', 'My grandma is my best friend. We talk every Sunday.'],
  career: ['I hate my job. Love the people, hate the job.', 'I got promoted the same week I got cast and had to quit before I started.', 'My boss thinks I am at a wedding in Mexico.'],
  insecurity: ['I always feel like I am the one people forget to invite.', 'I worry people only like me because I am useful to them.', 'I am terrified of being seen as fake.'],
};

function hashStr(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

export function parseStories(list) {
  return (list || []).map((raw, i) => {
    if (typeof raw === 'object') return raw;
    const [topic, text, depth] = String(raw).includes('|') ? String(raw).split('|') : ['personal', String(raw), '2'];
    return { id: 's' + i, topic: topic.trim(), text: (text || '').trim(), depth: Number(depth || (topic === 'hardship' || topic === 'insecurity' ? 3 : 1)) };
  }).filter(x => x.text);
}

// Fill in anything the user hasn't supplied. Called once per houseguest when a season starts.
export function buildProfile(hg) {
  const base = DEFAULTS[hg.name] || {};
  const user = hg.profile || {};
  const rng = makeRng(hashStr(hg.name + '|' + hg.description));
  const desc = (hg.description || '').toLowerCase();
  let occupation = user.occupation || base.occupation;
  if (!occupation) occupation = JOBS.find(j => desc.includes(j)) || (hg.description ? hg.description.split(/[.,]/)[0].replace(/^(a|an)\s+/i, '').toLowerCase().slice(0, 40) : rng.pick(JOBS));
  let interests = (user.interests && user.interests.length ? user.interests : base.interests) || [];
  if (!interests.length) {
    const set = new Set();
    for (const [k, v] of Object.entries(KEY_INTERESTS)) if (desc.includes(k)) set.add(v);
    for (const t of hg.traits || []) for (const i of TRAIT_INTERESTS[t] || []) if (set.size < 4 && rng.chance(0.6)) set.add(i);
    while (set.size < 3) set.add(rng.pick(Object.keys(INTERESTS)));
    interests = [...set].slice(0, 4);
  }
  let stories = parseStories(user.stories && user.stories.length ? user.stories : base.stories);
  if (stories.length < 3) {
    const topics = rng.shuffle(Object.keys(GENERIC_STORIES)).slice(0, 4 - stories.length);
    for (const t of topics) stories.push({ id: 'g' + t, topic: t, text: rng.pick(GENERIC_STORIES[t]), depth: t === 'insecurity' ? 3 : t === 'dating' || t === 'family' ? 2 : 1, generic: true });
  }
  stories = stories.map((x, i) => ({ ...x, id: x.id || 's' + i }));
  return {
    hometown: user.hometown || base.hometown || rng.pick(TOWNS),
    occupation,
    family: user.family || base.family || rng.pick(['a big loud family back home', 'a mom and a younger brother', 'parents who have been married forty years', 'a best friend who is basically family', 'two older sisters who boss them around']),
    interests,
    whyWin: user.whyWin || base.whyWin || rng.pick(['to change my family\'s life', 'to prove I can do it', 'to pay off my debt and start over', 'because I have wanted this since I was a kid']),
    stories,
  };
}

export function editableProfile(hg) {
  const p = buildProfile(hg);
  return { ...p, stories: p.stories.filter(x => !x.generic).map(x => `${x.topic}|${x.text}|${x.depth}`) };
}

// "two younger sisters she basically raised" -> "my two younger sisters I basically raised"
export function myFamily(fam) {
  let f = String(fam || '').split(';')[0].trim();
  if (!f) return 'my family';
  f = f.replace(/\bher\b(?=\s+(every|to|at|on|in|a|and)\b|\s*$)/g, 'me').replace(/\bhim\b/g, 'me').replace(/\bthem\b/g, 'me')
    .replace(/\b(his|her|their)\b/g, 'my').replace(/\b(she|he|they) is\b/g, 'I am').replace(/\b(she|he|they)\b/g, 'I');
  if (/^(a|an) /i.test(f)) f = f.replace(/^(a|an) /i, 'my ');
  else if (!/^my\b/i.test(f)) f = 'my ' + f;
  return f;
}
