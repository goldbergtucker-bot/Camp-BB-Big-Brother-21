// Knowledge system: facts (true or false) and exactly who knows them.
// Information only moves through scenes (conversations, gossip, overhearing) or public events.
//
// Fact kinds:
//   targetOf   { holder, target }            holder wants target out
//   hohPlan    { holder: hoh, target, backdoor }
//   power      { holder, power }             holder has a secret power
//   alliance   { allianceId }                existence/membership of an alliance
//   promise    { holder, target, what }      holder promised target something
//   vote       { holder, target, week }      holder voted to evict target
//   showmance  { holder, target }
//   lie        (any kind with truth:false, liar set)

export function addFact(s, f) {
  const fact = { id: 'f' + (s.factSeq = (s.factSeq || 0) + 1), day: s._simDay ?? s.weekState?.day ?? 1, week: s.weekIndex, truth: true, knownBy: {}, ...f };
  s.facts.push(fact);
  return fact;
}

export function learn(s, fact, who, source, day) {
  if (!fact || !who || fact.knownBy[who]) return false;
  fact.knownBy[who] = { day: day ?? s._simDay ?? s.weekState?.day ?? 1, source: source || 'self' };
  return true;
}

export const knows = (fact, who) => !!fact?.knownBy?.[who];

export function factsKnownBy(s, who, pred = () => true) {
  return s.facts.filter(f => f.knownBy[who] && !f.retired && pred(f));
}

export function findFact(s, pred) { return s.facts.find(f => !f.retired && pred(f)); }

// Current "X wants Y out" fact, created/refreshed when someone's target changes.
// `reason` is the holder's grounded reason (case.js), carried with the fact so that anyone who
// hears "X wants Y out" also hears why — and passes the same reason along.
export function setTargetFact(s, holder, target, reason) {
  const old = s.facts.find(f => f.kind === 'targetOf' && f.holder === holder && !f.retired && f.truth);
  if (old && old.target === target) { if (reason && !old.reason) old.reason = reason; return old; }
  if (old) old.retired = true;
  const f = addFact(s, { kind: 'targetOf', holder, target, reason });
  learn(s, f, holder, 'self');
  return f;
}

// Does v believe t is coming after them? Returns 0..1 confidence.
export function believesTargeted(s, v, t) {
  let c = 0;
  for (const f of s.facts) {
    if (f.retired || !f.knownBy[v]) continue;
    if ((f.kind === 'targetOf' || f.kind === 'hohPlan') && f.holder === t && f.target === v) c = Math.max(c, f.truth ? 0.9 : 0.75);
  }
  return c;
}

// Text for a fact, from a given speaker's perspective (used by dialogue and validator).
export function factText(s, f) {
  const n = id => s.cast[id]?.nickname || '?';
  switch (f.kind) {
    case 'targetOf': return `${n(f.holder)} wants ${n(f.target)} out`;
    case 'hohPlan': return f.backdoor ? `${n(f.holder)} plans to backdoor ${n(f.target)}` : `${n(f.holder)} is targeting ${n(f.target)}`;
    case 'power': return `${n(f.holder)} has the ${f.power} power`;
    case 'alliance': { const a = s.alliances.find(x => x.id === f.allianceId); return a ? `${a.members.map(n).join(', ')} are working together` : 'there is an alliance'; }
    case 'promise': { const pos = ({ M: 'his', F: 'her' })[s.cast[f.holder]?.gender] || 'their'; return f.what === 'information' ? `${n(f.holder)} promised to feed ${n(f.target)} information` : f.what === 'safety' ? `${n(f.holder)} promised ${n(f.target)} safety` : `${n(f.holder)} promised ${n(f.target)} ${String(f.what).replace(/^their\b/, pos)}`; }
    case 'vote': return `${n(f.holder)} voted to evict ${n(f.target)}`;
    case 'showmance': return `${n(f.holder)} and ${n(f.target)} have a showmance`;
    default: return f.text || '';
  }
}

// A fact in the speaker's voice: "I" for themselves, "you" for the listener.
export function factFor(s, f, speaker, listener) {
  let t = factText(s, f);
  const n = id => s.cast[id]?.nickname || '?';
  const sp = n(speaker), li = listener ? n(listener) : null;
  if (t.startsWith(sp + ' ')) t = 'I ' + t.slice(sp.length + 1).replace(/^has /, 'have ').replace(/^wants /, 'want ').replace(/^is /, 'am ').replace(/^plans /, 'plan ');
  t = t.replace(new RegExp(`\\b${sp}\\b`, 'g'), 'me');
  if (li) t = t.replace(new RegExp(`^${li} `), 'you ').replace(new RegExp(`\\b${li}\\b`, 'g'), 'you').replace(/^you has /, 'you have ').replace(/^you wants /, 'you want ').replace(/^you is /, 'you are ');
  t = t.replace(/\btheir vote\b/, speaker && t.startsWith('I ') ? 'my vote' : 'their vote');
  return t;
}

