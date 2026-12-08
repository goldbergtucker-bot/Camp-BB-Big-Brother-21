// One canonical pronoun source for every simulator subsystem.
const SETS = {
  he: { subject: 'he', object: 'him', determiner: 'his', possessive: 'his', reflexive: 'himself' },
  she: { subject: 'she', object: 'her', determiner: 'her', possessive: 'hers', reflexive: 'herself' },
  they: { subject: 'they', object: 'them', determiner: 'their', possessive: 'theirs', reflexive: 'themselves' },
};
const DEFAULT_SET = { M: 'he', F: 'she', NB: 'they' };
export function pronounsOf(houseguest = {}) {
  const key = houseguest.pronouns?.set || DEFAULT_SET[houseguest.gender] || 'they';
  const base = SETS[key] || SETS[DEFAULT_SET[houseguest.gender] || 'they'];
  const custom = houseguest.pronouns || {};
  return {
    set: key,
    subject: custom.subject || base.subject,
    object: custom.object || base.object,
    determiner: custom.determiner || base.determiner,
    possessive: custom.possessive || base.possessive,
    reflexive: custom.reflexive || base.reflexive,
  };
}
export function pronounDefaults(gender) {
  const set = DEFAULT_SET[gender] || 'they';
  return { set, ...SETS[set] };
}
export function pronounForms(houseguest = {}) {
  const p = pronounsOf(houseguest);
  return [p.object, p.determiner, p.subject];
}
