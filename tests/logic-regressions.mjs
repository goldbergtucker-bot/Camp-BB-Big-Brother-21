import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState } from '../js/game/state.js';
import { protectOf, targetScore } from '../js/game/minds.js';
import { pronounsOf } from '../js/core/pronouns.js';
import { scenePacket, validateLines } from '../js/narrative/ai.js';

const cast = defaultCast();
const [a, b, c] = cast;
const ids = cast.map(h => h.id);
a.pronouns = { set: 'they' };
b.pronouns = { set: 'she' };
const s = newSeasonState({
  setup: { cast, alliances: [{ name: 'Core Four', members: [a.id, b.id, c.id], type: 'strategic', secret: true }] },
  config: BB21, seed: 8123,
});
const checks = [];
const check = (ok, label) => checks.push({ ok: !!ok, label });
check(pronounsOf(s.cast[a.id]).subject === 'they' && pronounsOf(s.cast[a.id]).object === 'them', 'custom they/them pronouns resolve');
check(pronounsOf(s.cast[b.id]).subject === 'she' && pronounsOf(s.cast[b.id]).object === 'her', 'custom she/her pronouns resolve');
const bond = protectOf(s, a.id, b.id);
const before = targetScore(s, { normal: () => 0 }, a.id, b.id, { noNoise: true });
s.alliances = [];
const after = targetScore(s, { normal: () => 0 }, a.id, b.id, { noNoise: true });
check(bond > 0.25 && before < after, 'shared active alliance materially increases protection and lowers target priority');
s.alliances = [{ id: 'test', name: 'Core Four', members: [a.id, b.id, c.id], active: true, type: 'strategic', loyalty: { [a.id]: 80, [b.id]: 70, [c.id]: 60 }, history: [] }];
const entry = { uid: 'test-scene', who: [a.id, b.id], summary: 'They discuss the weather.', lines: [{ sp: a.id, t: 'The weather is strange today.' }, { sp: b.id, t: 'It really is.' }] };
const packet = scenePacket(s, entry);
check(packet.participants.find(x => x.id === a.id).pronouns.subject === 'they', 'AI scene packet includes participant pronouns');
const bad = validateLines(s, entry, [{ sp: a.id, t: `${s.cast[a.id].nickname} knows what ${s.cast[a.id].nickname} needs to do.` }], [a.id, b.id], 1);
check(!bad.ok && bad.problems.some(x => x.includes('third person')), 'AI dialogue validation rejects third-person self-reference');
const good = validateLines(s, entry, [{ sp: a.id, t: 'I know what I need to do.' }], [a.id, b.id], 1);
check(good.ok, 'AI dialogue validation accepts natural first-person speech');
for (const c of checks) console.log(`${c.ok ? 'ok' : 'FAIL'}: ${c.label}`);
if (checks.some(c => !c.ok)) process.exit(1);
console.log(`Logic regression tests: ${checks.length} passed`);
