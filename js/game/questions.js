// Question generation for knowledge competitions. Season questions come from the
// public events of *this* simulated season, so trivia comps quiz on what actually happened.

const ITEMS = ['canoe', 'totem pole', 'campfire', 'bug net', 'lantern', 'archery target', 'tent', 'compass', 'fishing rod', 'merit-badge sash', 'bunk bed', 'mess-hall bell'];
const COLORS = ['red', 'blue', 'green', 'yellow', 'orange', 'purple'];

function weekName(state, w) { return state.config.weeks[w - 1]?.label || `Week ${w}`; }

function factStatement(state, f, truth, rng) {
  const others = Object.keys(state.cast).filter(id => id !== f.subject);
  const subj = truth ? f.subject : rng.pick(others);
  const n = state.cast[subj].nickname;
  const wk = weekName(state, f.week);
  switch (f.kind) {
    case 'hoh': return `${n} won Head of Household in ${wk}.`;
    case 'pov': return `${n} won the Power of Veto in ${wk}.`;
    case 'nominated': return `${n} was nominated for eviction in ${wk}.`;
    case 'evicted': return `${n} was evicted in ${wk}.`;
    case 'campDirector': return `${n} was elected Camp Director.`;
    case 'banished': return `${n} lost Hit the Road on the first night.`;
    case 'comeback': return `${n} won Path to Redemption and returned from Camp Comeback.`;
    case 'haveNot': return `${n} was a Have-Not in ${wk}.`;
    case 'fieldTripWin': return `${n} won immunity on America's Field Trip.`;
    case 'votes': {
      const v = truth ? f.votes : `${Math.max(1, f.a + rng.pick([-1, 1]))}-${f.b + 1}`;
      return `${state.cast[f.subject].nickname} was evicted by a vote of ${v}.`;
    }
    case 'day': {
      const d = truth ? f.day : f.day + rng.pick([-3, -2, -1, 1, 2, 3]);
      return `${f.label} happened on Day ${Math.max(1, d)}.`;
    }
    default: return `${n} was in the house in ${wk}.`;
  }
}

export function seasonQuestions(state, rng, count = 14) {
  const facts = state.publicFacts.slice();
  const extra = facts.filter(f => f.day && f.label).map(f => ({ ...f, kind: 'day' }));
  const pool = rng.shuffle([...facts, ...extra]);
  const qs = [];
  for (const f of pool) {
    if (qs.length >= count) break;
    const truth = rng.chance(0.5);
    const text = factStatement(state, f, truth, rng);
    if (!text || qs.some(q => q.text === text)) continue;
    qs.push({ text: 'True or false: ' + text, answer: truth ? 'True' : 'False' });
  }
  while (qs.length < count) qs.push(...memoryQuestions(rng, count - qs.length));
  return qs;
}

export function memoryQuestions(rng, count = 14) {
  const qs = [];
  for (let i = 0; i < count; i++) {
    const item = rng.pick(ITEMS), color = rng.pick(COLORS), n = rng.int(2, 9);
    const truth = rng.chance(0.5);
    const variants = [
      `The ${item} in the Camp Expo display was ${truth ? color : rng.pick(COLORS.filter(c => c !== color))}.`,
      `There were ${truth ? n : n + rng.pick([-1, 1, 2])} ${item}s in the exhibit hall.`,
    ];
    qs.push({ text: 'True or false: ' + rng.pick(variants), answer: truth ? 'True' : 'False' });
  }
  return qs;
}

export function juryQuestions(state, rng, count = 10) {
  const jurors = state.juryOrder.slice();
  const players = Object.keys(state.cast);
  const lines = ['was my biggest threat', 'played the best social game', 'I never trusted', 'broke my heart this summer', 'won the most important competition', 'I would sit next to at the end'];
  const qs = [];
  for (let i = 0; i < count && jurors.length; i++) {
    const j = rng.pick(jurors); const x = rng.pick(players.filter(p => p !== j));
    qs.push({ text: `Which statement is false? Juror ${state.cast[j].nickname}: "${state.cast[x].nickname} ${rng.pick(lines)}."`, answer: rng.chance(0.5) ? 'True' : 'False' });
  }
  return qs;
}
