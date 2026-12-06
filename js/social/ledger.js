// Story ledger: which conversations have already happened, so the house moves on instead of
// re-running them. Keys are situations, not wording — "Kayla and Luis agree to target Owen",
// "Derek campaigns to Priya", "Mira flirts with Cole" — so a conversation can't come back just
// because it was phrased differently. Ongoing storylines still continue: a pair can talk again
// once something new is on the table (a different target, a new day of the week, a new fact).
export function seen(s, key, day, gap) {
  const d = (s.ledger ||= {})[key];
  return d !== undefined && day - d < gap;
}
export function note(s, key, day) { (s.ledger ||= {})[key] = day; }
export const pairKey = (a, b) => [a, b].sort().join('|');
export function pruneLedger(s, day) { for (const [k, d] of Object.entries(s.ledger || {})) if (day - d > 30) delete s.ledger[k]; }
