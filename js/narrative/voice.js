// Personality voices. The same intent is phrased differently by different houseguests:
// a blunt hothead, a hesitant introvert, an analytical superfan and a goofy class clown
// should never sound alike.

const REGISTERS = {
  blunt: { open: ['Look,', 'No, listen.', 'Straight up,', "I'm just gonna say it.", 'Be honest with me.', 'Real quick,'], close: ['Period.', "That's it.", 'End of story.', "I'm not playing."] },
  bubbly: { open: ['Oh my gosh,', 'Okay wait,', 'Literally,', 'Stop,', 'Okay so,', 'Wait wait wait,'], close: ['Like, seriously!', 'Right?!', "I'm obsessed.", 'Love that.'] },
  hesitant: { open: ['Um,', 'I mean...', "I don't know, but", "Maybe it's just me, but", 'So, uh,', 'I guess'], close: ['...if that makes sense.', '...I think.', '...or whatever.', "...I don't know."] },
  analytical: { open: ['Okay,', 'Honestly,', 'Fun fact:', 'Technically,', 'So,'], close: ['Statistically.', 'I looked it up once.', 'Just saying.'], gOpen: ["Here's the thing.", 'Think about it:', 'If you count the votes,', 'Realistically,', 'Logically,', 'Play it out:'], gClose: ["It's math.", "That's the play.", 'Numbers matter.', 'Long term, that wins.'] },
  warm: { open: ['Honey,', 'Listen to me,', 'Oh, hon,', 'You know what,', 'Sweetheart,', 'Come here,'], close: ['Okay?', 'You hear me?', 'I mean that.', "We'll be alright."] },
  cocky: { open: ['Come on.', "Let's be real,", 'Trust me,', 'Watch,', "Nobody's touching me,", 'Easy,'], close: ['Easy.', 'Trust.', 'Watch me.', "I'm built for this."] },
  goofy: { open: ['Okay okay okay,', 'Not gonna lie,', 'Plot twist:', 'Breaking news,', 'Fun fact,', 'Hear me out,'], close: ['Boom.', 'Write that down.', 'Ha!', "I'll be here all week."] },
  smooth: { open: ['Between you and me,', 'You know I got you,', 'Real talk,', "I'll be honest with you,", 'Just us,', 'Hey,'], close: ['You feel me?', "We're good.", 'Just us.', 'Keep that close.'] },
  dramatic: { open: ['I swear to God,', "I can't even—", 'Are you kidding me?', 'This is insane.', 'Honestly?', 'Oh, absolutely not,'], close: ["I'm DONE.", 'Like, what?!', 'Unbelievable.', "I can't."] },
  chill: { open: ['Eh,', 'Honestly,', 'I dunno,', "It's whatever, but", 'Yeah, so', 'Lowkey,'], close: ['Whatever.', "We'll see.", "It's cool.", 'Vibes.'] },
};

export function registerOf(hg) {
  const t = new Set(hg.traits);
  if (t.has('confrontational')) return 'blunt';
  if (t.has('emotional') && !t.has('strategic')) return 'dramatic';
  if (t.has('funny')) return 'goofy';
  if (t.has('shy') || (t.has('introverted') && !t.has('strategic'))) return 'hesitant';
  if (t.has('strategic') || t.has('superfan')) return 'analytical';
  if (t.has('charismatic') || t.has('deceptive') || t.has('flirtatious')) return 'smooth';
  if (t.has('confident') || t.has('competitive')) return 'cocky';
  if (t.has('outgoing')) return 'bubbly';
  if (t.has('lazy')) return 'chill';
  if (t.has('friendly') || t.has('loyal')) return 'warm';
  return 'chill';
}

function intensifier(hg, rng) {
  const p = hg.voice?.profanity ?? 30;
  if (p < 20) return rng.pick(['so', 'really', 'super', 'freaking']);
  if (p < 55) return rng.pick(['freaking', 'damn', 'so', 'flipping']);
  return rng.pick(['[bleep]ing', 'damn', '[bleep]ing', 'freaking']);
}

// Turn a core sentence into this houseguest's voice.
// opts.mood: 'angry' | 'sad' | 'happy' | 'whisper' | 'neutral'; opts.bare: no flourishes.
export function say(s, rng, id, text, opts = {}) {
  const hg = s.cast[id];
  const rname = registerOf(hg);
  const reg = REGISTERS[rname];
  let out = text.replace(/\{sw\}/g, () => intensifier(hg, rng));
  if (opts.bare) return out;
  const verb = (hg.voice?.verbosity ?? 50) / 100;
  const heated = opts.mood === 'angry' || opts.mood === 'sad';
  const fits = !heated || rname === 'blunt' || rname === 'dramatic';
  const opens = (opts.game && reg.gOpen) || reg.open, closes = (opts.game && reg.gClose) || reg.close;
  const words = out.split(/\s+/).length;
  if (fits && words >= 9 && !out.endsWith('?') && rng.chance(0.06 + verb * 0.08)) out = joinOpener(s, rng.pick(opens), out);
  if (fits && !heated && !opts.game && words >= 6 && rng.chance(0.03 + verb * 0.05)) out = out.replace(/[.!?]?$/, m => m || '.') + ' ' + rng.pick(closes);
  if (opts.mood === 'angry' && rng.chance(0.35)) out = out.replace(/([a-z]{4,})([.!?])$/i, (m, w, p) => w.toUpperCase() + '!');
  if (opts.mood === 'sad' && rng.chance(0.3)) out = out.replace(/[.!]$/, '...');
  const cps = hg.voice?.catchphrases || [];
  if (cps.length && rng.chance(0.07)) out += ' ' + rng.pick(cps);
  return out;
}

function joinOpener(s, opener, text) {
  if (/[.?!:\u2014]$/.test(opener)) return opener + ' ' + text;        // full sentence: keep capital
  const first = text.split(/[\s,.!?']/)[0];
  const names = new Set(Object.values(s.cast).map(h => h.nickname));
  const keep = first === 'I' || names.has(first) || /^[A-Z]{2,}/.test(first);
  return opener + ' ' + (keep ? text : text.charAt(0).toLowerCase() + text.slice(1));
}

export function fill(t, map) {
  return t.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}
