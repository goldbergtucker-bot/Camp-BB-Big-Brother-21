// Default placeholder cast: 16 original, fictional houseguests (no real people).
// Users replace names, portraits, stats and personalities in the Cast editor.
import { clamp } from '../core/util.js';
import { pronounDefaults } from '../core/pronouns.js';

const DEFAULTS = [
  ['Avery Lennox', 'F', 'Bubbly event planner who befriends everyone in the first hour. Emotional and loyal, wears her heart on her sleeve.', ['outgoing', 'friendly', 'emotional', 'loyal', 'playful']],
  ['Marcus Hale', 'M', 'Former college linebacker. Competitive comp beast with a temper when he feels disrespected.', ['competitive', 'confident', 'confrontational']],
  ['Priya Desai', 'F', 'Superfan and data analyst. Strategic, calculating, and a little paranoid.', ['strategic', 'superfan', 'paranoid', 'introverted']],
  ['Cole Brandt', 'M', 'Smooth-talking bartender. Charismatic, flirtatious, and happy to tell people what they want to hear.', ['charismatic', 'flirtatious', 'deceptive']],
  ['Delia Moreno', 'F', 'Retired schoolteacher, the mom of the house. Warm, honest, and stubborn.', ['friendly', 'trustworthy', 'loyal']],
  ['Trent Calloway', 'M', 'Crypto bro who thinks he is a mastermind. Manipulative and cocky.', ['manipulative', 'confident', 'strategic']],
  ['Simone Achebe', 'F', 'Nurse and marathon runner. Calm under pressure, very competitive in endurance comps.', ['competitive', 'trustworthy']],
  ['Jonah Park', 'M', 'Quiet software engineer who keeps to himself and watches everything.', ['introverted', 'strategic', 'awkward']],
  ['Kayla Briggs', 'F', 'Pageant queen with a sarcastic streak. Holds grudges and never forgets a slight.', ['vindictive', 'sarcastic', 'confrontational']],
  ['Luis Ortega', 'M', 'Goofy firefighter, class clown of the house. Loyal to a fault.', ['funny', 'loyal', 'friendly', 'outgoing']],
  ['Hannah Wilde', 'F', 'Yoga instructor, laid-back and chill. Prefers to float.', ['lazy', 'friendly']],
  ['Derek Okafor', 'M', 'Lawyer. Charming, strategic, and comfortable lying when it matters.', ['charismatic', 'strategic', 'deceptive']],
  ['Mira Castellano', 'F', 'Tattoo artist. Blunt, fiery, and fiercely loyal to the people she trusts.', ['confrontational', 'loyal', 'emotional']],
  ['Brody Fisk', 'M', 'Fishing guide from the lake country. Easygoing, honest, surprisingly good at puzzles.', ['trustworthy', 'friendly', 'introverted']],
  ['Tessa Novak', 'F', 'Social media influencer. Outgoing and flirty, anxious about how she is perceived.', ['outgoing', 'flirtatious', 'paranoid', 'passive-aggressive']],
  ['Owen Mercer', 'M', 'Poker player. Calculating, deceptive, and patient.', ['strategic', 'deceptive', 'manipulative']],
];

const COLORS = ['#4b6a88', '#7a4b4b', '#4b7a5c', '#6a5b8a', '#8a6f3d', '#3d7a7a', '#7a3d6a', '#5b6a3d'];

export function placeholderPortrait(name, index = 0) {
  const initials = name.split(/\s+/).map(p => p[0] || '').join('').slice(0, 2).toUpperCase();
  const bg = COLORS[index % COLORS.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
<rect width="240" height="240" fill="${bg}"/>
<circle cx="120" cy="95" r="48" fill="rgba(255,255,255,0.28)"/>
<path d="M36 240c6-58 44-88 84-88s78 30 84 88z" fill="rgba(255,255,255,0.28)"/>
<text x="120" y="226" font-family="Arial,Helvetica,sans-serif" font-size="34" font-weight="bold" fill="#fff" text-anchor="middle">${initials}</text>
</svg>`;
  return 'data:image/svg+xml;base64,' + (typeof btoa === 'function' ? btoa(svg) : Buffer.from(svg).toString('base64'));
}

export function defaultStats(seedFn) {
  const r = seedFn || (() => Math.random());
  const v = () => Math.round(clamp(35 + r() * 50, 0, 100));
  return {
    comp: { general: v(), skill: v(), physical: v(), endurance: v(), mental: v() },
    social: { social: v(), strategic: v(), likability: v(), loyalty: v(), deception: v(), temperament: v() },
  };
}

// Trait-flavoured but fixed default stats so the default cast is reproducible.
function statsFor(traits, i) {
  const base = (k) => 50 + ((i * 37 + k * 11) % 21) - 10;
  const comp = { general: base(1), skill: base(2), physical: base(3), endurance: base(4), mental: base(5) };
  const social = { social: base(6), strategic: base(7), likability: base(8), loyalty: base(9), deception: base(10), temperament: base(11) };
  const t = new Set(traits);
  if (t.has('competitive')) { comp.physical += 18; comp.endurance += 15; comp.general += 10; }
  if (t.has('strategic')) { social.strategic += 25; comp.mental += 10; }
  if (t.has('superfan')) { social.strategic += 10; comp.mental += 10; }
  if (t.has('friendly')) { social.likability += 18; social.social += 10; }
  if (t.has('outgoing')) social.social += 15;
  if (t.has('charismatic')) { social.social += 20; social.likability += 12; }
  if (t.has('loyal')) social.loyalty += 25;
  if (t.has('trustworthy')) { social.loyalty += 12; social.deception -= 20; }
  if (t.has('deceptive')) { social.deception += 25; social.loyalty -= 12; }
  if (t.has('manipulative')) { social.deception += 18; social.strategic += 8; }
  if (t.has('confrontational')) { social.temperament -= 25; social.likability -= 8; }
  if (t.has('emotional')) social.temperament -= 15;
  if (t.has('vindictive')) social.temperament -= 10;
  if (t.has('introverted') || t.has('shy')) social.social -= 15;
  if (t.has('lazy')) { comp.endurance -= 10; comp.physical -= 8; }
  for (const o of [comp, social]) for (const k in o) o[k] = Math.round(clamp(o[k], 5, 98));
  return { comp, social };
}

export function makeHouseguest(name, gender, description, traits, i) {
  const { comp, social } = statsFor(traits, i);
  return {
    id: 'hg' + (i + 1) + '_' + name.split(' ')[0].toLowerCase().replace(/[^a-z]/g, ''),
    name, nickname: name.split(' ')[0], gender, pronouns: pronounDefaults(gender), description, traits,
    portrait: placeholderPortrait(name, i), portraitIsPlaceholder: true,
    comp, social,
    voice: { catchphrases: [], profanity: 30, verbosity: 50, humor: traits.includes('funny') ? 80 : 40 },
  };
}

// Each default houseguest's game priority and romantic preferences (who they're attracted to,
// and how open they are to a showmance in the game). All editable in the Cast editor.
const PREFS = {
  'Avery Lennox': ['loyalty', ['M'], 70],
  'Marcus Hale': ['compThreats', ['F'], 50],
  'Priya Desai': ['shields', ['M'], 15],
  'Cole Brandt': ['partner', ['F'], 90],
  'Delia Moreno': ['loyalty', ['M'], 0],
  'Trent Calloway': ['control', ['F'], 40],
  'Simone Achebe': ['compThreats', ['F'], 35],
  'Jonah Park': ['jury', ['M'], 45],
  'Kayla Briggs': ['grudges', ['M'], 35],
  'Luis Ortega': ['loyalty', ['F'], 55],
  'Hannah Wilde': ['selfPreservation', ['M', 'F'], 60],
  'Derek Okafor': ['control', ['F'], 25],
  'Mira Castellano': ['grudges', ['F', 'M'], 50],
  'Brody Fisk': ['jury', ['F'], 40],
  'Tessa Novak': ['selfPreservation', ['M'], 80],
  'Owen Mercer': ['shields', ['F'], 20],
};

export function defaultCast() {
  return DEFAULTS.map(([n, g, d, t], i) => {
    const h = makeHouseguest(n, g, d, t, i);
    const p = PREFS[n];
    if (p) { h.priority = p[0]; h.romance = { attractedTo: p[1], openness: p[2] }; }
    return h;
  });
}
