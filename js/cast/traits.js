// Personality traits, description parsing, and the decision parameters derived from them.
import { clamp } from '../core/util.js';

export const TRAITS = [
  'confident', 'shy', 'outgoing', 'competitive', 'manipulative', 'loyal', 'confrontational', 'strategic',
  'emotional', 'paranoid', 'friendly', 'introverted', 'charismatic', 'vindictive', 'trustworthy', 'deceptive',
  'funny', 'flirtatious', 'lazy', 'superfan', 'sarcastic', 'awkward', 'passive-aggressive', 'playful',
];

// Keyword hints used to suggest traits from a free-text description.
const HINTS = {
  confident: ['confident', 'cocky', 'self-assured', 'bold', 'arrogant', 'swagger'],
  shy: ['shy', 'quiet', 'timid', 'reserved', 'awkward'],
  outgoing: ['outgoing', 'loud', 'bubbly', 'life of the party', 'extrovert', 'social butterfly', 'energetic'],
  competitive: ['competitive', 'athlete', 'win at all costs', 'comp beast', 'driven', 'hates losing'],
  manipulative: ['manipulat', 'puppet', 'mastermind', 'schemer', 'scheming', 'cunning'],
  loyal: ['loyal', 'ride or die', 'ride-or-die', 'dependable', 'devoted'],
  confrontational: ['confrontational', 'hothead', 'hot-headed', 'hot head', 'aggressive', 'fiery', 'combative', 'blunt', 'temper'],
  strategic: ['strateg', 'calculat', 'chess', 'analytical', 'superfan', 'planner', 'smart player'],
  emotional: ['emotional', 'sensitive', 'cries', 'crier', 'wears heart', 'dramatic'],
  paranoid: ['paranoid', 'suspicious', 'anxious', 'overthink', 'worrier'],
  friendly: ['friendly', 'sweet', 'kind', 'warm', 'nice', 'caring', 'mom of the house', 'dad of the house'],
  introverted: ['introvert', 'keeps to', 'loner', 'private'],
  charismatic: ['charismatic', 'charming', 'magnetic', 'smooth talker', 'likable', 'likeable'],
  vindictive: ['vindictive', 'grudge', 'revenge', 'petty', 'bitter'],
  trustworthy: ['trustworthy', 'honest', 'man of his word', 'woman of her word', 'integrity', 'genuine'],
  deceptive: ['deceptive', 'liar', 'lies', 'two-faced', 'snake', 'sneaky', 'shady'],
  funny: ['funny', 'comedian', 'jokes', 'goofy', 'class clown', 'hilarious', 'sarcastic'],
  flirtatious: ['flirt', 'showmance', 'romantic', 'player', 'ladies man', 'lady killer'],
  lazy: ['lazy', 'laid back', 'laid-back', 'floater', 'sleeps all day', 'chill'],
  superfan: ['superfan', 'super fan', 'big brother fan', 'watched every season'],
  sarcastic: ['sarcastic', 'sarcasm', 'dry humor', 'deadpan', 'snarky'],
  awkward: ['awkward', 'nerdy', 'socially awkward', 'dork'],
  'passive-aggressive': ['passive aggressive', 'passive-aggressive', 'shady comments', 'backhanded'],
  playful: ['playful', 'goofball', 'silly', 'kid at heart', 'bubbly'],
};

export function suggestTraits(description) {
  const d = (description || '').toLowerCase();
  return TRAITS.filter(t => (HINTS[t] || []).some(k => d.includes(k)));
}

const has = (hg, t) => (hg.traits || []).includes(t);

// Derived decision weights. Each houseguest's traits and social stats bend the
// same decision model in different directions, so they do not all play alike.
export function mindParams(hg) {
  const s = hg.social;
  const p = {};
  p.wPersonal = 0.35 + (has(hg, 'emotional') ? 0.2 : 0) + (has(hg, 'vindictive') ? 0.2 : 0) - s.strategic / 500;
  p.wThreat = 0.15 + s.strategic / 160 + (has(hg, 'strategic') ? 0.15 : 0) + (has(hg, 'superfan') ? 0.1 : 0);
  p.wGrudge = 0.25 + (has(hg, 'vindictive') ? 0.45 : 0) + (100 - s.temperament) / 350 + (has(hg, 'emotional') ? 0.1 : 0);
  p.wDanger = 0.25 + (has(hg, 'paranoid') ? 0.25 : 0) + s.strategic / 400;
  p.loyalty = clamp(s.loyalty / 100 + (has(hg, 'loyal') ? 0.2 : 0) + (has(hg, 'trustworthy') ? 0.1 : 0) - (has(hg, 'deceptive') ? 0.12 : 0) - (has(hg, 'manipulative') ? 0.08 : 0), 0.05, 1.2);
  p.conformity = clamp(0.35 + ((has(hg, 'shy') || has(hg, 'introverted')) ? 0.15 : 0) - (has(hg, 'confident') ? 0.1 : 0) - (has(hg, 'confrontational') ? 0.1 : 0) - s.strategic / 500, 0.05, 0.8);
  p.noise = clamp(0.24 - s.strategic / 600, 0.06, 0.26); // perception noise
  p.drive = clamp(0.5 + (has(hg, 'competitive') ? 0.25 : 0) + (has(hg, 'confident') ? 0.1 : 0) - (has(hg, 'lazy') ? 0.25 : 0), 0.1, 1); // how badly they want to win comps
  p.boldness = clamp(0.4 + (has(hg, 'confident') ? 0.2 : 0) + (has(hg, 'confrontational') ? 0.15 : 0) + (has(hg, 'manipulative') ? 0.1 : 0) - (has(hg, 'shy') ? 0.2 : 0) + s.strategic / 400, 0.05, 1);
  p.bitterness = clamp(0.3 + (has(hg, 'vindictive') ? 0.35 : 0) + (has(hg, 'emotional') ? 0.15 : 0) - s.temperament / 400, 0.05, 1);
  return p;
}
