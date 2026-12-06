// Big Brother 21 (US, 2019) — "Camp BB" season configuration.
// The engine reads this file; BB21 rules live here as data rather than scattered through the code.
// Competition names follow the 2019 season. Weights use the five competition stats
// (plus 'social' for the jury-reading Final HOH part). General is kept small.

export const BB21_COMPETITIONS = {
  hit_the_road: {
    name: 'Hit the Road', aka: 'The Search for Camp B.B.', kind: 'banishment', format: 'race',
    description: 'The four banished campers are dropped in a pitch-black forest and must find their way back to Camp BB, ignoring decoy camps like "Camp Bee Bee" and "Camp B-Ball" along the trail. The first three to make it back re-enter the game; the last camper out of the woods leaves the house.',
    weights: { physical: 0.35, endurance: 0.25, mental: 0.25, general: 0.15 }, metric: { unit: 'min', base: 42, spread: 0.22, lowerBetter: true },
  },
  color_wars: {
    name: 'Color Wars', kind: 'hoh', format: 'pairs-endurance',
    description: 'Campers compete in pairs picked by the Camp Director, hanging onto a log suspended high above camp. If either partner falls, the pair is out. The last pair standing decides which of them becomes the first Head of Household.',
    weights: { endurance: 0.65, physical: 0.15, skill: 0.1, general: 0.1 },
  },
  this_stinks: {
    name: 'Nightmare Comp: This Stinks', kind: 'whacktivity', power: 'nightmare', format: 'score',
    description: 'Whacktivity. Players dig through rows of trash cans to sniff out and match pairs of disgusting smells. Fastest time wins the Nightmare Power — awarded in secret.',
    weights: { mental: 0.5, skill: 0.25, endurance: 0.15, general: 0.1 }, metric: { unit: 'sec', base: 420, spread: 0.25, lowerBetter: true },
  },
  food_fight: {
    name: 'Food Fight', kind: 'pov', format: 'score',
    description: 'Food rains down from the mess hall rafters and players must catch it on their trays. Each item is worth points; the highest total wins the Golden Power of Veto.',
    weights: { skill: 0.45, physical: 0.3, endurance: 0.1, general: 0.15 }, metric: { unit: 'pts', base: 60, spread: 0.3, lowerBetter: false },
  },
  fireworks_quiztacular: {
    name: 'BB Fireworks Quiztacular', kind: 'hoh', format: 'trivia', questionSource: 'season',
    description: 'A last-camper-standing true/false quiz about the first weeks in the house. Answer wrong and your fireworks fizzle out — you are eliminated.',
    weights: { mental: 0.85, general: 0.15 },
  },
  for_goodness_snakes: {
    name: 'Chaos Comp: For Goodness Snakes', kind: 'whacktivity', power: 'chaos', format: 'score',
    description: 'Whacktivity. In a room crawling with snakes, players must find and match identical snake patterns. Fastest time wins the Chaos Power — awarded in secret.',
    weights: { mental: 0.55, skill: 0.2, endurance: 0.15, general: 0.1 }, metric: { unit: 'sec', base: 380, spread: 0.25, lowerBetter: true },
  },
  froggy_style: {
    name: 'Froggy Style', kind: 'pov', format: 'score',
    description: 'Players race to stack slippery plastic frogs into a tower while a dripping water timer counts down. The tallest stack — or fastest finish — takes the Golden Power of Veto.',
    weights: { skill: 0.55, mental: 0.15, physical: 0.15, general: 0.15 }, metric: { unit: 'sec', base: 300, spread: 0.25, lowerBetter: true },
  },
  power_shot: {
    name: 'Power Shot', kind: 'hoh', format: 'score',
    description: 'Archery at camp: players launch arrows at a giant target. Highest score becomes Head of Household.',
    weights: { skill: 0.75, physical: 0.1, general: 0.15 }, metric: { unit: 'pts', base: 55, spread: 0.3, lowerBetter: false },
  },
  madagascar_mayhem: {
    name: 'Panic Comp: Madagascar Mayhem', kind: 'whacktivity', power: 'panic', format: 'score',
    description: 'Whacktivity. Rebus puzzle pieces are buried in bins full of hissing cockroaches. Players dig them out and solve the puzzle. Fastest solve wins the Panic Power — awarded in secret.',
    weights: { mental: 0.6, endurance: 0.2, skill: 0.1, general: 0.1 }, metric: { unit: 'sec', base: 520, spread: 0.25, lowerBetter: true },
  },
  haunting_kaitlyn: {
    name: 'The Haunting of Kaitlyn Herman', kind: 'pov', format: 'score',
    description: 'A ghost-story Veto: players search a haunted campsite for body-part pieces and assemble the full puzzle. Fastest time wins the Golden Power of Veto.',
    weights: { mental: 0.5, skill: 0.3, physical: 0.1, general: 0.1 }, metric: { unit: 'sec', base: 480, spread: 0.25, lowerBetter: true },
  },
  path_to_redemption: {
    name: 'Path to Redemption', kind: 'comeback', format: 'race',
    description: 'Camp Comeback return competition. The four Camp Comeback players roll balls down a tilting platform into a small receptacle. The first to sink six balls within three minutes returns to the game; the other three are out for good.',
    weights: { skill: 0.7, mental: 0.1, general: 0.2 }, metric: { unit: 'sec', base: 150, spread: 0.3, lowerBetter: true },
  },
  patch_perfect: {
    name: 'Patch Perfect', kind: 'hoh', format: 'trivia', questionSource: 'season',
    description: 'Buzz-in trivia about merit patches earned for things that happened in the house. Answer right and you knock a camper out; the last camper standing earns the HOH patch.',
    weights: { mental: 0.7, skill: 0.1, general: 0.2 },
  },
  take_it_off: {
    name: 'Take It Off', kind: 'pov', format: 'endurance',
    description: 'Players hold a button on a jet ski while being doused with water and forced to strip off layers of clothing. Let go and you are out. Last one holding wins the Golden Power of Veto.',
    weights: { endurance: 0.7, physical: 0.1, mental: 0.1, general: 0.1 },
  },
  pose_in_ivy: {
    name: 'Pose in Ivy', kind: 'hoh', format: 'endurance',
    description: 'Players hang onto ropes over a giant vine-covered set while being sprayed. The last camper hanging becomes Head of Household.',
    weights: { endurance: 0.75, physical: 0.15, general: 0.1 },
  },
  counting_sheep: {
    name: 'Counting Sheep on BB Farm', kind: 'pov', format: 'score',
    description: 'Players herd numbered sheep into their pen to hit an exact target sum. Closest and fastest wins the Golden Power of Veto.',
    weights: { mental: 0.45, physical: 0.3, skill: 0.15, general: 0.1 }, metric: { unit: 'sec', base: 360, spread: 0.25, lowerBetter: true },
  },
  camp_expo: {
    name: 'Camp Expo', kind: 'hoh', format: 'trivia', questionSource: 'memory',
    description: 'Players study a camp exhibition hall, then answer true/false questions about what they saw. One wrong answer and you are out. Last camper standing is Head of Household.',
    weights: { mental: 0.85, general: 0.15 },
  },
  tossed_in_space: {
    name: 'Tossed in Space', kind: 'pov', format: 'score',
    description: 'Players catapult objects at a space-themed target board to claim prizes — or the Golden Power of Veto.',
    weights: { skill: 0.6, physical: 0.15, mental: 0.1, general: 0.15 }, metric: { unit: 'pts', base: 40, spread: 0.35, lowerBetter: false },
  },
  time_me_a_river: {
    name: 'Time Me a River', kind: 'hoh', format: 'score',
    description: 'Players paddle a canoe across the river and try to stop as close to exactly nine seconds as possible — without a clock. Closest time wins Head of Household.',
    weights: { mental: 0.4, skill: 0.4, general: 0.2 }, metric: { unit: 'sec off', base: 1.6, spread: 0.6, lowerBetter: true, decimals: 2 },
  },
  eggscape_coop: {
    name: 'Eggscape the Coop', kind: 'fieldtrip', format: 'score',
    description: "America's Field Trip. The three players America chose must pass eggs through a chicken-wire maze. First place wins immunity, second place takes a punishment, and last place becomes the third nominee.",
    weights: { skill: 0.45, physical: 0.35, endurance: 0.1, general: 0.1 }, metric: { unit: 'eggs', base: 20, spread: 0.3, lowerBetter: false },
  },
  otev_pigeon: {
    name: 'OTEV the Paranoid Pigeon', kind: 'pov', format: 'score',
    description: 'OTEV returns as a paranoid pigeon. Players climb a slippery slide to retrieve items that spell out competition names in the right order. Fastest wins the Golden Power of Veto.',
    weights: { physical: 0.4, mental: 0.3, skill: 0.2, general: 0.1 }, metric: { unit: 'sec', base: 600, spread: 0.25, lowerBetter: true },
  },
  aug_toberfest: {
    name: 'Aug-toberfest', kind: 'hoh', format: 'score',
    description: 'Players slide "beer" balls down a long table, trying to land them in steins without spilling. Most balls in wins Head of Household.',
    weights: { skill: 0.65, physical: 0.2, general: 0.15 }, metric: { unit: 'pts', base: 25, spread: 0.35, lowerBetter: false },
  },
  coral_grief: {
    name: 'Coral Grief', kind: 'pov', format: 'score',
    description: 'Players balance sea creatures on a moving coral structure. Drop one and you start over. Fastest to finish wins the Golden Power of Veto.',
    weights: { skill: 0.55, endurance: 0.3, general: 0.15 }, metric: { unit: 'sec', base: 540, spread: 0.25, lowerBetter: true },
  },
  prank_shot: {
    name: 'Prank Shot', kind: 'hoh', format: 'score',
    description: 'Players roll a ball along a narrowing plank to land it in the highest-scoring zone without it falling off. Highest score wins Head of Household.',
    weights: { skill: 0.75, mental: 0.1, general: 0.15 }, metric: { unit: 'pts', base: 60, spread: 0.35, lowerBetter: false },
  },
  free_the_zing: {
    name: 'Free the Zing', kind: 'pov', format: 'score',
    description: 'Zingbot is trapped behind cameras. Players knock them out one at a time to free him. Fastest time wins the Golden Power of Veto.',
    weights: { skill: 0.45, physical: 0.35, general: 0.2 }, metric: { unit: 'sec', base: 300, spread: 0.25, lowerBetter: true },
  },
  hold_on_fright: {
    name: 'Hold on Fright', kind: 'hoh', format: 'endurance',
    description: 'Players cling to a haunted-campground wall while being hit with scares, wind and slime. The last camper on the wall is Head of Household.',
    weights: { endurance: 0.7, physical: 0.2, general: 0.1 },
  },
  hide_go_veto: {
    name: 'Hide and Go Veto', kind: 'pov', format: 'score',
    description: 'Players take turns hiding life preservers around the backyard while the others search. Hide well and seek fast to win the Golden Power of Veto.',
    weights: { mental: 0.5, skill: 0.2, physical: 0.2, general: 0.1 }, metric: { unit: 'pts', base: 6, spread: 0.4, lowerBetter: false },
  },
  on_thin_ice: {
    name: 'On Thin Ice', kind: 'hoh', format: 'score',
    description: 'Double eviction. Players assemble an ice rink from puzzle pieces, then shoot a puck into the goal. Fastest finish wins Head of Household.',
    weights: { mental: 0.45, skill: 0.35, physical: 0.1, general: 0.1 }, metric: { unit: 'sec', base: 240, spread: 0.25, lowerBetter: true },
  },
  what_the_bleep: {
    name: 'What the Bleep?', kind: 'pov', format: 'trivia', questionSource: 'season',
    description: 'Double eviction. Players are quizzed on things that happened in the house this summer. One wrong answer and you are out. Last one standing wins the Golden Power of Veto.',
    weights: { mental: 0.8, general: 0.2 },
  },
  bbflix_chill: {
    name: 'BBFlix & Chill', kind: 'hoh', format: 'trivia', questionSource: 'season',
    description: 'Fake movie titles hint at moments from the season. Players must deduce which houseguest or event each "movie" is about. Most correct wins Head of Household.',
    weights: { mental: 0.8, general: 0.2 }, scored: true,
  },
  bb_comics: {
    name: 'BB Comics', kind: 'pov', format: 'trivia', questionSource: 'season',
    description: 'Players ride a zip line past comic panels of moments from the season, then answer questions about what they saw. Most correct and fastest wins the Golden Power of Veto.',
    weights: { mental: 0.6, physical: 0.2, skill: 0.1, general: 0.1 }, scored: true,
  },
  crash_and_turn: {
    name: 'Crash and Turn', kind: 'hoh', format: 'endurance', allowDeals: true,
    description: 'Players stand on a slowly spinning pedestal while dodging obstacles. Fall off and you are out. The last camper standing is Head of Household.',
    weights: { endurance: 0.7, skill: 0.2, general: 0.1 },
  },
  change_of_scenery: {
    name: 'Change of Scenery', kind: 'luxury', format: 'score',
    description: 'Luxury competition. Players must spot every item in the house that has been changed. Most correct wins $10,000.',
    weights: { mental: 0.8, general: 0.2 }, metric: { unit: 'correct', base: 12, spread: 0.3, lowerBetter: false },
  },
  win_and_youre_in: {
    name: "Win and You're In", kind: 'pov', format: 'trivia', questionSource: 'season',
    description: 'The final Veto. Players match statements and moments to the houseguests they belong to. Most correct wins the last Golden Power of Veto and a guaranteed seat in the Final Three.',
    weights: { mental: 0.7, general: 0.3 }, scored: true,
  },
  raiders_relics: {
    name: 'Raiders of the BB Relics', kind: 'finalhoh', format: 'score',
    description: 'Final HOH, Part 1. An obstacle course, a 3D puzzle, and 25 coins to move — all against the clock. The winner advances straight to Part 3.',
    weights: { physical: 0.3, skill: 0.3, mental: 0.25, endurance: 0.1, general: 0.05 }, metric: { unit: 'sec', base: 1500, spread: 0.25, lowerBetter: true },
  },
  foggy_memory: {
    name: 'Foggy Memory', kind: 'finalhoh', format: 'trivia', questionSource: 'season', scored: true,
    description: 'Final HOH, Part 2. The two Part 1 losers face off: match photos of events to the day they happened and place them on a fogged-up wall. The winner advances to Part 3.',
    weights: { mental: 0.85, general: 0.15 },
  },
  jury_is_out: {
    name: 'The Jury Is Out', kind: 'finalhoh', format: 'trivia', questionSource: 'jury', scored: true,
    description: 'Final HOH, Part 3. Jurors record statements about the season; players must spot which statement is false. The winner is the final Head of Household and casts the sole vote to evict.',
    weights: { mental: 0.5, social: 0.3, general: 0.2 },
  },
};

const W = (n, label, startDay, endDay, steps, comps, extra = {}) => ({ n, label, startDay, endDay, steps, comps, ...extra });
const STD = ['houseStatus', 'hoh', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'];

export const BB21 = {
  id: 'bb21',
  name: 'Big Brother 21',
  theme: 'Camp BB',
  year: 2019,
  castSize: 16,
  finalists: 2,
  jurySize: 9,
  totalDays: 99,
  vetoPlayers: 6,
  competitions: BB21_COMPETITIONS,
  powers: {
    campDirector: { immuneWeeks: [1], banishCount: 4 },
    nightmare: { lastNominationCeremony: 6 },     // usable after any of the first six nomination ceremonies
    chaos: { expiresAtActive: 6 },               // one forced redraw, valid until six houseguests remain
    panic: { ceremonies: 4 },                    // usable at the next four Veto ceremonies after it is won
  },
  whacktivity: { categories: ['nightmare', 'chaos', 'panic'], perCategory: 5, comps: { nightmare: 'this_stinks', chaos: 'for_goodness_snakes', panic: 'madagascar_mayhem' } },
  comeback: { size: 4, comp: 'path_to_redemption' },
  haveNots: { weeks: [4, 5], min: 3, max: 4 },
  weeks: [
    W(1, 'Week 1', 1, 15, ['houseStatus', 'campDirectorVote', 'banishSelect', 'hitTheRoad', 'hoh', 'whacktivitySignup', 'nominations', 'whacktivity:nightmare', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { banishment: 'hit_the_road', hoh: 'color_wars', pov: 'food_fight' }),
    W(2, 'Week 2', 15, 23, ['houseStatus', 'hoh', 'nominations', 'whacktivity:chaos', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'fireworks_quiztacular', pov: 'froggy_style' }),
    W(3, 'Week 3', 23, 30, ['houseStatus', 'hoh', 'nominations', 'whacktivity:panic', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction', 'campComeback'],
      { hoh: 'power_shot', pov: 'haunting_kaitlyn' }),
    W(4, 'Week 4', 30, 37, ['houseStatus', 'hoh', 'haveNots', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'patch_perfect', pov: 'take_it_off' }),
    W(5, 'Week 5', 37, 44, ['houseStatus', 'hoh', 'haveNots', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'pose_in_ivy', pov: 'counting_sheep' }),
    W(6, 'Week 6', 44, 51, STD, { hoh: 'camp_expo', pov: 'tossed_in_space' }),
    W(7, 'Week 7', 51, 58, ['houseStatus', 'hoh', 'fieldTrip', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'time_me_a_river', pov: 'otev_pigeon', fieldTrip: 'eggscape_coop' }),
    W(8, 'Week 8', 58, 65, STD, { hoh: 'aug_toberfest', pov: 'coral_grief' }),
    W(9, 'Week 9', 65, 72, ['houseStatus', 'hoh', 'prankster', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'prank_shot', pov: 'free_the_zing' }, { prankWeek: true }),
    W(10, 'Week 10', 72, 79, STD, { hoh: 'hold_on_fright', pov: 'hide_go_veto' }),
    W(11, 'Double Eviction', 79, 79, ['houseStatus', 'hoh', 'nominations', 'vetoSelections', 'pov', 'vetoCeremony', 'evictionVoting', 'eviction'],
      { hoh: 'on_thin_ice', pov: 'what_the_bleep' }, { doubleEviction: true }),
    W(12, 'Week 11', 79, 86, STD, { hoh: 'bbflix_chill', pov: 'bb_comics' }),
    W(13, 'Week 12', 86, 93, ['houseStatus', 'hoh', 'nominations', 'luxury', 'vetoSelections', 'pov', 'vetoCeremony', 'houseStatus', 'evictionVoting', 'eviction'],
      { hoh: 'crash_and_turn', luxury: 'change_of_scenery', pov: 'win_and_youre_in' }),
    W(14, 'Final HoH', 93, 99, ['houseStatus', 'finalHoh1', 'finalHoh2', 'finalHoh3', 'finalEviction'],
      { part1: 'raiders_relics', part2: 'foggy_memory', part3: 'jury_is_out' }, { finalHoh: true }),
    W(15, 'The Finale', 99, 99, ['juryVote', 'afh', 'placements'], {}, { finale: true }),
  ],
};

export function compCategories(comp) {
  const w = comp.weights || {};
  const entries = Object.entries(w).filter(([k]) => k !== 'general' && k !== 'social').sort((a, b) => b[1] - a[1]);
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const out = [];
  if (entries[0]) out.push(cap(entries[0][0]));
  if (entries[1] && entries[1][1] >= 0.2) out.push(cap(entries[1][0]));
  if (!out.length) out.push('General');
  return out;
}
