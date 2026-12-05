// Alliances: named groups with per-member loyalty. Not every friendship is an alliance,
// and members can hold very different levels of commitment to the same alliance.
import { clamp } from '../core/util.js';

const NAME_A = ['Campfire', 'Canoe', 'Lakeside', 'Cabin', 'Trailhead', 'Bonfire', 'Bunk', 'Moonlight', 'Pinecone', 'Lantern', 'Compass', 'Firefly', 'Driftwood', 'Summit'];
const NAME_B = ['Crew', 'Club', 'Squad', 'Council', 'Pact', 'Circle', 'Society', 'Order', 'Six', 'Union', 'Coalition', 'Troop'];

export function allianceName(rng, size, taken = []) {
  for (let i = 0; i < 20; i++) {
    const n = size === 2 ? `The ${rng.pick(NAME_A)} Duo` : `The ${rng.pick(NAME_A)} ${rng.pick(NAME_B)}`;
    if (!taken.includes(n)) return n;
  }
  return 'Alliance ' + (taken.length + 1);
}

export function makeAlliance({ id, name, members, secret = false, type = 'strategic', day = 1, preset = false }) {
  return {
    id, name, members: members.slice(), formerMembers: [], secret, type, active: true, formedDay: day, preset,
    loyalty: Object.fromEntries(members.map(m => [m, type === 'final2' ? 75 : type === 'friendship' ? 70 : 60])),
    history: [{ day, event: preset ? 'Formed before the season' : 'Formed', members: members.slice() }],
  };
}

export function alliancesOf(state, id) {
  return state.alliances.filter(a => a.active && a.members.includes(id));
}

// Strength of A's commitment to protecting B through shared alliances (0..1+).
export function allianceBond(state, a, b) {
  let bond = 0;
  for (const al of alliancesOf(state, a)) {
    if (!al.members.includes(b)) continue;
    const mine = (al.loyalty[a] ?? 50) / 100;
    const sizeFactor = al.members.length <= 2 ? 1.0 : al.members.length <= 4 ? 0.8 : 0.6;
    bond = Math.max(bond, mine * sizeFactor * (al.type === 'final2' ? 1.15 : 1));
  }
  return bond;
}

export function removeMember(state, al, id, day, reason) {
  if (!al.members.includes(id)) return;
  al.members = al.members.filter(m => m !== id);
  al.formerMembers.push(id);
  al.history.push({ day, event: `${reason}`, who: id });
  if (al.members.length < 2) {
    al.active = false;
    al.history.push({ day, event: 'Dissolved' });
  }
}

export function shakeLoyalty(state, al, id, delta, day, reason) {
  if (!(id in al.loyalty)) return;
  al.loyalty[id] = clamp(al.loyalty[id] + delta, 0, 100);
  if (reason) al.history.push({ day, event: reason, who: id, delta });
  if (al.loyalty[id] < 15 && al.active && al.members.includes(id)) {
    removeMember(state, al, id, day, 'Walked away from the alliance');
  }
}
