// Stock expressions that must never be generated — in any variant. Checked during generation by
// the dialogue registry (registry.js), not after the fact.
//
// Each entry is a pattern over normalized text (lower case, no punctuation, names replaced by
// "xname", numbers by "n"). The two expressions reported by the user are first; the rest were
// found by scanning complete generated seasons for the most-recycled expressions
// (tools/mine-repetition.mjs) and cover their obvious variants, not just the exact wording.
export const BLACKLIST = [
  // Reported directly.
  { id: 'lift-a-finger', re: /\b(lift|raise) a finger\b/, note: '"Not one of them would lift a finger for me" and variants' },
  { id: 'nobody-has-my-back', re: /\b(nobody|no one|not one of them|none of them|not a single (person|one)|not anyone)\b.{0,30}\b(have|has|had|got|ever have) my back\b/, note: '"Nobody has my back" family' },
  { id: 'anyone-help-me', re: /\b(dont think|doubt) (anyone|anybody)\b.{0,25}\b(help|save|fight for) me\b/, note: '"I don\'t think anyone would help me" family' },
  { id: 'close-since-day', re: /\b(close|tight|attached|inseparable|friends|thick)\b.{0,12}\bsince (day n|day one|the first day|week one)\b/, note: '"Close since Day 1" and variants' },
  { id: 'since-day-one-generic', re: /\b(been|were) (together|close|friends) (since|from) (day n|day one|the start)\b/, note: 'relationship-since-day stock phrase' },
  // Found by mining generated seasons (most-recycled stock expressions).
  { id: 'not-on-that-list', re: /\b(im|i am) not on that list\b/, note: 'stock social-threat tag' },
  { id: 'go-to-war-for', re: /\bgo to war for\b/, note: 'stock loyalty phrase' },
  { id: 'eating-at-me', re: /\b(its|it has|its been) been eating (at|away at) me\b/, note: 'stock frustration opener' },
  { id: 'keeps-me-up', re: /\bit keeps me up\b/, note: 'stock worry tag' },
  { id: 'i-can-take-a-hint', re: /\bi can take a hint\b/, note: 'stock rejection tag' },
  { id: 'love-that-for-me', re: /\blove that for me\b/, note: 'stock sarcasm tag' },
  { id: 'cool-cool-cool', re: /\bcool cool cool\b/, note: 'stock sarcasm tag' },
  { id: 'it-is-what-it-is', re: /\bit is what it is\b/, note: 'stock shrug' },
  { id: 'whatever-happens-happens', re: /\bwhatever happens happens\b/, note: 'stock shrug' },
  { id: 'thats-my-ted-talk', re: /\bthats my ted talk\b/, note: 'stock joke tag' },
  { id: 'bank-on-it', re: /\bbank on it\b/, note: 'stock confidence tag' },
  { id: 'file-that-away', re: /\bfile that away\b/, note: 'stock tag' },
  { id: 'not-the-x-i-know', re: /\bthats not the xname i know\b/, note: 'stock defense' },
  { id: 'that-doesnt-change-my-game', re: /\b(it )?(doesnt|wont) change (my|anything about my) game\b/, note: 'stock diary conclusion' },
  { id: 'i-feel-like-i-know', re: /\bi feel like i (really )?know xname now\b/, note: 'reported generic diary line' },
  { id: 'opened-up-to-me', re: /\bxname opened up to me\b/, note: 'reported generic diary line' },
  { id: 'too-many-people', re: /\bclose with (literally )?(too many people|everybody|everyone)\b/, note: 'reported generic target reason' },
  { id: 'cant-stand', re: /\bi (just )?(cant|cannot) stand xname\b/, note: 'reported generic target reason' },
  { id: 'best-for-my-game', re: /\b(what|whats) (is )?best for my game\b/, note: 'reported generic nomination reason' },
  { id: 'nothing-personal', re: /\bits (nothing|not) personal\b/, note: 'stock nomination line' },
  { id: 'days-feel-like-weeks', re: /\bdays (in here )?feel like weeks\b/, note: 'stock diary filler' },
];

// Patterns over the synonym-collapsed form (registry.js canonical()): "nobody / no one / not a
// single person" -> noone, "help me / stick up for me / have my back / fight for me" -> supportme.
// This catches the reported complaint however it is reworded.
export const BLACKLIST_CANON = [
  { id: 'nobody-would-help-me', re: /\bnoone\b.{0,40}\b(would|will|is going to|gonna|wants to|is gonna|ever)\b.{0,15}\bsupportme\b(?! with)/, note: '"Not one of them would lift a finger for me" reworded with synonyms' },
  { id: 'close-since-start', re: /\bclose\b.{0,15}\bsincestart\b/, note: '"Close since Day 1" reworded with synonyms' },
];

export function blacklistHit(norm, canon) {
  for (const b of BLACKLIST) if (b.re.test(norm)) return b.id;
  if (canon) for (const b of BLACKLIST_CANON) if (b.re.test(canon)) return b.id;
  return null;
}

// Show-format sentences. Big Brother's ceremonies use fixed official wording every week, so
// these sentences are not counted as recycled dialogue (documented exception). Only the formula
// sentence itself is exempt; anything a houseguest adds around it is checked normally.
export const FORMAT = [
  /^i vote to evict xname$/,
  /^this is the nomination ceremony$/,
  /^it is my responsibility as head of household to nominate (one|two|three) houseguests? for eviction$/,
  /^i have nominated you xname and you xname$/,
  /^i have (decided|chosen) (not )?to use the (golden )?power of veto( on xname)?$/,
  /^this is the (power of )?veto (meeting|ceremony)$/,
  /^xname i am naming you as the replacement nominee$/,
  /^i nominate xname$/,
  /^xname (i am|im) naming you as the replacement nominee$/,
  /^xname youre the replacement nominee$/,
  /^i vote for xname( to win( big brother)?)?$/,
  /^i have won the power of veto$/,
  /^ill give the nominees a chance to plead their case$/,
];
export function isFormat(norm) { return FORMAT.some(re => re.test(norm)); }
