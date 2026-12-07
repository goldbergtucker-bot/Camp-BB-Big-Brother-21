// When the registry rejects a line, the speaker doesn't reach for a synonym — they say something
// else that is true for them, here, about these people. The candidates are built from the
// scene and the season record:
//   - something that actually happened between the speaker and the person they're talking to
//     (each shared moment is a different memory, told to that person's face);
//   - the speaker's own grounded reason about whoever the scene is about (case.js), in another
//     of its phrasings;
//   - something the speaker knows and hasn't said yet (a fact they learned, and from whom);
//   - what the speaker has just been through (their latest competition, nomination or argument).
// Each candidate still has to pass the registry. If none does, the line is left out.
import { caseAgainst } from '../game/case.js';
import { memoryOf } from './history.js';
import { factText, knows } from './knowledge.js';
import { getRel } from './relationships.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];

// "Kayla and I played cards in the kitchen on Day 9" said to Kayla -> "You and I played cards..."
function toFace(s, text, other) {
  const O = n(s, other);
  return text.replace(new RegExp(`^${O} and I `), 'You and I ').replace(new RegExp(`^${O} `), 'You ').replace(new RegExp(`\\b${O}'s\\b`, 'g'), 'your').replace(new RegExp(`\\b${O}\\b`, 'g'), 'you');
}

export function rethinkOptions(s, rng, sp, e, day) {
  const out = [];
  const others = (e.who || []).filter(x => x !== sp && s.cast[x]);
  const topic = [e.about, e.target].find(x => x && s.cast[x] && x !== sp);
  const listener = others[0];
  // 1. The speaker's reason about the person the scene is about, in each of its phrasings.
  if (topic) {
    for (const c of caseAgainst(s, sp, topic, day).slice(0, 3)) if (c.kind !== 'numbers') out.push(c.first, ...(c.alts || []));
  }
  // 2. A real shared moment with the listener, said to their face (newest first).
  if (listener) {
    const evs = (s.hist?.events || []).filter(ev => ev.day < day && ev.who.includes(sp) && ev.who.includes(listener)).slice(-40).reverse();
    for (const ev of evs) {
      const m = memoryOf(s, ev, sp, listener);
      if (!m) continue;
      out.push(`${cap(toFace(s, m, listener))}.${getRel(s, sp, listener).aff > 40 ? ' I think about that more than I let on.' : ''}`.replace(/\s+/g, ' '));
      if (out.length > 30) break;
    }
  }
  // 3. Something they know about someone in the scene and haven't said.
  for (const f of (s.facts || []).filter(f => !f.retired && knows(f, sp) && f.holder !== sp && (others.includes(f.holder) || others.includes(f.target) || f.target === topic)).slice(-6)) {
    const src = f.knownBy[sp]?.source;
    const via = src && src !== 'self' && s.cast[src] && src !== f.holder ? `${n(s, src)} told me ` : 'I found out ';
    out.push(`${cap(via)}on Day ${f.knownBy[sp]?.day ?? f.day} that ${factText(s, f)}.`);
  }
  // 4. What they've just been through.
  const comp = (s.pages || []).filter(p => p.type === 'competition' && p.day <= day && p.data?.result?.ranking?.includes(sp)).pop();
  if (comp) {
    const r = comp.data.result, place = r.ranking.indexOf(sp) + 1, name = s.config.competitions?.[comp.data.comp]?.name;
    out.push(place === 1 ? `I'm still riding the high from winning "${name || comp.title}" on Day ${comp.day}.` : `I keep replaying "${name || comp.title}" from Day ${comp.day}. I finished ${ORD[place] || place + 'th'}, and ${n(s, r.winner)} took it.`);
  }
  return out.filter(Boolean);
}
