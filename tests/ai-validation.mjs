// Tests the optional AI dialogue layer offline, with a fake endpoint: good dialogue is accepted;
// dialogue that invents knowledge, names a houseguest who isn't in the house, or leaks a twist is
// rejected and the simulated lines stay.
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { enhanceFeedDay, scenePacket } from '../js/narrative/ai.js';
import { allRegistered } from '../js/narrative/registry.js';

const s = newSeasonState({ setup: { cast: defaultCast() }, config: BB21, seed: 21 });
while (!s.finished && s.weekIndex < 3) proceed(s);
const feed = s.feeds.find(f => f.day === 2);
const e = feed.entries.find(x => x.who.length >= 2 && x.lines.some(l => l.sp));
const [a, b] = e.who;
const others = Object.keys(s.cast).filter(x => !e.who.includes(x));
const nick = (id) => s.cast[id].nickname;
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL: ' + m); } else console.log('ok: ' + m); };

const packet = scenePacket(s, e);
check(packet.mode === 'write' && packet.beats && Array.isArray(packet.relationships) && Array.isArray(packet.recentlyDiscussed), 'packet asks for new dialogue from beats, with relationships and recent history');

async function run(lines, label, expectOk) {
  const one = { ...feed, entries: [{ ...e, aiLines: undefined }] };
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ lines }) });
  const r = await enhanceFeedDay(s, one, 'https://fake.example');
  check(expectOk ? r.ok === 1 : r.rejected === 1, label);
}
await run([{ sp: a, t: `Can you believe this house?` }, { sp: b, t: `Honestly, no. It's been a long day.` }], 'natural dialogue that stays inside the scene is accepted', true);
await run([{ sp: a, t: `${nick(others[0])} wants ${nick(others[1])} out. Everybody knows.` }, { sp: b, t: 'Wow.' }], 'a confident claim the speaker never learned is rejected', false);
await run([{ sp: a, t: `If I go home, I hope there's a Camp Comeback.` }, { sp: b, t: 'No idea.' }], 'naming a twist before it is announced (Camp Comeback, on Day 2) is rejected', false);
await run([{ sp: others[0], t: 'Hi guys.' }, { sp: a, t: 'Hey.' }], 'a speaker who is not in the scene is rejected', false);
// Season-wide uniqueness applies to AI dialogue too.
const old = allRegistered(s).find(r => r.src === 'feed' && r.text.split(' ').length >= 7 && r.day < 2);
if (old) await run([{ sp: a, t: old.text.replace(/\b[A-Z][a-z]+\b/g, w => (Object.values(s.cast).some(c => c.nickname === w) ? nick(b) : w)) }, { sp: b, t: 'Yeah.' }], 'a line recycled from earlier in the season (names swapped) is rejected', false);
await run([{ sp: a, t: `Not one of them would lift a finger for me, honestly.` }, { sp: b, t: 'Wow.' }], 'a blacklisted stock expression is rejected', false);
check(Array.isArray(packet.alreadySaid), 'packet lists what these people already said this season');
console.log(failures ? `${failures} failure(s)` : 'AI validation: all checks passed');
process.exit(failures ? 1 : 0);
